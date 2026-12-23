# CLAUDE.md — SPIA

SPIA protejează agenții AI de injectarea de instrucțiuni: aplicație Windows locală, lucrare de licență. Începe cu `PROJECT_CONTEXT.md`, secțiunea „Unde am rămas”. Utilizatorului i se răspunde în română.

## Comenzi

| Ce | Comanda (din rădăcină) |
|---|---|
| Toate verificările | `.\scripts\check.ps1` |
| Teste Python | `uv run pytest -q` |
| Teste interfață | `cd app/frontend; npm test` |
| Lint, tipuri și build pentru interfață | `cd app/frontend; npm run lint; npm run build` |
| Ecranele, în Edge | `uv run python scripts/ui_check.py [dosar]` |
| Fereastra reală, cu Ollama | `uv run python scripts/smoke_desktop.py` |
| Pornirea aplicației | `.\scripts\start.ps1` |

## Reguli

- Nu se unește nimic în `main` și nu se urcă nimic pe GitHub fără acordul explicit al utilizatorului. Depozitul e public.
- Un test picat se rezolvă în cod. Dacă testul însuși e greșit, întreabă înainte de a-l schimba.
- Decizia (fail-closed), semnarea HMAC, regulile și pragurile din `core/` și `policies/` nu se ating fără motiv și fără acord.
- Partea `test` a seturilor de scenarii nu se rulează la calibrare; reglajele se fac numai pe `dev`.
- „Gata” înseamnă comandă rulată și rezultat văzut. Ce nu a fost verificat se spune.
- La ambiguități: soluția cu riscul cel mai mic, notată în raport.

## Convenții

- Orice text din interfață există în `ro.json` și `en.json`; orice culoare, în ambele teme.
- Culorile, distanțele și duratele vin din `app/frontend/src/styles/tokens.css`. Componentele comune sunt în `components/ui/`, fiecare cu o poveste Storybook.
- Comentariile din cod sunt în engleză, scurte, și explică de ce.
- Commituri: `feat(ui): …`, `fix(ui): …`, `chore(ci): …`, `docs: …`, `test: …`, câte un subiect.

## Capcane cunoscute

- CSP strict: fără stiluri sau scripturi inline din biblioteci. CodeMirror stă de aceea într-un shadow root.
- Fereastra pywebview pierde `localStorage` la închidere; preferințele se salvează prin `/ui-preferences`.
- Un efect React care depinde de `t` rulează din nou la schimbarea limbii: a oprit odată o evaluare în curs. Păstrează cheia, nu textul.
- `invisible` scoate un buton din ordinea Tab. Folosește `opacity-0` cu `focus-visible:opacity-100`.
- Nu reconstrui `dist` cât rulează `smoke_desktop.py` sau aplicația.
- Git Bash strică barele inverse în heredoc și transformă argumentele care încep cu `/` în căi Windows.
- O rută nouă fără token face să pice `tests/api/test_route_auth.py`; e intenționat.

## Documentație

`docs/ARCHITECTURE.md` (cum e construit) · `docs/WIREFRAMES.md` (ecranele) · `docs/INTEGRATION.md` (SDK) · `docs/MANUAL.md` (utilizator) · `docs/reports/` (verificările)

La oprire, `scripts/stop_check.py` rulează pytest și vitest dacă s-a schimbat codul.
