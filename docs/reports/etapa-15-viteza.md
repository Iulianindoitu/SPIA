# Etapa 15: viteză și cod mai ușor de întreținut

Data: 2026-12-24, ramura `etapa-15` (din `main`, neunită). Cerințele: `docs/PROMPT_ETAPA_14.md`, Etapa 15.

## Cifre, înainte și după

Aceeași mașină, `uv run python scripts/perf_bench.py --ui`: 50 000 de rulări (~350 000 de evenimente), serviciul real, un model fals care scrie 250 de tokeni pe secundă. Median din 7–9 cereri.

| Ce | Înainte | După | Ținta |
|---|---|---|---|
| Tablou de bord, 24 de ore | 96 ms | 11 ms | < 100 ms |
| Tablou de bord, 7 zile | 170 ms | 25 ms | < 100 ms |
| Tablou de bord, 30 de zile | 438 ms | 89 ms | < 100 ms |
| Tablou de bord, tot | 433 ms | 88 ms | < 100 ms |
| Tablou de bord, 7 zile, un agent | 51 ms | 14 ms | < 100 ms |
| Tablou de bord, tot, un agent | 174 ms | 39 ms | < 100 ms |
| Seturi de scenarii, prima deschidere | 1 611 ms | 3,4 ms (citite în fundal după pornire) | < 50 ms după prima încărcare |
| Seturi de scenarii, apoi | 2,0 ms | 2,3 ms | < 50 ms |
| `GET /policies` | 68 ms | 1,4 ms | — |
| Cereri în repaus pe Chat, în 20 s | 19 | 0 (un flux deschis) | un singur flux |
| O scriere în jurnal, medie | 0,39 ms, în bucla de evenimente | 0,52 ms, pe firul jurnalului | în afara buclei |
| Răspuns de 800 de tokeni, 100 de mesaje: script | 1 332 ms | 1 219 ms | — |
| Același răspuns: layout și stiluri | 1 023 ms | 587 ms | — |

**Ce nu s-a îmbunătățit:**

- timpul de script la redarea răspunsului a rămas aproape la fel; câștigul e la layout. Ce rămâne e reinterpretarea textului Markdown la fiecare cadru. Un model real pe acest calculator scrie ~9 tokeni pe secundă, nu 250;
- prima deschidere a Tabloului de bord în primele secunde după pornire, înainte de pregătirea din fundal, durează 773 ms la 50 000 de rulări;
- o scriere în jurnal durează puțin mai mult, din cauza trecerii pe alt fir.

## Ce s-a schimbat

- **Tabloul de bord:** agregare și p95 în SQL, indecși noi (migrarea 0012, numai indecși). Sumele pe etape ale evenimentelor vechi se țin în memorie; un test le compară cu o numărare simplă.
- **`GET /events`:** un singur flux pentru protecție, mod demonstrativ, aprobări, furnizor și jurnal. Fără el, interfața întreabă periodic, ca înainte. O fereastră ascunsă nu cere nimic.
- **Politici și seturi:** se recitesc numai când se schimbă un fișier.
- **Jurnalul:** un singur fir scrie, în ordinea apelurilor. Un test refuză orice scriere sincronă dintr-o funcție `async`.
- **Cod împărțit:** `ChatScreen.tsx` 813 → 486 de linii, `services/chat.py` 928 → 664, `lib/api.ts` pe domenii.

## Defecte găsite și reparate

Fiecare are un test, văzut picând înainte de reparație (primele trei, chiar pe codul din `main`).

1. **Un mesaj oprit înainte de decizie ajungea la model.** „Oprește” în timpul analizei lăsa mesajul fără decizie, dar „complet”, iar întrebarea următoare îl trimitea modelului ca istoric. Un atac putea trece astfel; **defectul e în `main`**, deci și în `v2.0.0-ui-redesign`. Acum, un mesaj fără decizie nu intră în istoric.
2. **Un răspuns terminat devenea „întrerupt”** dacă fereastra se închidea exact la ultimul eveniment.
3. **Un răspuns oprit înainte de apelul modelului rămânea „se scrie”** până la repornire.
4. **„Protejat” rămânea afișat când serviciul se bloca** fără să se închidă: fiecare întrebare nouă o anula pe cea fără răspuns. Acum, 5 s fără răspuns înseamnă „Stare necunoscută”.
5. **Răspunsul se reconstruia complet la fiecare bucată de text** și se pierdea textul selectat din el.

Alte trei greșeli, introduse chiar în această etapă, au fost prinse înainte de final, prin măsurători, teste și recitirea codului: interogarea pe un agent mai lentă din cauza indexului nou, starea veche a protecției readusă de un eveniment fără legătură, comutarea eșuată rămasă pe „necunoscut”.

## Verificări

| Comandă | Rezultat |
|---|---|
| `.\scripts\check.ps1` | PASS: 452 pytest, 188 vitest, ruff, mypy, oxlint, tsc, build |
| `uv run python scripts/ui_check.py` | PASS: 16 ecrane, 4 dimensiuni, 3 scări; capturi văzute în ambele teme, la 944×601 și 1264×781: Chat, Tablou de bord, Aprobări, Flux; plus mesajul blocat și protecția oprită |
| `uv run python scripts/smoke_desktop.py` | PASS, în fereastra reală, cu Ollama și S2 |
| `scripts/perf_bench.py --ui` | cifrele de mai sus, pe codul final |

Niciun test existent nu și-a schimbat așteptările (o singură linie modificată: o cale într-un comentariu).

## Abateri și observații

- `scripts/ui_check.mjs` oprește fluxul în trecerea cu stări simulate; altfel, starea reală ar acoperi-o pe cea simulată. Nicio verificare nu a fost slăbită.
- Seturile de scenarii aveau deja un cache din etapele interfeței; aici s-a adăugat citirea numai a setului schimbat și cea din fundal. Scheletul din Laborator exista. `PlaceholderScreen` era deja scos.
- `core/`, `policies/`, `sdk/` și `datasets/` sunt neatinse. Partea `test` nu a fost rulată.

## Ce nu s-a putut verifica

- comportamentul pe o bază de date reală cu zeci de mii de rulări: datele sunt inventate;
- pauza la minimizare în fereastra reală: e testată numai în jsdom;
- folosirea de către un om.

## De decis de Iulian

1. Unirea ramurii `etapa-15` în `main` și urcarea pe GitHub.
2. Etapa 16 (nu a fost începută).
3. `UI_Verification.md` și `promt_nou.md` sunt în dosar, dar nu în git: se adaugă sau rămân locale?
