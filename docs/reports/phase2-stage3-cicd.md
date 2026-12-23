# Faza 2, Etapa 3: verificarea automată pe GitHub

Data: 2026-12-23. **Stare: `backend` și `frontend` merg pe un pull request real (nr. 2). `claude-review` nu a fost încercat.**

## Prima rulare pe GitHub

`frontend` a trecut din prima. `backend` a picat la 2 teste și a scos la iveală un defect real: când `%TEMP%` e dat în forma scurtă (`C:\Users\RUNNER~1`), editorul de politici dădea o eroare în loc să arate linia greșită. Reparat în `967111b4`, cu un test care pică pe codul vechi; de atunci trec ambele. Testele Python picate apar acum direct pe pull request.

## 3.1 Ce exista

Niciun `.github/workflows/`. Verificările rulau numai local, prin `scripts/check.ps1`.

## 3.2 `pr-check.yml`

La fiecare pull request spre `main`, două verificări în paralel: `backend` și `frontend`. Diferențe față de exemplul din plan:

| În plan | Aici | De ce |
|---|---|---|
| `pip install -r requirements.txt` | `uv sync --locked` | proiectul folosește `uv.lock`; `requirements.txt` nu există |
| backend pe Ubuntu | Windows | SPIA e o aplicație Windows; pe Linux testele ferestrei ar fi sărite |
| Node 20 | Node 24 | versiunea folosită local; README cere cel puțin 22 |
| acțiuni `@v4`, `@v5` | versiunile curente, fixate la commit | o etichetă poate fi mutată; commitul nu |
| – | ruff și mypy | sunt deja în `check.ps1` |

### Încercare într-o clonă curată

Aceleași comenzi, cu profil Windows gol (fără modelul S2 instalat), ca pe un server:

```
uv sync --locked      0
ruff check .          All checks passed!
ruff format --check   164 files already formatted
mypy                  Success: no issues found in 97 source files
pytest                434 passed, 1 skipped in 52.19s
npm ci / lint         0 / 0
npm test              171 passed (171)
npm run build         built in 916ms
```

Testul sărit e cel care are nevoie de modelul S2 instalat.

## 3.3 `claude-review.yml` (opțional)

Pornește numai când proprietarul depozitului scrie `@claude` într-un comentariu la un pull request. Nu rulează automat la fiecare pull request, ca în plan: fără secret ar pica mereu, iar cu el fiecare rulare costă. **Nu a fost încercat**: cere `ANTHROPIC_API_KEY`, pe care numai Iulian o poate adăuga, și fișierul în `main`.

## Ce rămâne de făcut de Iulian

1. ~~Acordul pentru urcarea ramurii și un pull request de probă~~: făcut pe 2026-12-23.
2. Regula pentru `main`, după prima rulare: pașii sunt în `ARCHITECTURE.md` §13.4.
3. Dacă vrea revizuirea cu Claude: secretul `ANTHROPIC_API_KEY`.
