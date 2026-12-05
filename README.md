# SPIA

**Sistem informatic pentru protecția agenților autonomi bazați pe inteligență artificială împotriva atacurilor prin injectarea de instrucțiuni** — aplicația practică a tezei de licență (UTM, SI-231).

- Starea proiectului și deciziile: [`PROJECT_CONTEXT.md`](PROJECT_CONTEXT.md)
- Arhitectura (aprobată): [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) · Wireframe-uri: [`docs/WIREFRAMES.md`](docs/WIREFRAMES.md)
- Cerințe: `docs/specs/SRS_SPIA_v1.0.docx`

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
