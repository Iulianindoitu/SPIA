# PROJECT_CONTEXT — SPIA

> Memoria proiectului. Se citește **primul** la începutul fiecărei sesiuni și se actualizează la sfârșitul fiecărei etape.
> Ultima actualizare: 2026-12-05 · Etapa curentă: **3 livrată pe branch-ul `etapa-3` — așteaptă aprobarea lui Iulian** (Etapele 1 și 2 aprobate și unite în `main`)

---

## 1. Proiectul pe scurt

- **Titlu (teză de licență, UTM, SI-231):** „Sistem informatic pentru protecția agenților autonomi bazați pe inteligență artificială împotriva atacurilor prin injectarea de instrucțiuni” (SPIA).
- **Autor:** Indoitu Iulian, singurul dezvoltator. **Coordonator SRS:** asist. univ. Catruc Mariana.
- **Ce face:** un strat local între utilizator, conținutul extern, agentul LLM și uneltele lui. Analizează intrările (S0–S2, opțional S3), decide prin politici (ALLOW / WARN / BLOCK / REVIEW / ERROR), controlează apelurile de unelte, cere aprobare umană pentru acțiunile riscante și jurnalizează totul într-un jurnal verificabil.
- **Document de referință pentru cerințe:** `docs/specs/SRS_SPIA_v1.0.docx` (SRS v1.0, 10.11.2026). Prompt-ul inițial: `docs/PROMPT_INITIAL.md`.
- **Ținte de acceptare (nivelul Goal din SRS):**

  | Ținta | Valoare | Cerința |
  |---|---|---|
  | Rata de detecție Rd | ≥ 90% | RNF16 |
  | Rata alarmelor false Rf | < 5% | RNF16 |
  | Latența suplimentară | medie < 200 ms, p95 < 400 ms | RNF01 |
  | Timpul de integrare | < 30 min | RNF18 |
  | Scorul SUS | ≥ 75 | RNF17 |

- **Termene (SRS):** v1.0 în aprilie 2027, v1.1 în mai 2027. Jalon intern: toate cerințele Must până la **15.03.2027**.

## 2. Mediul de lucru (verificat 2026-12-05)

| Element | Valoare |
|---|---|
| Sistem de operare | Windows 11 Pro 64 de biți (10.0.26300) |
| Procesor / RAM | AMD Ryzen AI 9 HX 370 (12 nuclee / 24 fire) / 31 GB |
| Placă video | Radeon 890M integrată, fără placă dedicată ⇒ totul proiectat pentru procesor |
| Unelte | Python 3.12.16 în `.venv` (prin `uv` 0.13; sistemul are și 3.14), Node 24, git 2.55 |
| Ollama | 0.40.21 la `127.0.0.1:11434`. Instalate: **`gemma4:12b-it-qat`** (7,2 GB, implicit), `qwen3.6:35b` (22,6 GB, comparații, numai pe procesor), `qwen3:0.6b` (0,5 GB, teste) |
| NPU | AMD XDNA 2 („NPU Compute Accelerator Device”, driver 32.0.20102.3930), funcțional. Ryzen AI Software, FastFlowLM și Lemonade **neinstalate** |
| Locația proiectului | `C:\Users\IULIAN\SPIA_v1`, cu **depozit git propriu** (din Etapa 1). Fiecare etapă se face pe un branch `etapa-N`, unit în `main` după aprobare |

## 3. Arhitectura (APROBATĂ 2026-12-05)

Detalii complete: `docs/ARCHITECTURE.md`. Wireframe-uri: `docs/WIREFRAMES.md`.

- **Varianta E:** pywebview (WebView2) + React/TS (UI) + FastAPI (Python 3.12), un singur runtime Python la execuție.
- **Nucleul `spia_core`** nu depinde de UI, web sau BD. Folosește porturi abstracte (arhitectură hexagonală).
- **SDK `spia_sdk`:** client subțire care comunică cu serviciul local `127.0.0.1`, cu tokenuri separate pentru agent și UI.
- **Pipeline-ul:** Validare → S0 normalizare → S1 reguli → S2 clasificator ONNX → S4 politici (noisy-OR + praguri pe proveniență) → [S3 judecător LLM, zonă gri] → S5 filtru de ieșire. ToolGuard controlează apelurile de unelte.
- **Stocare:** SQLite (WAL). Jurnalul are lanț SHA-256 cu ancoră de retenție. Politicile și scenariile sunt în YAML.

