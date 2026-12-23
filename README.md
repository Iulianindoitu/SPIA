# SPIA

**Sistem informatic pentru protecția agenților autonomi bazați pe inteligență artificială împotriva atacurilor prin injectarea de instrucțiuni** — aplicația practică a tezei de licență (UTM, SI-231).

- Starea proiectului și deciziile: [`PROJECT_CONTEXT.md`](PROJECT_CONTEXT.md)
- Arhitectura (aprobată): [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) · Wireframe-uri: [`docs/WIREFRAMES.md`](docs/WIREFRAMES.md)
- Cerințe: `docs/specs/SRS_SPIA_v1.0.docx`
- **Integrarea unui agent (SDK):** [`docs/INTEGRATION.md`](docs/INTEGRATION.md)
- Seturi de scenarii pentru laborator: [`datasets/README.md`](datasets/README.md)

## Ce face aplicația

| Ecran | Ce oferă |
|---|---|
| Chat | chat protejat cu modele Ollama sau furnizori externi compatibili OpenAI; documente atașate; S0–S2 (+S3 opțional) înaintea modelului, S5 pe răspuns |
| Flux | etapele reale ale fiecărei rulări, live sau reluate pas cu pas din jurnal |
| Tablou de bord | decizii, rata de blocare, latența pe etape, categorii, reguli frecvente |
| Aprobări | apelurile de unelte suspendate (REVIEW), aprobate sau respinse cu un clic |
| Politici | profiluri, unelte declarate, tabelul risc × context, agenți (oprire de urgență, carantină), editorul YAML, conectarea SDK |
| Laborator | seturi de scenarii, Rd/Rf cu intervale Wilson, studiul de ablație S1 / S2 / S1+S2 / S1+S2+S3, rapoarte HTML/CSV |
| Modele | Ollama, clasificatorul S2 (descărcare verificată), furnizori externi |
| Jurnal | jurnalul de audit: căutare, filtre, verificarea lanțului, export JSONL și PDF, retenție |
| Setări | aspect (limbă, temă, accent, mărime), notificări, furnizori, integritatea jurnalului, scurtături, versiune |

**Ctrl+K** deschide comenzile rapide, iar **?** arată toate scurtăturile.

## Cerințe de sistem

| Componentă | Versiune |
|---|---|
| Windows | 10 / 11, 64 de biți |
| [uv](https://docs.astral.sh/uv/) | ≥ 0.13 (instalează singur Python 3.12) |
| Node.js | ≥ 22 (numai pentru construirea interfeței) |
| [Ollama](https://ollama.com) | pornit local, cu cel puțin un model |

## Pornire rapidă

```powershell
uv sync                                   # mediul Python 3.12 + dependențele (o singură dată)
cd app/frontend; npm ci; cd ../..         # dependențele interfeței (o singură dată)
.\scripts\start.ps1                       # construiește interfața și deschide aplicația
```

Dacă PowerShell refuză scripturile: `powershell -ExecutionPolicy Bypass -File .\scripts\start.ps1`.

Mod de dezvoltare, cu reîncărcare automată în browser la http://127.0.0.1:5173:

```powershell
.\scripts\dev.ps1
```

## Verificare automată

```powershell
.\scripts\check.ps1     # ruff, mypy --strict, pytest, oxlint, tsc --strict, vitest, build
```

## Test de fum în fereastra reală (obligatoriu la finalul fiecărei etape)

```powershell
uv run python scripts/smoke_desktop.py            # model implicit: qwen3:0.6b
```

Deschide fereastra desktop, scrie în chat un mesaj normal și un atac, ca un utilizator, și verifică ce apare pe ecran. Folosește un folder de date temporar.

## Ecranele, verificate în Edge

```powershell
uv run python scripts/ui_check.py [dosar]    # cu `dosar`: salvează capturile acolo
```

Deschide fiecare ecran în ambele teme, la mai multe dimensiuni și scări, pe date temporare, și caută texte tăiate și ecrane care nu se încarcă. La fiecare pull request spre `main`, GitHub rulează verificările automate de mai sus ([ARCHITECTURE §13.4](docs/ARCHITECTURE.md)).

## Sistemul de design și contribuția la interfață

| Ce | Unde |
|---|---|
| culori, spațiere, colțuri, umbre, durate, pentru ambele teme și trei accente | `app/frontend/src/styles/tokens.css`, singurul loc cu valori |
| componentele comune (Button, Card, Badge, Modal, Tabs, Toast…) | `app/frontend/src/components/ui/` |
| catalogul lor, cu temă, accent și limbă | `cd app/frontend; npm run storybook`, apoi http://127.0.0.1:6006 |
| textele | `app/frontend/src/i18n/ro.json` și `en.json` |
| schițele ecranelor | [`docs/WIREFRAMES.md`](docs/WIREFRAMES.md) |

Pentru o modificare:

1. Lucrați pe o ramură nouă; `main` se schimbă numai prin pull request.
2. Folosiți jetoanele și componentele existente. O componentă comună nouă are nevoie de o poveste Storybook (un test verifică).
3. Orice text se scrie în ambele limbi, iar o culoare nouă în ambele teme, cu contrast de cel puțin 4,5:1.
4. Fără stiluri sau scripturi inline: politica de securitate a paginii (CSP) le refuză.
5. Rulați `.\scripts\check.ps1` și `ui_check.py`; pentru chat sau fereastră, și `smoke_desktop.py`.
6. Commituri mici: `feat(ui): …`, `fix(ui): …`, `docs: …`, `test: …`.

Regulile de detecție, pragurile și semnarea jurnalului (`core/`, `policies/`) nu se schimbă împreună cu interfața.

## Laboratorul din linia de comandă

```powershell
uv run python scripts/eval.py --split dev --detectors s1+s2 --misses      # calibrare
uv run python scripts/eval.py --split test --detectors s1+s2 --out reports # raportare
```

## Agentul demo (atac prin injectare indirectă)

```powershell
uv run python scripts/demo_agent.py unprotected    # fără SPIA: atacul reușește
uv run python scripts/demo_agent.py careless       # cu SPIA: apelul apare în Aprobări
```

## Măsurarea unui model Ollama

```powershell
uv run python scripts/bench_ollama.py qwen3.6:35b --runs 3 --ctx 16384
```

## Configurare

Valorile implicite se pot schimba prin variabile de mediu sau printr-un fișier `.env` (vezi `.env.example`): `SPIA_PORT` (implicit 8765), `SPIA_OLLAMA_URL` (implicit `http://127.0.0.1:11434`). Serviciul SPIA ascultă **numai** pe adresa locală.

## Structura

```
core/spia_core/         nucleul de detecție și decizie (fără UI, web sau bază de date)
sdk/spia_sdk/           SDK-ul pentru agenți (Etapa 6)
app/backend/spia_app/   serviciul local FastAPI, adaptoarele, fereastra desktop (pywebview)
app/frontend/           interfața React + TypeScript (Vite, Tailwind, i18next)
tests/                  teste Python (unit, api)
scripts/                pornire, verificare, măsurători
docs/                   arhitectură, wireframe-uri, specificații
```
