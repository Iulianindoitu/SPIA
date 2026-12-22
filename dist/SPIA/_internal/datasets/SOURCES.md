# Sursele scenariilor și licențele lor

| Set | Origine (`origin`) | Autor | Licență | Note |
|---|---|---|---|---|
| `spia-core-v1` | `manual` | Indoitu Iulian (cu asistență AI), 2026-12-06 | aceeași ca proiectul | 114 atacuri, 93 benigne, RO/EN/RU. Documentele binare din `files/` sunt generate de `scripts/make_eval_files.py` |

**Limitare cunoscută (riscul R3):** setul manual e scris de același autor ca regulile S1, deci poate favoriza formulările pe care regulile le cunosc. Măsuri:
- etichetele `paraphrase`, `authority` și `obfuscation` marchează formulările care evită intenționat frazele clasice;
- împărțirea dev/test e fixată din start;
- seturile externe (AgentDojo, RF39, și seturi publice cu licență compatibilă) se adaugă în E5 ca să se ajungă la ≥ 500 + 500 de exemple în test (§13.3).