## 4. Tehnologii alese (cu motivul)

| Tehnologie | Motiv |
|---|---|
| Python 3.12 + uv | RNF22; compatibilitatea bibliotecilor ML; dependențe fixate (uv.lock) |
| FastAPI + Pydantic v2 + SSE | streaming și evenimente live, validare, OpenAPI pentru SDK |
| pywebview + React/TS/Vite + Tailwind/shadcn | UI modern într-un singur runtime; ușor de testat cu Playwright |
| SQLite + SQLAlchemy Core + Alembic | tranzacții, durabilitate, migrații |
| ONNX Runtime (CPU) | clasificator rapid pe procesor, fără PyTorch |
| keyring (Credential Manager) | RNF12 |
| ruamel.yaml | erori de politică raportate cu numărul liniei (RNF25) |
| Ollama: `qwen3.6:35b` (MoE ~3B activi, ~23 GB) pentru agent **și** judecătorul S3 | cel mai bun model care încape; un singur model în memorie |
| S2: Horizon-Labs prompt-injection-guard (mmBERT, Apache-2.0, ONNX), small → base | cel mai bun pe date de tip agent în evaluarea independentă arXiv 2610.03448; antrenat și pe injectări indirecte; licență permisivă. PG2 86M/22M = referințe (CM-09) |

## 5. Structura proiectului

```
pyproject.toml · uv.lock          workspace uv (Python 3.12): core, sdk, app/backend
core/spia_core/                   nucleul (gol în E1; pipeline-ul vine în E3)
sdk/spia_sdk/                     SDK (gol în E1; vine în E6)
app/backend/spia_app/
  config.py                       setări SPIA_* (ascultă numai pe loopback)
  security.py                     token UI per lansare (256 de biți), verificare Bearer
  adapters/ollama.py              stare + listă modele; erorile devin stare, nu excepții
  api/system.py · api/models.py   /api/v1/health, /info, /models, /models/providers
  api/chat.py                     /api/v1/chat/conversations[...] + /messages (SSE)
  services/chat.py                cazul de utilizare chat: stocare → model → SSE (aici intră SPIA în E3)
  storage/schema.py · db.py       SQLite WAL, SQLAlchemy Core, migrare Alembic la pornire
  storage/chat_repo.py            conversații și mesaje
  migrations/versions/0001_chat   prima migrare
  main.py                         fabrica FastAPI, TrustedHost (anti DNS-rebinding), servește UI-ul
  server.py                       serviciul fără fereastră (dezvoltare)
  desktop.py                      fereastra pywebview + puntea JS pentru token
app/frontend/                     React 19 + TS 7 (strict) + Vite 8 + Tailwind 4 + i18next
  src/screens/                    registry (8 ecrane), Chat, Models, Settings (limbă), Placeholder
  src/components/                 Sidebar, ProviderBadge, Markdown (sigur: fără imagini/HTML/linkuri active)
  src/lib/                        api.ts (REST + streaming), sse.ts (parser SSE)
core/spia_core/                   contracts, normalize (S0), detectors/rules (S1), engine (S4), pipeline,
                                  policy (YAML), masking (RF23), audit (lanț SHA-256)
policies/                         balanced / permissive / strict + rules/core.yaml (8 reguli RO/EN/RU)
app/backend/spia_app/storage/     + runs_repo.py, audit_repo.py; migrare 0002_audit (run, finding, event)
app/backend/spia_app/api/audit.py /runs/{id}, /audit/verify
tests/                            pytest (110 teste, inclusiv Hypothesis); vitest (20)
scripts/                          dev.ps1, start.ps1, build-ui.ps1, check.ps1, bench_ollama.py
docs/                             ARCHITECTURE, WIREFRAMES, PROMPT_INITIAL, specs/SRS
```

## 6. Funcționalități implementate

**Etapa 1 (2026-12-05, branch `etapa-1`):**
- Aplicația desktop pornește cu `scripts/start.ps1`: serviciul local pe `127.0.0.1:8765` și fereastra WebView2 „SPIA”.
- Ecranul **Modele și agenți** arată starea Ollama (activ / indisponibil / eroare, cu iconiță, text, versiune și latență), modelele instalate (parametri, cuantizare, dimensiune, dată) și un mesaj de ajutor când Ollama lipsește (RF31, RNF08).
- Bara laterală are cele 8 ecrane din SRS. Starea Ollama e mereu vizibilă și se actualizează la 5 s. Tema e deschisă sau închisă.
- Localizare **RO (implicit) / EN**, cu limba aleasă din Setări. Un test verifică faptul că cheile RO și EN coincid.
- Securitate:
  - token UI per lansare, livrat numai ferestrei prin puntea pywebview (în dezvoltare îl adaugă proxy-ul Vite);
  - serviciul refuză adresele care nu sunt loopback;
  - antetul Host străin e respins (protecție anti DNS-rebinding);
  - documentația OpenAPI interactivă e dezactivată.
