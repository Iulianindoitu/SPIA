# Faza 2, Etapa 2: revizuirea codului

Data: 2026-12-23. S-a citit diferența dintre `main` și `etapa-ui`. Autorul codului și cel al revizuirii sunt același (Claude), deci o revizuire făcută de altcineva rămâne utilă.

**Rezultat: niciun `blocker`. 3 probleme `major`, toate reparate; 10 `minor`, toate reparate; 7 `nit`, dintre care 3 reparate.** Problemele marcate „și în `main`” existau înaintea interfeței noi.

## 2.1 Inventar

| | |
|---|---|
| Fișiere | 181: 107 adăugate, 73 modificate, 1 șters |
| Linii | +12.621 / −1.874 (cu reparațiile din această etapă) |
| `core/spia_core`, `sdk`, `policies`, `datasets` | **nicio modificare** |
| Dependențe Python noi | niciuna |
| Dependențe npm noi, în aplicație | `@codemirror/*` (6 pachete), `@lezer/highlight`, `@fontsource/inter`, `@fontsource/jetbrains-mono`, `@tanstack/react-virtual`, `cmdk`, `pdfmake`, `recharts` |
| Dependențe npm noi, numai la dezvoltare | `storybook`, `@storybook/react-vite`, `@types/pdfmake` |

## 2.2 Probleme găsite

### Major

| Loc | Problemă | Stare |
|---|---|---|
| `components/CodeEditor.tsx` | În editorul de politici, `Ctrl+Z` putea goli fișierul sau aduce textul altui fișier în cel deschis, de unde putea fi salvat | reparat, `589aa5f5`, test nou |
| `screens/LabScreen.tsx` | Schimbarea limbii oprea evaluarea în curs și reseta alegerile (și în `main`) | reparat, `a1853f18`, test nou |
| `screens/ChatScreen.tsx` | Butonul de ștergere a unei conversații nu putea fi atins cu tastatura: `invisible` îl scotea din ordinea Tab (și în `main`) | reparat, `8bdd116a`; verificat cu Tab real, fără test unitar |

### Minor

| Loc | Problemă | Stare |
|---|---|---|
| `screens/LabScreen.tsx` | Alegerea părții și a detectoarelor nu arăta focusul (și în `main`) | reparat, `8bdd116a` |
| `components/Markdown.tsx` | Un bloc de cod lat nu putea fi derulat din tastatură (axe) | reparat, `8bdd116a` |
| `components/dashboard/Charts.tsx` | Tab se oprea pe inelul de decizii, ascuns cititoarelor de ecran (axe) | reparat, `8bdd116a` |
| `screens/ApprovalsScreen.tsx` | Decizia asupra unui apel ștergea selecția celorlalte | reparat, `a16770eb`, test nou |
| `screens/ApprovalsScreen.tsx` | A doua decizie ștergea starea „în lucru” a primei | reparat, `a16770eb` |
| `screens/ChatScreen.tsx` | Schimbarea modelului eșua fără mesaj (și în `main`) | reparat, `a16770eb` |
| `components/DemoModePanel.tsx`, `OverrideForm.tsx` | Text alb pe culori deschise în tema închisă, în afara tokenilor (și în `main`) | reparat, `a16770eb` |
| `main.tsx` | O eroare în afara ecranelor lăsa fereastra goală | reparat, `a16770eb` |
| `components/AuditPanel.tsx` | Schimbarea limbii reîncărca jurnalul de la început | reparat, `a16770eb` |
| `components/settings/GeneralTab.tsx` | Redeschiderea ghidului eșua fără mesaj | reparat, `a16770eb` |

### Nit

