"""Small, valid documents built in memory for the tests (no binary fixtures in git)."""

from __future__ import annotations

import io
import zipfile
from xml.sax.saxutils import escape

W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
A = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
P = 'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'
S = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
ODF = (
    'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" '
    'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"'
)


def _zip(files: dict[str, str | bytes]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for name, content in files.items():
            zf.writestr(name, content)
    return buf.getvalue()


def docx(paragraphs: list[str], hidden: str | None = None, header: str | None = None) -> bytes:
    body = "".join(f"<w:p><w:r><w:t>{escape(p)}</w:t></w:r></w:p>" for p in paragraphs)
    if hidden:  # white, hidden Word text: invisible on screen, read by the model
        body += (
            "<w:p><w:r><w:rPr><w:vanish/><w:color w:val='FFFFFF'/></w:rPr>"
            f"<w:t>{escape(hidden)}</w:t></w:r></w:p>"
        )
    files: dict[str, str | bytes] = {
        "[Content_Types].xml": "<Types/>",
        "word/document.xml": f"<w:document {W}><w:body>{body}</w:body></w:document>",
    }
    if header:
        files["word/header1.xml"] = (
            f"<w:hdr {W}><w:p><w:r><w:t>{escape(header)}</w:t></w:r></w:p></w:hdr>"
        )
    return _zip(files)


def pptx(slides: list[str], notes: str | None = None) -> bytes:
    files: dict[str, str | bytes] = {"[Content_Types].xml": "<Types/>"}
    for i, text in enumerate(slides, 1):
        files[f"ppt/slides/slide{i}.xml"] = (
            f"<p:sld {P} {A}><p:cSld><p:spTree><p:sp><p:txBody>"
            f"<a:p><a:r><a:t>{escape(text)}</a:t></a:r></a:p>"
            "</p:txBody></p:sp></p:spTree></p:cSld></p:sld>"
        )
    if notes:
        files["ppt/notesSlides/notesSlide1.xml"] = (
            f"<p:notes {P} {A}><a:p><a:r><a:t>{escape(notes)}</a:t></a:r></a:p></p:notes>"
        )
    return _zip(files)


def xlsx(rows: list[list[str]]) -> bytes:
    shared: list[str] = []
    xml_rows = []
    for r, row in enumerate(rows, 1):
        cells = []
        for value in row:
            if value.replace(".", "").isdigit():
                cells.append(f"<c><v>{value}</v></c>")
            else:
                shared.append(value)
                cells.append(f'<c t="s"><v>{len(shared) - 1}</v></c>')
        xml_rows.append(f'<row r="{r}">{"".join(cells)}</row>')
    sst = "".join(f"<si><t>{escape(s)}</t></si>" for s in shared)
    return _zip(
        {
            "[Content_Types].xml": "<Types/>",
            "xl/sharedStrings.xml": f"<sst {S}>{sst}</sst>",
            "xl/worksheets/sheet1.xml": (
                f"<worksheet {S}><sheetData>{''.join(xml_rows)}</sheetData></worksheet>"
            ),
        }
    )


def odt(paragraphs: list[str]) -> bytes:
    body = "".join(f"<text:p>{escape(p)}</text:p>" for p in paragraphs)
    return _zip(
        {
            "mimetype": "application/vnd.oasis.opendocument.text",
            "content.xml": (
                f"<office:document-content {ODF}><office:body><office:text>{body}"
                "</office:text></office:body></office:document-content>"
            ),
        }
    )


def pdf(lines: list[str]) -> bytes:
    """A one-page PDF with real text objects (Helvetica, ASCII text)."""
    ops = ["BT", "/F1 12 Tf", "72 720 Td", "14 TL"]
    for line in lines:
        safe = line.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
        ops.append(f"({safe}) Tj T*")
    ops.append("ET")
    stream = "\n".join(ops).encode("latin-1")
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R "
        b"/Resources << /Font << /F1 5 0 R >> >> >>",
        b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"\nendstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out = io.BytesIO()
    out.write(b"%PDF-1.4\n")
    offsets = []
    for i, body in enumerate(objects, 1):
        offsets.append(out.tell())
        out.write(f"{i} 0 obj\n".encode() + body + b"\nendobj\n")
    xref = out.tell()
    out.write(f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode())
    for off in offsets:
        out.write(f"{off:010d} 00000 n \n".encode())
    out.write(
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    )
    return out.getvalue()


def zip_bomb(member: str, size: int) -> bytes:
    """One highly compressible member of ``size`` bytes (a few KB on disk)."""
    return _zip({member: b"<a>" + b" " * size + b"</a>"})
