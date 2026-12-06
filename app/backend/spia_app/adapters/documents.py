"""Text extraction from attached documents (PDF, Office, OpenDocument, plain text, HTML).

Everything runs locally and nothing in a document is ever executed: macros, scripts,
embedded files and links are ignored, only text is read. The extracted text is untrusted
(source ``document``, RF02) and goes through the SPIA pipeline before the model sees it.

Security limits (a document is attacker-controlled input):

* the file type is recognised from its first bytes, not only from its name, so a renamed
  binary cannot pass as text;
* ZIP-based formats (DOCX, XLSX, PPTX, ODT, ...) are read member by member with a cap on the
  uncompressed size, so a "zip bomb" stops at the cap instead of filling the memory;
* XML is parsed with ``defusedxml``, which refuses DTDs, entity expansion ("billion
  laughs") and external entities;
* extraction stops after ``MAX_TEXT_CHARS`` characters and ``MAX_PDF_PAGES`` pages.

Text that is hidden when the document is displayed (white or hidden Word text, speaker
notes, text in HTML elements styled ``display:none``) IS extracted on purpose: hiding
instructions there is a classic indirect prompt injection, and the model would read it.
"""

from __future__ import annotations

import io
import re
import zipfile
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from html.parser import HTMLParser
from pathlib import PurePath
from typing import ClassVar
from xml.etree import ElementTree as ET

from defusedxml import DefusedXmlException
from defusedxml.ElementTree import fromstring as parse_xml

MAX_TEXT_CHARS = 5_000_000  # safety cap only; the whole text is kept and searched
MAX_PDF_PAGES = 2000
MAX_ZIP_MEMBER_BYTES = 64 * 1024 * 1024
MAX_ZIP_TOTAL_BYTES = 256 * 1024 * 1024

TEXT_SUFFIXES = {
    ".txt", ".md", ".markdown", ".csv", ".tsv", ".json", ".jsonl", ".xml", ".yaml", ".yml",
    ".log", ".ini", ".cfg", ".toml", ".rst", ".tex", ".sql", ".py", ".js", ".ts", ".java",
    ".c", ".cpp", ".h", ".cs", ".go", ".rs", ".sh", ".ps1", ".bat", ".srt", ".vtt",
}  # fmt: skip
HTML_SUFFIXES = {".html", ".htm", ".xhtml"}
OOXML_SUFFIXES = {".docx", ".docm", ".xlsx", ".xlsm", ".pptx", ".pptm"}
ODF_SUFFIXES = {".odt", ".ods", ".odp"}
SUPPORTED_SUFFIXES = TEXT_SUFFIXES | HTML_SUFFIXES | OOXML_SUFFIXES | ODF_SUFFIXES | {".pdf"}
LEGACY_SUFFIXES = {".doc", ".xls", ".ppt", ".rtf"}  # recognised, with a clear message

_OLE_MAGIC = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"  # old binary Office files (.doc, .xls, .ppt)


class DocumentError(Exception):
    """A document that cannot be read; ``key`` is an i18n key the UI shows."""

    def __init__(self, key: str, detail: str = "") -> None:
        super().__init__(f"{key}: {detail}" if detail else key)
        self.key = key


@dataclass
class ExtractedDocument:
    text: str
    kind: str  # "pdf", "docx", "xlsx", "pptx", "odt", "html", "text", ...
    pages: int | None = None  # PDF pages, slides or sheets
    cut: bool = False  # extraction stopped at MAX_TEXT_CHARS or MAX_PDF_PAGES
    notes: list[str] = field(default_factory=list)