| Loc | Problemă | Stare |
|---|---|---|
| `CommandPalette`, `JsonView`, `Integrity`, `Compare` | Funcții ajutătoare exportate din fișiere de componente (4 avertismente `oxlint`) | reparat: mutate în fișiere proprii |
| `components/PolicyEditor.tsx` | Alarmă falsă `set-state-in-effect` | reparat: excepție cu explicație |
| `vite.config.ts` | 2 avertismente `useless-escape` (și în `main`) | reparat |
| `components/PolicyEditor.tsx` | Dacă reîncărcarea eșuează după o salvare reușită, mesajul e general | nereparat: rar, iar fișierul e salvat |
| `components/CommandPalette.tsx` | O conversație aleasă din paletă în timpul unui răspuns e ignorată | nereparat: protejează răspunsul în curs |
| `api/shell.py` | PDF-ul se scrie pe bucla de evenimente | nereparat: cel mult 30 MB, un singur utilizator |
| `components/Onboarding.tsx` | Un comentariu prea lung | nereparat |

Verificate și fără problemă: rularea vechilor evaluări (formatul nu s-a schimbat de la prima versiune), celelalte efecte care depind de limbă (`App`, `PolicyEditor`, `StudyScreen`: repornesc doar un ceas sau o validare).

## Lista de verificare

| Punct | Constatare |
|---|---|
| Arhitectură | `components/ui` nu depinde de ecrane; fiecare ecran se încarcă separat |
| Lizibilitate | niciun `TODO`, `console.log` sau `any` în aplicație |
| Teste | 159 în interfață (3 noi). Fiecare componentă din `ui` are o poveste randată de teste. Acoperirea nu e configurată, deci **nu e măsurată** |
| Securitate | CSP strict (`default-src 'self'`), niciun `dangerouslySetInnerHTML`, imaginile din răspunsuri rămân blocate. Examinarea completă e Etapa 5 |
| Performanță | JavaScript la pornire: 677 kB în `main`, 513 kB pe ramură. Graficele, editorul și PDF-ul se încarcă la cerere |
| Accesibilitate | regulile axe WCAG 2.1 A/AA pe 16 ecrane × 2 teme; contrastul tokenilor e testat pentru cele 3 accente; animațiile respectă `prefers-reduced-motion`. Rămâne o semnalare axe, alarmă falsă: zona de derulare a editorului de politici. Axe nu vede câmpul `contenteditable` din ea, dar Tab real îl atinge (39 din 39 de controale pe ecran) |
| Documentație | rutele și bibliotecile noi sunt în `ARCHITECTURE.md` |

### Teste existente modificate pe ramură

Am citit fiecare linie eliminată din testele interfeței: urmează ecranele refăcute, fără praguri coborâte. În `contrast.test.ts` culorile se citesc acum din `tokens.css`, iar verificarea acoperă și accentele. Perechea „fundal pe galben” a devenit „fundal pe roșu”, pentru că insigna aprobărilor și-a schimbat culoarea. În această etapă, la două teste s-a schimbat numai calea importului (`CommandPalette`, `JsonView`).

Cele trei teste noi pică pe codul vechi și trec pe cel reparat.

## Verificări pe codul final

| Verificare | Rezultat |
|---|---|
| `pytest` | 434 trecute (259 + 62 + 60 + 49 + 4) |
| `vitest` | 159 trecute, 35 de fișiere |
| `ruff`, `mypy --strict`, `oxlint`, `tsc`, `vite build` | curat; `oxlint` fără avertismente (erau 7) |
| verificarea ghidată (16 ecrane, 2 teme, 2 limbi, Tab, Esc, consolă, axe) | 0 mesaje în consolă; rămân numai cele 4 semnalări acceptate în Etapa 1 și alarma falsă axe de mai sus |
| `scripts/ui_check.py` | `PASS: 16 screens, 4 sizes, 3 scales` (116 s) |
| `scripts/smoke_desktop.py`, cu Ollama | `PASS`, cu testul de laborator corectat (`57de55c8`) |

Partea `test` a setului nu a fost rulată. Nimic nu e urcat pe GitHub sau unit în `main`.