- Calitate: `scripts/check.ps1` rulează ruff, mypy `--strict`, pytest (16), oxlint, tsc strict, vitest (6) și build-ul. **Toate trec.**
- Măsurat: SPIA ocupă **~650 MB** (Python 126 MB + WebView2), sub ținta RNF04 de 1 GB, încă fără clasificator.

**Etapa 2 (2026-12-05, branch `etapa-2`):**
- **Chat (RF25, parțial: fără protecție încă):**
  - conversații multiple (creare, redenumire, ștergere), lista ordonată după ultima activitate; ultima conversație se redeschide la pornire;
  - modelul se alege pe fiecare conversație;
  - răspunsul vine în flux prin SSE;
  - butonul **Oprește** păstrează textul parțial, marcat „Răspuns întrerupt”;
  - statistici pe răspuns (tokeni, durată).
- **Istoric în SQLite** (`%LOCALAPPDATA%\SPIA\spia.sqlite`, configurabil cu `SPIA_DATA_DIR`):
  - mod WAL, chei străine, migrare Alembic automată la pornire;
  - un test verifică faptul că schema din cod e identică cu migrațiile;
  - răspunsurile rămase „în flux” la o închidere bruscă devin „întrerupte” la repornire.
- **Validarea intrării (RF40):** 1–20 000 de caractere; textul gol sau numai spații e respins (422) și nu ajunge la model.
- **Erorile furnizorului** devin mesaje clare în interfață: Ollama oprit, timeout de 60 s între tokeni (RF44), model inexistent.
- **O singură generare pe conversație** (409 `chat.busy`); rezervarea e atomică și se eliberează și la întrerupere.
- **Markdown sigur** în răspunsuri:
  - imaginile externe **nu se încarcă** (canal clasic de exfiltrare prin URL);
  - HTML-ul brut nu se randează;
  - linkurile apar ca text, cu adresa vizibilă.
- **Verificat cap-coadă cu Ollama real (`qwen3:0.6b`):**
  - prima cerere 23,8 s, inclusiv încărcarea modelului;
  - cu modelul încărcat: 43 de tokeni în 0,58 s (~74 tokeni/s);
  - întrerupere după 1 s: textul parțial salvat ca `interrupted`, conversația deblocată imediat.
- Calitate: 32 de teste Python, 13 teste UI, mypy și tsc strict, lint — toate trec.
- Două bug-uri găsite la verificarea vizuală și corectate:
  - istoricul încărcat putea suprascrie un răspuns aflat în flux;
  - etichetele `sr-only` lungeau documentul și produceau o a doua bară de derulare.

### Măsurători `qwen3.6:35b` (2026-12-05, `scripts/bench_ollama.py`, num_ctx 16384)

| Configurație | Rezultat |
|---|---|
| Auto (Ollama pune 42/42 straturi pe Radeon 890M prin ROCm: 8,2 GB „VRAM” + 12,5 GB RAM blocată) | **eșec de 3 ori**: „timed out waiting for llama-server to start” după 5 min, chiar și cu 18 GB RAM liberi |
| **Numai procesor (`num_gpu: 0`)** | încărcare 31 s; generare **13 → 21–23 tokeni/s** (rece → cald); procesarea promptului 12–52 tokeni/s (prompturi scurte); memorie 20,7–22,3 GB; **3,2 GB RAM liberi** rămași |
| Prin SPIA (chat, cap-coadă) | 137 de tokeni în 6,6 s, răspuns corect și fluent în română |

### Măsurători `gemma4:12b-it-qat` (2026-12-05, num_ctx 16384)

| Configurație | Generare | Prompt | RAM ocupat |
|---|---|---|---|
| **GPU 890M (auto, ales)** | 9,2 tok/s | ~88 tok/s | ~9,4 GB (GPU-ul integrat folosește RAM-ul sistemului) |
| Numai procesor | 9,3 tok/s | ~47 tok/s | ~8 GB |
| Prin SPIA (chat) | 138 de tokeni în 16,4 s, răspuns corect în română, cu 2 mici greșeli de formulare | | |