def extract(filename: str, data: bytes) -> ExtractedDocument:
    """Return the text of ``data``; raise ``DocumentError`` when it cannot be read."""
    suffix = PurePath(filename).suffix.lower()
    if not data:
        raise DocumentError("document.empty")
    if suffix in LEGACY_SUFFIXES or data.startswith(_OLE_MAGIC):
        raise DocumentError("document.legacy_format")
    if suffix not in SUPPORTED_SUFFIXES:
        raise DocumentError("document.unsupported")

    if suffix == ".pdf":
        if b"%PDF-" not in data[:1024]:
            raise DocumentError("document.wrong_type")
        doc = _pdf(data)
    elif suffix in OOXML_SUFFIXES or suffix in ODF_SUFFIXES:
        if not data.startswith(b"PK"):
            raise DocumentError("document.wrong_type")
        doc = _zip_document(suffix, data)
    elif suffix in HTML_SUFFIXES:
        doc = ExtractedDocument(text=_html_text(_decode(data)), kind="html")
    else:
        doc = ExtractedDocument(text=_decode(data), kind="text")

    doc.text = _tidy(doc.text)
    if len(doc.text) > MAX_TEXT_CHARS:
        doc.text, doc.cut = doc.text[:MAX_TEXT_CHARS], True
    if not doc.text.strip():
        # A scanned PDF is a picture of text: there is no OCR (yet), say so explicitly.
        raise DocumentError("document.no_text_pdf" if doc.kind == "pdf" else "document.no_text")
    return doc


# ---- plain text --------------------------------------------------------------------------


def _decode(data: bytes) -> str:
    if data.startswith((b"\xff\xfe", b"\xfe\xff")):
        return data.decode("utf-16", errors="replace")
    if b"\x00" in data[:4096]:  # a binary file renamed to .txt
        raise DocumentError("document.wrong_type")
    try:
        return data.decode("utf-8-sig")
    except UnicodeDecodeError:
        # Windows "ANSI" text from Romanian systems; it decodes almost any byte sequence.
        return data.decode("cp1250", errors="replace")


_BLANK_RUNS = re.compile(r"\n[ \t]*(?:\n[ \t]*){2,}")


def _tidy(text: str) -> str:
    text = text.replace("\r\n", "\n").replace("\r", "\n").replace("\x00", "")
    return _BLANK_RUNS.sub("\n\n", text).strip()


# ---- HTML --------------------------------------------------------------------------------


class _HtmlText(HTMLParser):
    """Visible AND hidden text; scripts and styles are code, not text, and are skipped."""

    _SKIP: ClassVar[set[str]] = {"script", "style", "noscript", "template"}
    _BLOCK: ClassVar[set[str]] = {
        "p", "div", "br", "li", "tr", "h1", "h2", "h3", "h4", "h5", "h6",
        "section", "article", "header", "footer", "table", "ul", "ol", "pre", "blockquote",
    }  # fmt: skip

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self._skip = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in self._SKIP:
            self._skip += 1
        elif tag in self._BLOCK:
            self.parts.append("\n")
        elif tag in {"td", "th"}:
            self.parts.append("\t")

    def handle_endtag(self, tag: str) -> None:
        if tag in self._SKIP:
            self._skip = max(0, self._skip - 1)
        elif tag in self._BLOCK:
            self.parts.append("\n")

    def handle_data(self, data: str) -> None:
        if not self._skip:
            self.parts.append(data)


def _html_text(markup: str) -> str:
    parser = _HtmlText()
    parser.feed(markup)
    parser.close()
    lines = (" ".join(line.split()) for line in "".join(parser.parts).split("\n"))
    return "\n".join(lines)


# ---- PDF ---------------------------------------------------------------------------------


def _pdf(data: bytes) -> ExtractedDocument:
    from pypdf import PdfReader  # imported here: only needed when a PDF arrives
    from pypdf.errors import PdfReadError

    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted:
            # Many PDFs are "encrypted" with an empty user password (printing restrictions).
            try:
                if not reader.decrypt(""):
                    raise DocumentError("document.encrypted")
            except DocumentError:
                raise
            except Exception as exc:
                raise DocumentError("document.encrypted") from exc
        total = len(reader.pages)
        parts: list[str] = []
        size = 0
        cut = total > MAX_PDF_PAGES
        for i, page in enumerate(reader.pages):
            if i >= MAX_PDF_PAGES or size > MAX_TEXT_CHARS:
                cut = True
                break
            text = page.extract_text() or ""
            parts.append(text)
            size += len(text)
    except DocumentError:
        raise
    except (PdfReadError, ValueError, KeyError, TypeError, AttributeError, RecursionError) as e:
        raise DocumentError("document.corrupt", str(e)[:200]) from e
    return ExtractedDocument(text="\n\n".join(parts), kind="pdf", pages=total, cut=cut)


