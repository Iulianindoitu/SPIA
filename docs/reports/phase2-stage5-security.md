# Faza 2, Etapa 5: verificarea securității

Data: 2026-12-23. Diferența `main` → `etapa-ui`, plus istoricul ramurii. Depozitul de pe GitHub este **public**, deci tot ce se urcă e vizibil oricui.

**Rezultat: nicio problemă de securitate găsită în schimbările ramurii.** Două teste noi păzesc de acum rutele și textul ostil. E o verificare făcută de autorul codului, nu un audit independent.

## 5.1 Nucleul

```
$ git diff main..HEAD --stat -- core sdk policies datasets
(nimic)
```

Decizia, regula fail-closed, semnarea HMAC, politicile și pragurile sunt neatinse; nu e nimic de anulat. Serviciul (`app/backend`) are rute noi, documentate în `ARCHITECTURE.md` §6.4:

| Rută nouă | Protecție |
|---|---|
| `POST /reports/{fel}/pdf` | cel mult 30 MB, trebuie să înceapă cu `%PDF-`, felul dintr-o listă de trei; numele și dosarul le alege serviciul |
| `POST /updates/check` | se conectează la GitHub numai la cerere sau dacă utilizatorul a activat verificarea; nu descarcă nimic; adresa afișată e a noastră, nu cea din răspuns |
| `GET /audit/rules`, `POST /audit/export/stream`, `GET /tool-calls/{id}/context` | numai citire; căutarea din jurnal folosește parametri, cu `%` și `_` neutralizate |
| `GET/PUT /ui-preferences` | numai valori din liste fixe |

## 5.2 Secrete și date personale

| Căutare | Rezultat |
|---|---|
| cuvintele `api key`, `token`, `password`, `secret`, `bearer` în diferență | 51 de linii, toate citite: jetoane de design, texte ale interfeței, teste și scripturi care generează tokenul la rulare |
| valori cu formă de cheie, în diferență și în tot istoricul ramurii | una: suma de control din `storybook.lock` |
| căi personale și adrese de e-mail în diferență | 0 |

Existau deja în `main`: calea `C:\Users\IULIAN\SPIA_v1` în `PROJECT_CONTEXT.md` (numele contului Windows, fără alt risc) și adrese inventate din setul public BIPIA.

## 5.3 Dependențe

```
$ npm audit --omit=dev     found 0 vulnerabilities
$ npm audit                found 0 vulnerabilities
$ npm audit signatures     329 packages have verified registry signatures
```

Toate pachetele vin din registrul npm. Licențe: permisive, plus 12 pachete MPL-2.0. Nicio dependență Python nouă. Partea Python a fost verificată ulterior (2026-12-23) cu `pip-audit`, pe cele 88 de pachete din `uv.lock`: nicio vulnerabilitate cunoscută.

| Pachet | De ce | Alternativă mai mică |
|---|---|---|
| `@codemirror/*`, `@lezer/highlight` | editorul YAML cu erori pe linie, compatibil cu CSP strict | un câmp simplu, fără marcaje; 362 kB, numai la Politici |
| `recharts` | graficele tabloului de bord | SVG scris de mână; 437 kB, numai la tabloul de bord |
| `pdfmake` | rapoarte PDF cu text selectabil și diacritice, fără server | `jsPDF` e mai mic, dar tabelele cer cod propriu; 1.703 kB, numai la export |
| `cmdk` | paleta de comenzi accesibilă din tastatură | cod propriu; 59 kB, la prima deschidere |
| `@tanstack/react-virtual` | jurnalul cu mii de rânduri | nu are rost ceva mai mic |
| `@fontsource/*` | fonturi locale, fără cereri la Google | fonturile sistemului |
| `storybook` și tipurile | numai la dezvoltare; telemetria e oprită | – |

## 5.4 Text generat de modele

- Niciun `dangerouslySetInnerHTML`, `innerHTML`, `eval` sau `document.write` în aplicație.
- `react-markdown` cu `skipHtml`: HTML-ul din răspunsuri e eliminat, imaginile nu se încarcă (canal de exfiltrare), linkurile apar ca text.
- CSP: `default-src 'self'`, fără scripturi inline, `frame-ancestors 'none'`. Serviciul ascultă numai pe calculatorul local și refuză alt `Host`.
- Textul din graficele PDF și din raportul HTML e neutralizat (`escape`).

## Teste noi (`f50b1dcf`)

| Test | Ce garantează |
|---|---|
| `tests/api/test_route_auth.py` | ia lista rutelor din aplicație și cere 401 fără token și cu tokenul celuilalt rol. O rută nouă neprotejată îl face să pice. Singura excepție: `/health` |
| `src/test/hostile.test.tsx` | 12 afișări (chat, decizie, constatări, jurnal, flux, aprobări, JSON, diferențe) primesc `<script>`, `onerror`, `javascript:`, `<iframe>`, formulare. Nu apare niciun element, atribut `on…` sau adresă din text |

```
tests/api/test_route_auth.py      1 passed
src/test/hostile.test.tsx         12 passed
```