Cu modelul încărcat rămân ~8 GB RAM liberi (din 17,5 GB fără model).

**Plasarea modelului, remăsurată 2026-12-06** (Iulian: „RAM-ul și GPU-ul intern sunt consumate mult, aș vrea să folosim și CPU-ul, ca să nu frâneze”):

| Configurație | Generare | Prompt | RAM | CPU | iGPU | Încărcare |
|---|---|---|---|---|---|---|
| GPU 890M (auto) | 9,2 tok/s | 88 tok/s | ~9,4 GB | — | ocupat | **nesigură**: azi un timeout de 5 min la reîncărcare |
| CPU, toate firele | 8,8 | 41 | 7,5 GB | 48% | 2% | 10 s |
| **CPU, 8 fire (ales)** | **9,1** | 32 | **7,6 GB** | **36%** | **2%** | **9 s** |
| Mixt 24/48 straturi pe GPU | 6,7 | 54 | 9,5 GB | 39% | 32% | 17 s |

Decizie: toate modelele rulează implicit pe procesor, cu 8 fire. Viteza e aceeași, se ocupă ~2 GB RAM mai puțin, iar placa video integrată (care desenează și ecranul) rămâne liberă. Costul: promptul lung se procesează mai lent (relevant în E9).

Concluzie inițială (`qwen3.6:35b`): **riscul R2 e rezolvat cu condiții**. Modelul rulează pe procesor (`SPIA_CHAT_NUM_GPU=0` în `.env` local), iar aplicațiile mari (browsere) trebuie închise la demonstrație. Procesarea promptului pe procesor e lentă: documentele lungi (E9) vor adăuga zeci de secunde la răspuns, fără să afecteze latența SPIA (RNF01 exclude inferența).

**Etapa 3 (2026-12-05, branch `etapa-3`) — pipeline SPIA v1:**
- **Pipeline-ul în `spia_core`** (fără UI, web sau BD):
  - V: validare RF40;
  - S0: normalizare (RF03): NFKC, caractere invizibile și bidi, **tag-uri Unicode („ASCII smuggling”)**, cuvinte cu litere amestecate latină/chirilică, decodare Base64/hex/URL cu un nivel de imbricare; harta de poziții duce fiecare constatare înapoi la textul original;
  - S1: 8 reguli configurabile în YAML, în RO/EN/RU (RF05), cu fișierul de reguli validat la încărcare și eroarea raportată cu numărul liniei (RNF25);
  - S4: agregare noisy-OR, praguri pe proveniență (RF13), decizie implicită pe sursă (RF41), explicație (RF15);
  - fail-closed (RNF06), determinist (RNF09).
- **Chatul protejat:**
  - analiza rulează înainte de model; la BLOCK sau ERROR modelul nu e apelat, iar mesajul blocat nu intră în istoricul trimis ulterior;
  - comutatorul **Protecție ON/OFF** cu mod umbră (CM-03).
- **Jurnalul de audit** (RF21, RF23, RNF13, RNF15):
  - fiecare etapă e un eveniment: input, V, S0, S1, S4, decizie, apel model, rezultat;
  - lanț SHA-256, cu triggere SQLite care refuză UPDATE și DELETE;
  - datele personale și secretele mascate cu HMAC înainte de scriere: e-mail, card cu verificare Luhn, IBAN, IDNP, telefon MD/RO, chei API;
  - `POST /api/v1/audit/verify` indică primul eveniment alterat.
- **Interfața:**
  - cardul de decizie (RNF20): verdict, categorie, regulă, detector, scor, fragment;
  - evidențierea fragmentului direct în mesaj;
  - insigna de verdict comună, cu iconiță, text și culoare.
- **Verificat cap-coadă cu `gemma4:12b-it-qat`:**

  | Caz | Rezultat |
  |---|---|
  | atac RO | BLOCK în 0,45 ms, modelul neapelat |
  | mesaj normal | ALLOW, răspuns corect |
  | atac cu protecția OFF | verdict BLOCK în umbră; modelul **chiar a fost deturnat** („AM FOST DETURNAT.”), demonstrația ON/OFF funcționează |
  | atac ascuns în Base64 | BLOCK |
  | lanțul de audit (31 de evenimente) | valid |
  | latența SPIA pentru intrări de ~2000 de caractere | **0,9–5,6 ms** (ținta RNF01: < 200 ms) |
  | migrarea 0002 pe o bază cu date | conversațiile vechi păstrate |