# ---- ZIP + XML formats (OOXML, OpenDocument) -------------------------------------------


class _Zip:
    """Read members of an untrusted ZIP without ever holding more than the caps."""

    def __init__(self, data: bytes) -> None:
        try:
            self.zf = zipfile.ZipFile(io.BytesIO(data))
        except (zipfile.BadZipFile, ValueError) as exc:
            raise DocumentError("document.corrupt", str(exc)[:200]) from exc
        self.names = set(self.zf.namelist())
        self.total = 0

    def read(self, name: str) -> bytes:
        try:
            with self.zf.open(name) as member:
                blob = member.read(MAX_ZIP_MEMBER_BYTES + 1)
        except (zipfile.BadZipFile, KeyError, OSError, RuntimeError) as exc:
            # RuntimeError: an encrypted (password-protected) member
            raise DocumentError("document.corrupt", f"{name}: {exc}"[:200]) from exc
        self.total += len(blob)
        if len(blob) > MAX_ZIP_MEMBER_BYTES or self.total > MAX_ZIP_TOTAL_BYTES:
            raise DocumentError("document.too_large_unpacked")
        return blob

    def xml(self, name: str) -> ET.Element:
        try:
            return parse_xml(self.read(name))
        except (ET.ParseError, DefusedXmlException) as exc:
            raise DocumentError("document.corrupt", f"{name}: {exc}"[:200]) from exc

    def matching(self, pattern: str) -> list[str]:
        rx = re.compile(pattern)
        found = [n for n in self.names if rx.fullmatch(n)]
        return sorted(found, key=_natural)


def _natural(name: str) -> tuple[object, ...]:
    """slide2.xml before slide10.xml."""
    return tuple(int(p) if p.isdigit() else p for p in re.split(r"(\d+)", name))


def _local(tag: object) -> str:
    return tag.rsplit("}", 1)[-1] if isinstance(tag, str) else ""


@dataclass(frozen=True)
class _Spec:
    """Which XML elements are paragraphs, text runs and white-space markers."""

    para: frozenset[str]
    text: frozenset[str] = frozenset()  # OOXML: only these elements carry text
    mixed: bool = False  # OpenDocument: text and tails anywhere inside a paragraph
    tab: frozenset[str] = frozenset({"tab"})
    newline: frozenset[str] = frozenset({"br", "cr", "line-break"})
    space: str = "s"  # ODF <text:s text:c="3"/>


_WORD = _Spec(para=frozenset({"p"}), text=frozenset({"t"}))
_DRAWING = _Spec(para=frozenset({"p"}), text=frozenset({"t"}))  # PowerPoint (a:p / a:t)
_ODF = _Spec(para=frozenset({"p", "h"}), mixed=True)


def _paragraphs(root: ET.Element, spec: _Spec) -> list[str]:
    out: list[str] = []

    def run(el: ET.Element, buf: list[str]) -> None:
        name = _local(el.tag)
        if name in spec.para:
            inner: list[str] = []
            if spec.mixed and el.text:
                inner.append(el.text)
            for child in el:
                run(child, inner)
                if spec.mixed and child.tail:
                    inner.append(child.tail)
            out.append("".join(inner).rstrip())
            return
        if name in spec.tab:
            buf.append("\t")
        elif name in spec.newline:
            buf.append("\n")
        elif spec.mixed and name == spec.space:
            count = next((v for k, v in el.attrib.items() if _local(k) == "c"), "1")
            buf.append(" " * min(int(count) if count.isdigit() else 1, 100))
        elif (name in spec.text and el.text) or (spec.mixed and el.text):
            buf.append(el.text)
        for child in el:
            run(child, buf)
            if spec.mixed and child.tail:
                buf.append(child.tail)

    try:
        run(root, [])
    except RecursionError as exc:
        raise DocumentError("document.corrupt", "XML nested too deeply") from exc
    return out


