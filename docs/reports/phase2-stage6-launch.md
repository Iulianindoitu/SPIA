# Faza 2, Etapa 6: testul de utilizare și documentația

Data: 2026-12-23. **Rezultat: 2 defecte găsite și reparate, documentația adusă la zi. Unirea în `main` și eticheta sunt aprobate de Iulian.**

## Cum s-a încercat

Un script a condus interfața reală în Edge, cu Ollama (`qwen3:0.6b`) și cu date, politici și studii temporare, prin click-uri, tastatură și text introdus. Pentru „Ollama oprit” a pornit un al doilea serviciu, cu o adresă la care nu răspunde nimeni. Laboratorul a rulat numai partea `dev`.

**Nu înlocuiește cele 30 de minute de folosire de către un om**, cerute în plan: scriptul a mers un minut–două la fiecare trecere și vede numai ce i s-a spus să caute.

| Scenariu | Rezultat |
|---|---|
| Chat: răspuns afișat pe măsură ce vine, document curat, document ostil reținut, atac blocat, detaliile deciziei | OK, cu observația de mai jos despre modelul mic |
| Flux: primul, următorul, ultimul, anteriorul pas; redare; panoul etapei | OK |
| Tablou de bord: perioade, grafice, filtru pe agent, export PDF | OK |
| Aprobări: un apel aprobat, unul respins, ambele în istoric | OK |
| Politici: text greșit refuzat la linia lui, diferențe, salvare | **defectul 1**, reparat |
| Laborator: S1, S2, S1+S2, comparare, export CSV | OK |
| Jurnal: filtre, căutare (și `%` ca text), export, lanț verificat | OK |
| Setări: temă, limbă, accent, mărime, păstrate în serviciu | OK |
| Ctrl+K: export, lanț, temă, limbă, bară laterală, prezentare, scurtături, pauza protecției, conversație, regulă | OK |
| Scurtături: Ctrl+1…9 (verificat ecranul final), Ctrl+B, Ctrl+K, Ctrl+Shift+L, Esc. Ctrl+Shift+T a fost apăsat, fără verificarea temei; F11 e încercat în verificarea ghidată, `?` numai prin comanda din Ctrl+K | OK, parțial |
| Ferestre de 800×600 și 1920×1080 | nimic tăiat pe 16 ecrane și secțiuni |
| Ollama oprit | **defectul 2**, reparat; celelalte ecrane merg |

## Probleme găsite

| # | Severitate | Problema și pașii | Rezolvare |
|---|---|---|---|
| 1 | medie | Politici → text YAML greșit: punctul și sublinierea de pe linia greșită nu apăreau. Biblioteca le desenează cu imagini `data:`, refuzate de CSP. Mesajul de sub editor apărea. | desenate în CSS, `57ddd0b9`; verificat în Edge și cu un test care pică pe codul vechi |
| 2 | medie | Ollama oprit → Chat: scria „Niciun model instalat”, iar butonul „Trimite” era inactiv fără explicație. După pornirea Ollama, lista rămânea goală până la redeschiderea ecranului. | mesaj clar și reîncercare la 5 s, `ad53948d`, cu test |

Observații, nu defecte reparate:

- **Modelul mic nu folosește mereu documentul.** În 3 din 4 treceri `qwen3:0.6b` nu a dat prețul din documentul atașat (o dată a repetat întrebarea). Prin același API, `gemma4:12b-it-qat` a răspuns „Cafeaua din document costă 189 lei”, deci documentul ajunge la model. Pentru demonstrații, folosiți modelul mare.
- **O trecere mai lentă (129 s) a avut 3 pași picați:** salvarea politicii, deschiderea unei conversații și a unei reguli din Ctrl+K. Scriptul aștepta un timp fix; după ce a fost schimbat să aștepte rezultatul de pe ecran (cel mult 15 s), pașii au trecut în ambele rulări următoare. Cauza probabilă e încărcarea calculatorului, dar nu a fost demonstrată.
- **Limită a reparației 2** (găsită de agentul `verifier`): după ce s-au găsit modele, chatul nu mai întreabă, deci mesajul „Ollama nu răspunde” nu apare dacă Ollama se oprește mai târziu. Starea din bara laterală se actualizează separat.
- Eroarea YAML e raportată la linia unde se oprește analiza (3), nu unde lipsește paranteza (1): așa o dă biblioteca YAML.

## Verificările pe codul final

| Verificare | Rezultat |
|---|---|
| ruff, mypy, oxlint, tsc, build | fără erori |
| pytest | 435 trecute, apoi 436 cu testul pentru numele scurt al dosarului temporar |
| vitest | 172 trecute, apoi 173 cu testul pentru semnele din editor |
| `ui_check.py` | PASS: 16 ecrane, 4 dimensiuni, 3 scări (214 s) |
| verificarea ghidată (focus, Esc, limbă, axe, F11, Ctrl+1…9) | 5 semnalări, toate deja acceptate în Etapa 2: „received” (valoare din jurnal) de 4 ori și o alarmă falsă axe la editor; 0 mesaje în consolă |
| `smoke_desktop.py`, cu Ollama | PASS (50 s) |
| scenariile de mai sus, ultima trecere | 42 de pași trecuți, 1 picat (modelul mic și documentul) |

## Documentația

- `README.md`: Jurnalul și comenzile rapide, `ui_check.py`, sistemul de design și pașii de contribuție.
- `docs/WIREFRAMES.md`: versiunea 2.0; Modele și Setări redesenate după ecranele de acum.
- `docs/ARCHITECTURE.md`: semnele din editor, Ollama oprit; tabelul testelor nu mai pomenește Playwright, care nu e folosit.
- `docs/MANUAL.md` și `PROJECT_CONTEXT.md`: starea curentă.

`docs/VERIFICATION.md` a rămas la starea din `etapa-14`: cerințele nu au fost reverificate una câte una.

## Ce nu s-a verificat

- Folosirea de către un om, 30 de minute.
- `claude-review` pe GitHub: cere secretul `ANTHROPIC_API_KEY`.
- Partea `test` a scenariilor: nerulată, conform regulii.

## Lansarea

Iulian a aprobat pe 2026-12-23 urcarea ramurii, apoi unirea în `main` și eticheta `v2.0.0-ui-redesign`. Condiția pusă înainte de unire: `backend` și `frontend` să treacă pe ultimul commit al pull requestului nr. 2.

Ramura `etapa-ui` se păstrează; ștergerea ei e opțională. Rămân de făcut de proprietarul depozitului: regula de protecție pentru `main` și, opțional, secretul `ANTHROPIC_API_KEY`.