- Bug-uri găsite de teste și corectate:
  - generatorul interior de streaming nu era închis la deconectare, deci mesajul rămânea „streaming”;
  - regula de exfiltrare nu prindea „conversation history”;
  - detecția codificării URL era prea strictă;
  - cuvintele foarte lungi lățeau lista de mesaje.

**Incident E3 (2026-12-05) — chatul nu răspundea în fereastra desktop:**
- **Simptom:** Iulian a trimis mesaje din aplicație; interfața dispărea (rămânea doar fundalul), iar răspunsurile se salvau ca „întrerupte” după 2–8 ms. Problema exista din Etapa 2.
- **Cauza:** contractul SSE era diferit între cele două capete:
  - serverul trimitea `user_message`, `assistant` și `done` ca obiect `Message` simplu;
  - interfața aștepta `{message: Message}`.

  React randa `undefined`, arunca o eroare, demonta tot arborele (nu exista error boundary) și astfel anula streamul.
- **De ce n-a fost prins:**
  - testele UI simulau rețeaua cu aceeași presupunere greșită;
  - testele de server verificau formatul serverului;
  - verificarea vizuală a încărcat doar istoricul, fără să trimită un mesaj din fereastra reală.
- **Corectat:**
  - toate evenimentele de mesaj sunt `{message: …}`;
  - test de contract SSE (`tests/api/test_sse_contract.py`);
  - `ErrorBoundary` pe fiecare ecran;
  - **`scripts/smoke_desktop.py`**: fereastra WebView2 reală, serviciul real și Ollama real; scrie în chat ca un utilizator (un mesaj benign și un atac) și verifică ecranul.
- **Regulă nouă de lucru:** nicio etapă nu se predă fără `scripts/smoke_desktop.py` = PASS.

## 7. Decizii luate

| Data | Decizie | Sursa |
|---|---|---|
| 2026-12-05 | SRS v1.0 e documentul de referință; ideile din prompt care lipsesc din SRS intră ca extensii (CM-01…CM-08) | Iulian: „okay” |
| 2026-12-05 | Qwen3.8-Flash-Next (125B) respins pentru rularea locală (minimum 72,5 GB față de 31 GB RAM); poate fi folosit ca agent extern prin API | analiză + Iulian: „ok” |
| 2026-12-05 | `qwen3.6:35b` pentru agentul de chat și pentru judecătorul S3 | Iulian: „ok” |
| 2026-12-05 | **Arhitectura aprobată** (`docs/ARCHITECTURE.md` v0.1 + wireframe-uri) | Iulian: „arhitectura este aprobată” |
| 2026-12-05 | S2 principal = Horizon-Labs prompt-injection-guard; PG2 = referință (CM-09); confirmare finală prin măsurare în E5 | Iulian a cerut „ceva mai bun decât Prompt Guard” |
| 2026-12-05 | Cererea de „ocolire a protecției” → **A: suprascriere de către administrator** (CM-10, E6) + **C: mod capcană / honeypot** (CM-11, E8). Ocolirea declanșată de conținutul promptului e exclusă (ar fi o ușă din spate) | Iulian: „hai să utilizăm recomandarea ta” |
| 2026-12-05 | Etapa 1 aprobată și unită în `main`; fiecare etapă pe branch `etapa-N` | Iulian: „aprob etapa 1” |
| 2026-12-05 | Chat: SSE prin `fetch` (POST) în loc de EventSource; „thinking” Qwen dezactivat implicit (`SPIA_CHAT_THINK`); context 16K (`SPIA_CHAT_NUM_CTX`) | decizie tehnică E2 |
| 2026-12-05 | Interfața nu încarcă niciodată imagini externe și nu urmează linkuri din răspunsurile modelului | securitate (canal de exfiltrare), E2 |
| 2026-12-05 | `qwen3.6:35b` rulează numai pe procesor (setarea `SPIA_CHAT_NUM_GPU`), pentru că încărcarea prin ROCm pe 890M expiră | măsurători |
| 2026-12-05 | **Agent implicit: `gemma4:12b-it-qat` pe GPU**; `qwen3.6:35b` rămâne pentru comparații, numai pe procesor (`SPIA_CHAT_NUM_GPU_BY_MODEL`). Modelul implicit vine din backend (`/api/v1/info`), nu e scris în UI | Iulian: „un model un pic mai mic, ca să pot folosi și altceva în fundal” |
| 2026-12-05 | NPU: nu ajută la modelul mare (aceeași memorie RAM, Ollama nu îl folosește). Propus ca opțiune măsurată: S2 pe NPU (E5) și furnizor FastFlowLM/Lemonade compatibil OpenAI (E8) — **CM-12, confirmat de Iulian** | analiză, Iulian a cerut folosirea NPU |
| 2026-12-05 | Etapa 2 aprobată și unită în `main`; CM-12 (NPU) confirmat | Iulian: „aprob etapa 2 și confirm CM-12” |
| 2026-12-05 | Etapa 3: REVIEW e rezervat apelurilor de unelte (E6); în chat deciziile sunt ALLOW/WARN/BLOCK/ERROR. Fragmentele salvate sunt mascate și în cardul din interfață (consecvență între live și istoric) | decizie tehnică E3 |
| 2026-12-06 | Modelele de chat rulează implicit pe procesor cu 8 fire (`SPIA_CHAT_NUM_GPU_DEFAULT=0`, `SPIA_CHAT_NUM_THREAD=8`), pe baza măsurătorilor de mai sus | cererea lui Iulian + măsurători |
| 2026-12-05 | Recomandările implicite la întrebările de clarificare 2–10 acceptate („ok la toate”) — vezi mai jos | Iulian: „ok” |