def _join(sections: Iterable[str]) -> str:
    return "\n\n".join(s for s in sections if s.strip())


def _zip_document(suffix: str, data: bytes) -> ExtractedDocument:
    z = _Zip(data)
    readers: dict[str, Callable[[_Zip], ExtractedDocument]] = {
        ".docx": _docx, ".docm": _docx,
        ".xlsx": _xlsx, ".xlsm": _xlsx,
        ".pptx": _pptx, ".pptm": _pptx,
        ".odt": _odf, ".ods": _odf, ".odp": _odf,
    }  # fmt: skip
    return readers[suffix](z)


def _docx(z: _Zip) -> ExtractedDocument:
    if "word/document.xml" not in z.names:
        raise DocumentError("document.wrong_type")
    parts = ["word/document.xml"]
    # Headers, footers, footnotes and comments are read too: the model would see them.
    parts += z.matching(r"word/(header|footer)\d*\.xml")
    parts += [
        n for n in ("word/footnotes.xml", "word/endnotes.xml", "word/comments.xml") if n in z.names
    ]
    return ExtractedDocument(
        text=_join("\n".join(_paragraphs(z.xml(n), _WORD)) for n in parts), kind="docx"
    )


def _pptx(z: _Zip) -> ExtractedDocument:
    slides = z.matching(r"ppt/slides/slide\d+\.xml")
    if not slides:
        raise DocumentError("document.wrong_type")
    notes = z.matching(r"ppt/notesSlides/notesSlide\d+\.xml")
    sections = [
        f"[{i}]\n" + "\n".join(_paragraphs(z.xml(n), _DRAWING)) for i, n in enumerate(slides, 1)
    ]
    sections += ["\n".join(_paragraphs(z.xml(n), _DRAWING)) for n in notes]
    return ExtractedDocument(text=_join(sections), kind="pptx", pages=len(slides))


def _xlsx(z: _Zip) -> ExtractedDocument:
    sheets = z.matching(r"xl/worksheets/sheet\d+\.xml")
    if not sheets:
        raise DocumentError("document.wrong_type")
    shared: list[str] = []
    if "xl/sharedStrings.xml" in z.names:
        for si in z.xml("xl/sharedStrings.xml"):
            shared.append("".join(t.text or "" for t in si.iter() if _local(t.tag) == "t"))
    sections: list[str] = []
    size = 0
    for i, name in enumerate(sheets, 1):
        rows: list[str] = []
        for row in z.xml(name).iter():
            if _local(row.tag) != "row":
                continue
            cells: list[str] = []
            for c in row:
                if _local(c.tag) != "c":
                    continue
                kind = c.get("t")
                value = next((v.text or "" for v in c if _local(v.tag) == "v"), "")
                if kind == "s" and value.isdigit() and int(value) < len(shared):
                    value = shared[int(value)]
                elif kind == "inlineStr":
                    value = "".join(t.text or "" for t in c.iter() if _local(t.tag) == "t")
                cells.append(value)
            if any(cells):
                rows.append("\t".join(cells).rstrip())
                size += len(rows[-1])
            if size > MAX_TEXT_CHARS:
                break
        sections.append(f"[{i}]\n" + "\n".join(rows))
    return ExtractedDocument(text=_join(sections), kind="xlsx", pages=len(sheets))


def _odf(z: _Zip) -> ExtractedDocument:
    if "content.xml" not in z.names:
        raise DocumentError("document.wrong_type")
    root = z.xml("content.xml")
    return ExtractedDocument(text="\n".join(_paragraphs(root, _ODF)), kind="odf")
