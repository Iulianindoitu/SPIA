# Faza 2, Etapa 1: verificare automată completă

Data: 2026-12-23. Ramura verificată: `etapa-ui` (în plan: `feat/ui-redesign`). Baseline: `main` la `11e11638`, punctul din care pornește ramura, într-o copie separată cu dependențele ei (`uv sync`, `npm ci`).

**Rezultat: nicio regresie față de `main`.** Patru defecte găsite și reparate. Un test e instabil și așteaptă acordul lui Iulian pentru a fi modificat.

## 1.1 Comenzi și rezultate

Comenzile sunt cele din `scripts/check.ps1`, rulate în paralel; testele Python sunt împărțite în bucăți, iar cele de timp rulează singure, la sfârșit. Toate codurile de ieșire din tabel sunt 0.

| Verificare | `main` | `etapa-ui` |
|---|---|---|
| `pytest --tb=short -q` | 415 trecute (251 + 61 + 46 + 53 + 4) | 434 trecute (259 + 62 + 60 + 49 + 4) |
| picate / sărite | 0 / 0 | 0 / 0 |
| `vitest run` | 74 trecute, 23 de fișiere | 156 trecute, 34 de fișiere |
| `ruff check`, `ruff format --check`, `mypy --strict` | curat | curat |
| `oxlint` | 0 erori, 2 avertismente | 0 erori, 7 avertismente |
| `tsc -b` și `vite build` | fără avertismente | fără avertismente |
| `scripts/ui_check.py` | PASS: 9 ecrane, 4 dimensiuni, 3 scări (115 s) | PASS: 16 ecrane, 4 dimensiuni, 3 scări (81 s) |

Durata tuturor testelor, cu lint și build: 40 s pe `main`, 31 s pe `etapa-ui`. Diferența nu înseamnă nimic: pe `main` `mypy` a rulat fără cache.

Testele Python au rulat înaintea reparațiilor de mai jos, care ating numai interfața. Restul coloanei `etapa-ui` e de pe codul final.

## 1.2 Regresii

- **Teste care treceau și acum pică:** niciunul.
- **Teste Python șterse sau modificate:** niciuna; diff-ul din `tests/` conține numai adăugiri. Unele teste ale interfeței au fost adaptate la ecranele refăcute; se examinează în Etapa 2.
- **Acoperire:** nu e configurată (nici `pytest-cov`, nici `@vitest/coverage`), deci nu e măsurată.
- **5 avertismente noi `oxlint`:**
  - 4 × `only-export-components` (`CommandPalette`, `JsonView`, `Integrity`, `Compare`): o funcție ajutătoare e exportată din fișierul unei componente. Afectează doar reîncărcarea rapidă în dezvoltare. De mutat în Etapa 2, ca „nit”.
  - 1 × `set-state-in-effect` (`PolicyEditor.tsx:51`): alarmă falsă, starea se schimbă după răspunsul serviciului.
- `chunkSizeWarningLimit` e ridicat pe ramură la 1800 kB. Singurul fișier peste limita obișnuită de 500 kB este `pdf` (1.703 kB), încărcat la primul „Export PDF”.

## 1.3 Verificarea ghidată

Făcută de un script în Edge fără fereastră, cu serviciul real, date de probă și taste reale, plus privirea capturilor în engleză. **Nu a verificat-o un om**; asta rămâne pentru Etapa 6.

| Punct | Rezultat |
|---|---|
| Încărcare fără erori în consolă | 16 ecrane (10 + 6 file din Setări), 0 erori și 0 avertismente după reparații |
| Temă deschisă / închisă | corectă pe toate; niciun text sub pragul de contrast 4,5:1 (3:1 la text mare). Nu sunt măsurate textele pe gradient sau cu transparență |
| RO / EN | corecte pe toate după reparații, cu observația de mai jos |
| Tastatură (Tab) | toate controalele de pe cele 16 ecrane sunt atinse, cu focus vizibil |
| `Ctrl+K` și `Esc` | deschide și închide pe toate cele 10 ecrane |
| `Esc` pe ferestre | scurtături, starea protecției, etapa din Flux, evenimentul din Jurnal, întrebarea din Aprobări, detaliile deciziei |
| Alte scurtături | `Ctrl+1…9`, `Ctrl+B`, `Ctrl+Shift+L`, `Ctrl+Shift+T`, `F11` |

Observație: în Jurnal, tipul evenimentului (`received`, `decision`, `tool_call`) apare netradus în ambele limbi. E codul din jurnal, după care se și caută, deci rămâne așa. Scriptul îl semnalează de 4 ori.

### Defecte găsite și reparate

| Severitate | Cum se reproduce | Reparație |
|---|---|---|
| major | Jurnal → un eveniment `tool_call`. Scria că rularea „nu mai există (retenție)”, deși nu a existat niciuna, și cerea serviciului ceva inexistent (404 în consolă). O explicație falsă într-un jurnal de probe | `EventDrawer.tsx`: text corect, fără cerere; test nou |
| minor | Cu o notificare pe ecran, schimbarea limbii. Butonul rămânea „Deschide” în engleză | `toast.ts`, `Toast.tsx`, `App.tsx`; test nou |
| minor | Aprobări, în engleză: „tool with a with external content context” | `en.json` |
| nit | Laborator: un rând începea cu „·” | `LabScreen.tsx` |

## Fereastra reală (`scripts/smoke_desktop.py`, cu Ollama)

Două rulări complete: **prima a picat** („lab: metrics not shown”), a doua, pe codul final, a trecut.

Cauza e în test, nu în aplicație. Testul consideră laboratorul terminat când vede „Rata de detecție (Rd)” și „Rulări anterioare”, dar acestea pot apărea cu o clipă înaintea cardului cu metrici. În cinci rulări numai ale laboratorului, cu o copie a testului care măsoară întârzierea, s-a întâmplat o dată; metricile au apărut în cel mult 20 ms.

**Propunere, neaplicată:** `LAB_DRIVER` să aștepte și „Matricea de confuzie”, în aceeași limită de 60 s. Dacă metricile nu apar, testul pică în continuare. Regula planului cere acordul lui Iulian înainte de a modifica un test.

## Ce diferă de plan

- `python ui_check.py` este `scripts/ui_check.py`, iar aplicația se pornește cu `scripts/start.ps1`; `check.ps1` rulează verificările.
- `docs/UI_IMPROVEMENTS.md` nu există în depozit: planul interfeței este `promt_nou.md`, neînregistrat în git.
- `spia_core` se află în `core/spia_core`. Pe ramură nu are nicio modificare; la fel `sdk/`, `policies/` și `datasets/`.
- Partea `test` a seturilor de date nu a fost rulată.

## Rămâne

Acordul pentru corectarea testului, apoi Etapa 2 (code review pe diff).