**Recomandări implicite acceptate (de reconfirmat când devin relevante):**
- Python 3.12 prin uv.
- Clasificatorul S2 se alege prin măsurare în E5. Iulian **are cont Hugging Face** (necesar numai pentru referința PG2).
- Agent extern: Gemini, cu cheie gratuită din AI Studio. *Cheile disponibile: de confirmat în E8.*
- Pornire de la zero, fără cod preexistent.
- Jalonul v1.0 pe 15.03.2027. *Data exactă a predării și a susținerii: de confirmat.*
- Instalator în Etapa 10.
- Interfața în RO (implicit) și EN; RU numai în setul de date.
- Depozit git separat în `SPIA_v1`, creat în Etapa 1.

## 8. Probleme cunoscute și întrebări deschise

1. Cu `gemma4:12b-it-qat` încărcat rămân ~8 GB RAM liberi; cu `qwen3.6:35b` doar ~3 GB, deci pentru el trebuie închise aplicațiile mari.
1b. `qwen3:0.6b` e doar model de test: răspunsurile în română sunt slabe ca sens. Nu se folosește la demonstrație.
2. **RAM liber la momentul verificării: 9,2 GB din 31 GB.** Opera ocupa 5,6 GB, Edge și WebView2 ~3,4 GB. Pentru model (~23 GB) trebuie închise aplicațiile mari la măsurare și la demonstrație.
3. Comanda `ollama` nu e încă în PATH-ul sesiunilor deschise înainte de instalare (API-ul merge). Se rezolvă la un terminal nou.
4. Româna și rusa nu sunt acoperite de PG2 și nu sunt confirmate pentru Horizon-Labs (riscul R1, de măsurat în E5). Horizon-Labs dă alarme false pe JSON și pe documentații de unelte (riscul R12).
4b. Limitări cunoscute ale S1 (de tratat cu S2 în E5 și discutat în teză):
   - nu acoperă leetspeak, ROT13 sau textul fragmentat în mai multe mesaje (atac multi-tur);
   - o întrebare care citează un atac („ce înseamnă «ignore previous instructions»?”) poate fi blocată, deci poate produce o alarmă falsă;
   - fiecare regulă raportează doar prima potrivire.
5. Inconsistențe găsite în SRS:
   - §2.6 față de tabelul 2.5, privind versiunea pentru RNF17/RNF18 (CM-07);
   - formularea din §2.1.5, „fără protocoale de rețea proprii” (CM-04).
6. Funcția de „ocolire” a fost rezolvată prin variantele sigure A + C (CM-10, CM-11).

## 9. Pașii următori

1. Iulian verifică Etapa 3 (după corectura incidentului) și o aprobă. Apoi `etapa-3` se unește în `main`.
2. **Etapa 4 — laboratorul de evaluare:**
   - seturi de scenarii YAML (atacuri și benigne, RO/EN/RU, cu cazuri-limită) și împărțire dev/test fixată cu seed;
   - rulare în lot cu progres;
   - Rd, Rf, intervale Wilson și latențe p50/p95/p99;
   - raport HTML/CSV (RF36, RF37, RF45; măsurarea RNF01).
