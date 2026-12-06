"""Passage search in long documents (BM25 over diacritic-free stems)."""

from __future__ import annotations

from spia_app.services import retrieval
from spia_app.services.chat import allocate


def test_terms_ignore_diacritics_case_and_inflection() -> None:
    # "documentului" and "documentele" share the stem with "Documentul"
    assert retrieval.terms("Documentul") == retrieval.terms("documentului")[:1]
    assert retrieval.terms("Ştiinţă știință")[0] == retrieval.terms("stiinta")[0]
    assert retrieval.terms("și de la the") == []  # stop words


def test_select_finds_the_relevant_passage_anywhere() -> None:
    filler = "Text general despre organizarea instituției și procedurile interne. " * 25
    text = "\n\n".join(
        [f"Introducere\n{filler}"]
        + [f"Secțiunea {i}\n{filler}" for i in range(40)]
        + ["Bugetul alocat pentru securitatea informatică a fost de 120 000 lei."]
        + [f"Anexa {i}\n{filler}" for i in range(10)]
    )
    picked = retrieval.select(text, "Cât a fost bugetul pentru securitate?", 6000)
    assert "120 000 lei" in picked
    assert picked.startswith("Introducere")  # the beginning is kept for orientation
    assert "fragment de la" in picked  # gaps are marked with their position
    assert len(picked) <= 6000 + 200


def test_short_text_is_returned_whole() -> None:
    assert retrieval.select("scurt", "orice", 1000) == "scurt"


def test_summary_intent() -> None:
    for q in ["Rezumă documentul", "fa un rezumat", "Care sunt ideile principale?",
              "Summarize this", "despre ce este lucrarea?", "Кратко перескажи"]:  # fmt: skip
        assert retrieval.wants_summary(q), q
    assert not retrieval.wants_summary("Ce buget are proiectul?")


def test_map_chunks_cover_the_whole_text() -> None:
    text = "".join(f"Paragraful {i}. " * 30 + "\n\n" for i in range(100))
    chunks = retrieval.map_chunks(text, 5000)
    assert "".join(chunks) == text
    assert all(len(c) <= 5000 for c in chunks)


def test_allocate_is_fair() -> None:
    assert allocate([100, 50_000, 80_000], 20_000) == [100, 9950, 9950]
    assert allocate([1000, 2000], 20_000) == [1000, 2000]
    assert allocate([], 1000) == []
