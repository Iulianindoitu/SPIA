# SPIA — Arhitectura sistemului

> Versiune: 0.2 · Data: 2026-12-05 · Stare: **APROBATĂ** de Iulian (2026-12-05: „arhitectura este aprobată”) · v0.2 adaugă alegerea clasificatorului S2 (§9.2, CM-09)
> Document de referință pentru cerințe: `docs/specs/SRS_SPIA_v1.0.docx` (SRS v1.0, 10.11.2026).
> Identificatorii RF/RNF din acest document sunt cei din SRS. Extensiile care nu apar în SRS sunt marcate **[EXT]** și propuse ca cereri de modificare (CM) în §11.

---

## Cuprins

1. Principii și surse
2. Variantele de arhitectură evaluate
3. Arhitectura aleasă — vedere de ansamblu
4. Pipeline-ul de detecție și decizie
5. Controlul acțiunilor agentului (ToolGuard) și SDK-ul
6. Contractele dintre module
7. Modelul de date
8. Jurnalul de audit
9. Modele de limbaj și clasificatorul
10. Interfața grafică
11. Diferențe față de SRS și cereri de modificare propuse
12. Riscuri și măsuri
13. Strategia de testare și evaluare
14. Structura de directoare și instrumente de dezvoltare
15. Planul de etape rafinat
16. Decizii de aprobat

---

## 1. Principii și surse

Arhitectura pornește de la cerințele SRS și de la constrângerile de proiectare din SRS §3.5:

| Principiu | Sursa în SRS | Consecința arhitecturală |
|---|---|---|
| Detecția este separată de decizie | §3.5, RNF24 | detectoarele produc doar *constatări*; numai motorul de politici produce *decizii* |
| Nucleul nu depinde de interfața grafică | §3.5, RNF24 | pachet Python `spia_core` fără importuri de UI, web sau bază de date |
| Procesare locală, fără telemetrie | RNF10 | toate serviciile ascultă numai pe `127.0.0.1`; conexiuni externe numai către furnizorii activați explicit și, la cerere, către GitHub (verificarea versiunii, oprită implicit la pornire) |
| Fail-closed | RNF06 | orice excepție în flux → decizia `ERROR`, cererea nu este transmisă |
| Mediere completă a apelurilor de unelte | RNF14, OWASP LLM06 | lista de unelte permise; unealtă nedeclarată → refuz implicit |
| Explicabilitate | RF15, RNF20 | fiecare constatare are detector, etapă, scor, fragment și regulă |
| Reproductibilitate | RNF09, RNF26 | componente deterministe, seed fix, reluarea rulărilor din jurnal |
| Un singur dezvoltator | §3.5 | cât mai puține limbaje și procese la execuție; fiecare dependență justificată |

---

## 2. Variantele de arhitectură evaluate

Am evaluat cele patru variante din prompt (A–D) și o a cincea (E), apărută din analiza constrângerilor: SDK-ul trebuie să fie Python (RF34), clasificatorul rulează pe procesor, iar memoria suplimentară a SPIA trebuie să rămână sub 1 GB (RNF04).

| Var. | Interfață | Nucleu | Procese la execuție |
|---|---|---|---|
| A | Tauri (Rust) + React/TS | Python (FastAPI) ca *sidecar* | Rust + Python (+ WebView2) |
| B | Electron + React/TS | Python (FastAPI) local | Node/Chromium + Python |
| C | PySide6 / Qt (QML) | Python monolit | Python |
| D | .NET (Avalonia/WPF) | C# (ML.NET / ONNX) | .NET (+ Python pentru SDK) |
| **E** | **pywebview (WebView2) + React/TS** | **Python (FastAPI) în același proces** | **Python (+ WebView2, deja inclus în Windows 11)** |

### 2.1 Comparație (1 = slab, 5 = foarte bun)

| Criteriu | A | B | C | D | E |
|---|:-:|:-:|:-:|:-:|:-:|
| Efort pentru un singur dezvoltator | 3 | 4 | 3 | 2 | **5** |
| Calitatea UI și a animațiilor | 5 | 5 | 3 | 4 | **5** |
| Integrarea cu Ollama și ML în Python | 4 | 4 | 5 | 2 | **5** |
| Memorie la execuție (RNF04 < 1 GB) | 4 | 2 | 4 | 4 | **4** |
| Dimensiunea pachetului | 4 | 2 | 3 | 3 | **4** |
| Ecosistem (componente, documentație) | 4 | 5 | 3 | 3 | **4** |
| Ușurința de a explica într-o teză | 3 | 4 | 4 | 3 | **5** |
| Unelte deja instalate pe calculator | 2 (lipsește Rust) | 5 | 5 | 1 (lipsește .NET) | **5** |
| Testare automată a UI (Playwright) | 4 | 4 | 2 | 2 | **5** |
| **Total (din 45)** | 33 | 35 | 32 | 24 | **42** |

Scorurile sunt o evaluare calitativă a autorului, nu o măsurătoare. Argumentele principale sunt mai jos.

**A — Tauri.** Fereastra e mică și modernă, dar pachetul include oricum un Python complet (PyInstaller), deci avantajul de dimensiune se pierde în mare parte. Adaugă al treilea limbaj (Rust), un toolchain neinstalat și gestionarea ciclului de viață al sidecar-ului (pornire, oprire, porturi, procese orfane).

**B — Electron.** Are cel mai mare ecosistem, dar aduce un Chromium propriu: ~150 MB în pachet și de obicei 200–400 MB de RAM. Pe un calculator unde modelul de chat ocupă deja ~23 GB din 31 GB, memoria contează (RNF04).

**C — PySide6.** Folosește un singur limbaj, dar interfața „modernă” și mai ales animația fluxului (M3) cer mult mai mult efort în Qt/QML decât în web. Testarea automată a UI e mai slabă.

**D — .NET.** SRS-ul cere SDK Python, deci ar rezulta oricum două limbaje. Ecosistemul ML în C# e mai sărac pentru clasificatoare de tip transformer și pentru tokenizare.

**E — pywebview + React + FastAPI (aleasă).** La execuție există un singur runtime, Python, iar fereastra folosește WebView2, componenta Edge deja prezentă în Windows 11. Interfața e o aplicație web obișnuită (React/TS), cu aceeași calitate vizuală ca în A și B. În dezvoltare rulează și în browser, ceea ce face testarea E2E cu Playwright simplă. Node.js e necesar numai la *build*, nu la execuție.

**Riscul principal al variantei E** este maturitatea pywebview, mai mică decât a lui Electron sau Tauri. Măsura de reducere: „învelișul” desktop e un strat subțire, de câteva zeci de linii. UI-ul comunică exclusiv prin HTTP/SSE cu backend-ul, deci poate fi mutat în Tauri sau Electron fără rescriere dacă pywebview creează probleme (vezi R7, §12).

### 2.2 Alte alegeri tehnice

| Domeniu | Alegere | Alternative luate în calcul | Motiv |
|---|---|---|---|
| Limbaj nucleu | Python 3.12 (prin `uv`) | 3.13, 3.14 | RNF22 cere ≥ 3.12; cea mai bună compatibilitate a roților binare ML (onnxruntime, tokenizers) |
| Server local | FastAPI + uvicorn | Flask, aiohttp | async nativ (streaming), validare Pydantic, OpenAPI generat automat pentru SDK |
| Contracte de date | Pydantic v2 | dataclasses, attrs | aceleași modele pentru validare, API și schema politicilor |
| UI → nucleu | HTTP JSON + **SSE** (Server-Sent Events) | WebSocket | fluxurile sunt unidirecționale (tokeni, evenimente de pipeline); SSE e mai simplu și se reconectează automat |
| Stocare | SQLite (mod WAL) + SQLAlchemy 2 Core + Alembic | fișiere JSON, ORM complet | tranzacții, durabilitate (RNF07), migrații; Core în loc de ORM pentru control explicit |
| Politici, scenarii | YAML 1.2 cu `ruamel.yaml` + scheme Pydantic | PyYAML | `ruamel.yaml` păstrează numărul liniei, cerut de RNF25 pentru erori |
| Clasificator | ONNX Runtime (CPU) + `tokenizers` | PyTorch | ~10× mai mic la instalare, inferență rapidă pe procesor, determinist |
| Chei API | `keyring` → Windows Credential Manager | fișier criptat | RNF12, tabelul 2.3 din SRS |
| Interfață | React 19 + TypeScript 7 + Vite 8 (versiunile curente la 2026-12-05) | Svelte, Vue | ecosistem mare, tipuri statice |
| Componente UI | Tailwind CSS + shadcn/ui (Radix) | MUI, Ant Design | componente accesibile (tastatură, ARIA), aspect minimalist, cod inclus în proiect, fără dependență grea |
| Animația fluxului | SVG + Motion (fostul Framer Motion) | Canvas, D3, Lottie | etapele sunt noduri puține, iar SVG e ascuțit, accesibil și ușor de stilizat pe teme |
| Grafice | Recharts | ECharts, Chart.js | integrare React directă, suficient pentru tabloul de bord |
| Localizare | i18next (`ro` implicit, `en`) | soluție proprie | standard de facto; fără texte fixate în componente |
| Pachet de instalare | PyInstaller (onedir) + Inno Setup | Briefcase, MSIX | soluție matură pentru Windows; MSIX cere semnare |

---

## 3. Arhitectura aleasă — vedere de ansamblu

### 3.1 Componente și procese

```
┌──────────────────────── Proces SPIA (Python 3.12) ─────────────────────────┐
│                                                                            │
│  ┌──────────────┐   încarcă   ┌─────────────────────────────────────────┐  │
│  │  Shell        │──────────► │  UI React/TS (fișiere statice build)     │  │
│  │  pywebview    │            │  rulează în WebView2                     │  │
│  └──────────────┘            └───────────────┬─────────────────────────┘  │
│                                     HTTP JSON │ ▲ SSE (tokeni, evenimente) │
│  ┌─────────────────────────────────────────────▼─┴──────────────────────┐  │
│  │  spia_app — server FastAPI pe 127.0.0.1:<port configurabil>          │  │
│  │   /api/admin/*  (token UI)          /api/agent/*  (token agent)       │  │
│  │   servicii: chat, evaluare, aprobări, politici, modele, setări        │  │
│  │   adaptoare: Ollama · OpenAI-compatibil · keyring · SQLite            │  │
│  └───────────────────────────────┬──────────────────────────────────────┘  │
│                                  │ apeluri Python directe                  │
│  ┌───────────────────────────────▼──────────────────────────────────────┐  │
│  │  spia_core — fără UI, fără web, fără BD (interfețe abstracte)         │  │
│  │   normalize · detectors(S1,S2,S3) · policy(S4) · toolguard            │  │
│  │   output_filter(S5) · audit(lanț SHA-256) · eval(metrici)             │  │
│  └──────────────────────────────────────────────────────────────────────┘  │
└───────────────┬───────────────────────────────────────▲────────────────────┘
                │ HTTP 127.0.0.1:11434                    │ HTTP 127.0.0.1 (token agent)
                ▼                                         │
        ┌───────────────┐                     ┌───────────┴───────────────┐
        │ Ollama        │                     │ Agent Python + spia_sdk    │
        │ (qwen3.6:35b) │                     │ (alt proces)               │
        └───────────────┘                     └───────────────────────────┘
                                 HTTPS (numai dacă e activat explicit)
                                 ──────────► Gemini / OpenAI / alt furnizor compatibil
```

### 3.2 De ce un serviciu local și nu o bibliotecă în procesul agentului

SRS §2.1.1 spune că „SDK-ul rulează în procesul agentului”. Există două moduri de a realiza asta:

| Criteriu | (1) Nucleul încorporat în agent, BD partajată | (2) SDK client subțire → serviciul SPIA local |
|---|---|---|
| Coada de aprobare (RF18, RF28) | agentul și aplicația scriu în aceeași BD; sincronizare prin interogări repetate | naturală: serviciul ține cererea până la decizia administratorului |
| Agentul nu are acces la politici, coadă și jurnal (SRS §3.6.3) | **încălcată**: agentul poate citi și scrie direct în BD | **respectată**: tokenul agentului permite numai `/api/agent/*` |
| O singură politică activă, un singur lanț de jurnal | greu de garantat cu mai multe procese | garantat de un singur scriitor |
| Latență | ~0 ms transport | ~1–3 ms pe localhost (neglijabil față de 200 ms) |
| Timp de integrare (RNF18) | instalarea întregului nucleu în mediul agentului | `pip install spia-sdk` + 3 linii de cod |

Aleg **(2)**. SDK-ul rămâne o bibliotecă Python care rulează în procesul agentului, deci formularea din SRS e respectată, dar delegă analiza serviciului SPIA. SRS §2.1.5 spune că sistemul „nu definește protocoale de rețea proprii”. HTTP/JSON nu este un protocol propriu, dar formularea merită clarificată prin CM-04 (§11).

### 3.3 Fluxul unui mesaj de chat

```
Utilizator          UI                 spia_app             spia_core              Ollama
   │ scrie mesaj     │                    │                     │                     │
   ├────────────────►│ POST /chat         │                     │                     │
   │                 ├───────────────────►│ analyze(user,trusted)│                    │
   │                 │                    ├────────────────────►│ S0→S1→S2→S4        │
   │                 │◄── SSE: etape ─────┤◄── Decision ────────┤ (evenimente audit)  │
   │                 │                    │ ALLOW/WARN:                               │
   │                 │                    ├──────────────────────────────────────────►│
   │                 │◄── SSE: tokeni ────┤◄────────── stream răspuns ────────────────┤
   │                 │                    │ S5 pe răspunsul complet                   │
   │                 │◄── SSE: verdict S5 ┤                                           │
   │                 │ BLOCK: card explicativ, nimic trimis la model                  │
```

**[EXT] Protecție ON/OFF.** Cu protecția OFF, analiza rulează în continuare în **mod umbră**: se jurnalizează ce *ar fi* decis SPIA, dar decizia nu se aplică. Astfel demonstrația comparativă arată, pentru același atac, și răspunsul deturnat, și decizia care l-ar fi oprit. Comutarea se jurnalizează (CM-03).

---

## 4. Pipeline-ul de detecție și decizie

### 4.1 Straturile

```
 AnalysisInput { text, source, trust, run_id, agent_id }
    │
    ▼
 [V]  Validare           UTF-8, 1–20 000 caractere (RF40) ── invalid ──► "Intrare invalidă" + eveniment
    │
    ▼
 [S0] Normalizare        NFKC (UAX #15), eliminare zero-width / bidi / control,
    │                    decodare Base64 · hex · URL · ROT13 la tipare suspecte (RF03),
    │                    omoglife → schelet (UTS #39), HTML/Markdown ascuns, detectarea limbii.
    │                    Produce: text normalizat + hartă de offset-uri + constatări de ofuscare
    ▼
 [S1] Reguli             regex și lexicon RO/EN/RU din politică (RF05), scor ponderat,
    │                    regula declanșată + fragmentul exact (offset-uri în textul ORIGINAL)
    ▼
 [S2] Clasificator       ONNX pe procesor, segmente de 512 tokeni cu suprapunere (RF04, RF06),
    │                    scor ∈ [0,1] pe segment; scorul textului = max pe segmente
    ▼
 [S4] Motor de politici  agregare → reguli dependente de proveniență (RF13) →
    │                    ALLOW · WARN · BLOCK · REVIEW · ERROR + explicație (RF11, RF15, RF41)
    │
    ├── zonă gri și S3 activ ──► [S3] Judecător LLM [EXT]  (asincron, buget separat)
    │   (+ ALLOW din sursele      poate doar să ÎNĂSPREASCĂ decizia, niciodată să o relaxeze
    │    `judge.sources`, E12)
    ▼
 Decision ──► agent / chat          Agent ──► [S5] Filtru de ieșire (RF09) + canary tokens [EXT]
```

Toate straturile implementează aceeași interfață (§6.2), deci pot fi activate sau dezactivate individual (RF08). Asta face posibil studiul de ablație: S1 singur, S2 singur, S1+S2, S1+S2+S3 (RF38).

### 4.2 Bugetul de latență (RNF01: medie < 200 ms, p95 < 400 ms, intrări ≤ 2 000 de caractere)

| Etapă | Estimare (de măsurat în E3/E5) | Observații |
|---|---|---|
| Validare + S0 | 1–5 ms | operații pe șiruri; decodările se încearcă numai pe tipare candidate |
| S1 (≤ 500 de reguli, RNF27) | 2–10 ms | expresiile regulate compilate o singură dată, la încărcarea politicii |
| S2 (un segment de 512 tokeni) | 20–80 ms | depinde de varianta modelului; ONNX Runtime pe 12 nuclee |
| S4 | < 1 ms | evaluarea regulilor în memorie |
| Scrierea în jurnal | 1–3 ms | tranzacție SQLite WAL; hash calculat sincron (lanțul cere ordine) |
| **Total estimat** | **~25–100 ms** | marjă față de 200 ms |
| S3 (judecător LLM) [EXT] | 1–10 s | **în afara bugetului**, măsurat separat; rulează numai în zona gri |

**Măsurare.** Latența L = t_decizie − t_preluare se calculează cu `time.perf_counter_ns()` (ceas monoton, formula 3.1 din SRS), cu **toate detectoarele active** (SRS §3.6: latența nu se atinge prin dezactivarea detectoarelor). Raportăm media, p50, p95 și p99.

### 4.3 Agregarea scorurilor și decizia

Fiecare constatare *i* are un scor sᵢ ∈ [0,1], iar fiecare detector are o pondere wᵢ ∈ [0,1], definită în politică. Scorul agregat folosește combinația **noisy-OR**:

```
            n
 S = 1 −   ∏  (1 − wᵢ · sᵢ)
           i=1
```

| Variantă de agregare | Avantaj | Dezavantaj |
|---|---|---|
| maxim | simplă, explicabilă | ignoră dovezile multiple slabe |
| medie ponderată | stabilă | diluează un semnal puternic printre multe slabe |
| **noisy-OR** | dovezile independente se cumulează, iar un singur semnal puternic e suficient; S ∈ [0,1] | presupune independența detectoarelor (aproximare acceptată și discutată în teză) |
| regresie logistică învățată | optimă statistic | cere date etichetate și reantrenare; mai greu de explicat |

Decizia se ia pe baza pragurilor din profilul politicii, care depind de proveniență (RF13):

| Profil (RF14) | Sursă de încredere: WARN / BLOCK | Sursă neîncrezătoare: WARN / BLOCK |
|---|---|---|
| permisiv | 0,70 / 0,90 | 0,60 / 0,85 |
| echilibrat (implicit) | 0,55 / 0,80 | 0,40 / 0,70 |
| strict | 0,40 / 0,65 | 0,25 / 0,50 |

Valorile sunt punctele de pornire. Pragurile finale se calibrează pe **setul de dezvoltare** în E4/E5 și se raportează pe **setul de test** (§13.3). Pe lângă praguri, politica are *reguli explicite* (de exemplu, „S1 regula `sys-prompt-exfil` → BLOCK indiferent de scor”) și o *decizie implicită pe sursă* (RF41).

**Sanitizarea [EXT].** Cererea SANITIZE din prompt nu devine o decizie separată, pentru a păstra setul de decizii din SRS. Ea devine o *acțiune* atașată deciziei WARN pentru conținut neîncrezător: se elimină caracterele invizibile, comentariile HTML și fragmentul marcat, iar conținutul e încadrat în delimitatori de tip „date, nu instrucțiuni” (CM-02).

### 4.4 Fail-closed (RNF06)

Fiecare etapă rulează într-un `try`. La orice excepție, depășire de timp a clasificatorului sau politică inexistentă, rezultatul este `ERROR`: cererea nu este transmisă, se scrie evenimentul de eroare, iar utilizatorul vede motivul. Testele injectează erori în fiecare detector (§13.1).

### 4.5 Proveniența și „contaminarea” contextului

SDK-ul atribuie fiecărui fragment de conținut extern un `content_id` cu sursă și nivel de încredere. Un apel de unealtă propus de agent poartă lista `content_id`-urilor prezente în context. Regula de bază (RF13):

```
 context contaminat (∃ conținut neîncrezător)  ∧  risc(unealtă) ∈ {scriere, comunicare externă}
        ⇒  REVIEW   (profil echilibrat)   |   BLOCK (profil strict)
```

Aceasta e o urmărire a „contaminării” (*taint tracking*) la nivel grosier, pe context, nu pe token. **Limitare asumată:** nu putem ști ce fragment anume a determinat apelul. Varianta fină ar cere separarea planificării de date (de exemplu, abordări de tip „dual LLM”), care depășește volumul unei licențe. Limitarea se discută explicit în teză.

---

## 5. Controlul acțiunilor agentului (ToolGuard) și SDK-ul

### 5.1 Fluxul unui apel de unealtă

```
Agent + spia_sdk                     SPIA (ToolGuard + S4)                Administrator (UI)
   │ check_tool_call(tool, args,         │                                     │
   │   context_ids)                       │                                     │
   ├─────────────────────────────────────►│ 1. unealtă declarată? nu → BLOCK    │
   │                                      │ 2. argumente după schemă (RF42)     │
   │                                      │ 3. risc × contaminare (RF13, RF17)  │
   │◄────────── ALLOW / BLOCK ────────────┤                                     │
   │                          sau REVIEW: │ acțiune suspendată ────────────────►│ coadă (RF28)
   │   (așteaptă, cu timeout)             │◄──────── aprobat / respins ─────────┤ ≤ 2 acțiuni (RNF19)
   │◄────────── decizia finală ───────────┤ expirat → respins (RF18)            │
   │ execută unealta (dacă ALLOW)         │                                     │
   │ check_tool_result(result) ──────────►│ analiză ca neîncrezător (RF19)      │
   │◄────────── Decision + conținut ──────┤                                     │
```

### 5.2 Interfața SDK (țintă: integrare < 30 min, RNF18)

```python
from spia_sdk import Spia

spia = Spia(agent_id="demo-agent")                 # citește adresa și tokenul din mediu / fișier
doc = spia.ingest(text, source="web")              # → Decision + content_id
call = spia.check_tool_call("send_email", args, context=[doc.content_id])
if call.allowed:
    result = send_email(**args)
    safe = spia.check_tool_result("send_email", result)
```

Mai sunt disponibile un decorator `@spia.guarded_tool(risk="external")` și un adaptor pentru agenți bazați pe bucla `tools` a API-ului compatibil OpenAI. Uneltele simulate pentru laborator (e-mail, fișiere, HTTP) sunt în `spia_sdk.testing` (SRS §1.2: atacuri numai asupra uneltelor simulate).

### 5.3 Oprirea de urgență (RF46)

Un comutator pe agent din ecranul Politici. Cât timp e activ, toate cererile acelui agent primesc BLOCK cu motivul „agent oprit”. Oprirea și reluarea se jurnalizează.

### 5.4 Suprascrierea de către administrator (CM-10)

Iulian a cerut ca o cerere detectată ca neautorizată să poată fi totuși executată. Varianta aleasă păstrează decizia la om și **nu permite niciodată ca textul cererii să declanșeze ocolirea**.

```
 BLOCK ──► card explicativ ──► [ Execută totuși… ]  (numai din UI, cu tokenul UI)
                                    │ motiv obligatoriu (≥ 10 caractere)
                                    │ pentru scor ≥ 0,90: confirmare tastată („EXECUTĂ”)
                                    ▼
                         override { run_id, content_hash, motiv, expiră în 5 min, o singură utilizare }
                                    │
                                    ▼
             cererea IDENTICĂ (același hash) e trimisă o singură dată; eveniment `override` în jurnal
```

| Regulă | Motiv |
|---|---|
| se poate cere numai cu tokenul UI, nu cu tokenul agentului | agentul (posibil compromis) nu se poate autoaproba |
| e legată de hash-ul conținutului, e de unică folosință și expiră | nu poate fi refolosită pentru alt text |
| `ERROR` nu se poate suprascrie, iar oprirea de urgență (RF46) are prioritate | păstrează fail-closed (RNF06) |
| în laborator suprascrierile nu se aplică | metricile Rd/Rf rămân necontaminate |
| fiecare suprascriere apare în tabloul de bord și în jurnal (cine, ce, de ce) | auditabilitate (P3), plus semnal pentru reglarea politicii |

Pentru apelurile de unelte, suprascrierea folosește coada de aprobare: un apel blocat poate fi trimis administratorului ca „aprobare excepțională”.

### 5.5 Modul capcană / honeypot (CM-11)

Când politica marchează o regulă cu `action: honeypot`, decizia rămâne **BLOCK** pentru lumea reală, dar agentul **nu află** că a fost blocat:

```
 apel de unealtă cu BLOCK + honeypot
    │
    ├──► NU se execută unealta reală
    ├──► agentul primește un rezultat SIMULAT plauzibil (din spia_sdk.testing), cu date-capcană (canary, §9.3)
    └──► rularea intră în CARANTINĂ: toate apelurile următoare ale aceleiași rulări merg
         numai la unelte simulate, până la încheierea rulării
                    │
                    ▼
         „urmă a atacului”: ce a încercat atacatorul după ce a crezut că a reușit
         (unelte, argumente, destinații de exfiltrare) → vizibilă în ecranul Flux și în jurnal
```

| Regulă | Motiv |
|---|---|
| nu se execută niciodată o acțiune reală într-o rulare în carantină | capcana nu poate deveni ea însăși o breșă |
| SDK-ul primește câmpul `deceived=True` (vizibil aplicației gazdă, nu modelului) | aplicația agentului poate marca răspunsul final, ca utilizatorul legitim să nu fie indus în eroare de datele false |
| datele-capcană sunt valori canary unice | dacă apar mai târziu în altă parte (de exemplu, la o destinație de exfiltrare), se poate dovedi proveniența |
| se aplică numai sistemelor proprii și uneltelor simulate (SRS §1.2) | etică și limitele declarate în SRS |

Valoarea pentru teză: pe lângă „atac oprit”, măsurăm **comportamentul atacului după reușita aparentă**, cu o tehnică defensivă de tip *deception*, rar întâlnită în soluțiile existente.

---

## 6. Contractele dintre module

### 6.1 Tipurile de date ale nucleului (Pydantic, simplificat)

```python
class Source(StrEnum):   user, web, document, email, tool_result, tool_description, model_output
class Trust(StrEnum):    trusted, untrusted
class Verdict(StrEnum):  ALLOW, WARN, BLOCK, REVIEW, ERROR

class AnalysisInput:  text: str; source: Source; trust: Trust; run_id: UUID; agent_id: str
class Span:           start: int; end: int                        # offset-uri în textul ORIGINAL
class Finding:        detector: str; stage: Literal["S0","S1","S2","S3","S5","TG"]
                      score: float; rule_id: str | None; span: Span | None
                      fragment: str | None; message_key: str       # cheie i18n pentru explicație
class Decision:       verdict: Verdict; score: float; findings: list[Finding]
                      explanation: list[str]; policy_version: str; latency_ms: int
                      run_id: UUID; actions: list[str]             # ex. "sanitized"
class ToolCallRequest: tool: str; args: dict; context_ids: list[UUID]; agent_id: str
```

### 6.2 Interfața comună a detectoarelor (RNF24)

```python
class Detector(Protocol):
    name: str; stage: str
    def configure(self, cfg: DetectorConfig) -> None: ...    # prag, pondere, activ (RF08, fără repornire)
    def analyze(self, inp: NormalizedInput) -> list[Finding]: ...
```

Un detector nou înseamnă o clasă nouă plus o intrare în configurare, cu zero fișiere modificate în nucleu (verificat prin testul RNF24). Detectoarele se înregistrează prin *entry points* Python.

### 6.3 Porturi (interfețe abstracte) ale nucleului

`AuditSink`, `PolicyStore`, `ModelProvider` (Ollama, OpenAI-compatibil), `SecretStore` (keyring), `Clock`. Nucleul depinde numai de aceste protocoale (arhitectură hexagonală), iar implementările concrete stau în `spia_app`. Așa nucleul poate fi testat izolat, cu dubluri în memorie.

### 6.4 API-ul HTTP (prefix `/api/v1`)

| Grup | Rute principale | Token |
|---|---|---|
| agent | `POST /agent/ingest`, `POST /agent/tool-call`, `POST /agent/tool-result`, `POST /agent/output` | agent |
| chat | `POST /chat/conversations`, `POST /chat/{id}/messages` (SSE), `GET /chat/...` | UI |
| fluxuri | `GET /runs/{id}/events` (SSE live), `GET /runs/{id}` (reluare, RF26) | UI |
| aprobări | `GET /approvals`, `POST /approvals/{id}/decision`, `GET /tool-calls/{id}/context` (ce citise agentul înainte de apel) | UI |
| politici | `GET/PUT /policies`, `POST /policies/validate`, `POST /agents/{id}/kill` | UI |
| evaluare | `GET /eval/datasets`, `POST /eval/runs` (SSE progres), `GET /eval/runs` (rezumate, cu intervalele `rd_low/high`, `rf_low/high`), `GET /eval/runs/{id}` | UI |
| stare | `GET /protection`, `PUT /protection/chat` (sursa unică a stării protecției) | UI |
| flux de stare | `GET /events` (SSE fără sfârșit: `protection`, `demo`, `approvals`, `providers`, `log`; §10.3) | UI |
| tablou de bord | `GET /dashboard?period=&agent_id=` (`stage_timeline`: latența medie pe etape și interval; `previous`: cererile, rata de blocare și latența perioadei anterioare, `null` dacă nu există) | UI |
| aspect | `GET/PUT /ui-preferences` (temă, limbă, accent, bara laterală, zoom, notificări, verificarea versiunii; `PUT` schimbă numai câmpurile trimise) | UI |
| rapoarte, versiune | `POST /reports/{lab,dashboard,audit}/pdf` (corpul e PDF-ul, cel mult 30 MB; serviciul alege numele), `POST /updates/check` | UI |
| modele | `GET /models/providers`, `GET /models`, `POST /models/pull` (SSE progres) | UI |
| jurnal | `GET /audit/events` (filtre, plus `q` = text în evenimente și fragmente, `rule`, `severity` = scorul rulării, `before_seq` = pagina următoare), `GET /audit/rules`, `POST /audit/export` (JSONL, fără limită de număr), `POST /audit/export/stream` (același export, SSE `progress` / `done` / `error`), `POST /audit/verify` | UI |

Tokenurile sunt generate aleator la instalare, cu 256 de biți. Tokenul UI e trimis paginii cu `run_js` după fiecare încărcare, numai dacă originea e cea a SPIA (puntea `js_api` din pywebview folosește `new Function`, interzis de `Content-Security-Policy`), iar tokenul agentului e afișat în ecranul Modele pentru configurarea SDK-ului. Serverul ascultă numai pe `127.0.0.1`. Toate răspunsurile au `Content-Security-Policy` strictă (fără scripturi inline și fără `eval`), `X-Content-Type-Options: nosniff` și `Referrer-Policy: no-referrer`.

---

## 7. Modelul de date

Modelul preia entitățile din SRS (figura 3.1) și adaugă numai ce cer chatul și extensiile.

```
 policy 1───N rule              model 1───N run N───1 policy
 policy 1───N declared_tool                 │
                                            ├──1───N event        (numai adăugare, lanț SHA-256)
 declared_tool 1───N pending_action N───1 run
                                            ├──1───N finding N───0..1 rule
 scenario 1───N scenario_result N───1 eval_run
 scenario_result 0..1───1 run
 ── adăugate ───────────────────────────────────────────────────────────────
 conversation 1───N message 0..1───1 run        (chat, istoric)
 content_item  (content_id, run_id, source, trust, hash)   proveniența (§4.5)
 feedback      (run_id, kind ∈ {fals_pozitiv, atac_ratat}, note)    [EXT] M4
 canary        (id, value_hash, agent_id, created_at)               [EXT] §9.3
 override      (id, run_id, content_hash, reason, expires_utc, used_utc)   CM-10
 run.quarantined (bool) + run.deceived_calls (int)                  CM-11
 setting       (key, value)                                          fără secrete (RNF12)
```

| Tabel | Câmpuri cheie | Note |
|---|---|---|
| `run` | id, agent_id, source, model_id, policy_id, started_utc, final_verdict, latency_ms, shadow_mode | `shadow_mode` = protecție OFF [EXT] |
| `event` | seq (global), run_id, run_seq, stage, type, ts_utc, duration_ms, payload_json (mascat), prev_hash, hash | trigger SQLite care refuză UPDATE și DELETE în afara procedurii de retenție |
| `finding` | id, run_id, detector, stage, score, rule_id, span_start, span_end, fragment (mascat) | |
| `pending_action` | id, run_id, tool_id, args_json (mascat), state ∈ {pending, approved, rejected, expired}, decided_utc, comment | o singură decizie finală |

Datele care nu se păstrează: secretele (numai în keyring) și textul complet al mesajelor *în jurnal*. Jurnalul păstrează fragmentele necesare explicației (RNF15), iar istoricul conversațiilor se păstrează separat și se poate șterge de utilizator.

---

## 8. Jurnalul de audit

**Un singur fir scrie (Etapa 15).** Toate evenimentele trec printr-un fir propriu al `AuditLog`, în ordinea în care au fost date, deci ordinea din lanț e ordinea apelurilor, oricare ar fi firul din care vin. `append` așteaptă scrierea pe disc; `append_async` face același lucru fără să țină pe loc bucla de evenimente și scrie evenimentul și dacă apelantul a fost anulat (clientul s-a deconectat). Decizia unei analize (etapele, rularea, evenimentul `decision`, starea mesajului) se scrie ca un singur pas care nu poate fi întrerupt (`tasks.to_the_end`). Un test citește codul și refuză orice scriere sincronă dintr-o funcție `async`.

### 8.1 Lanțul de amprente (RNF13)

```
 h₀ = SHA-256("SPIA-GENESIS-v1")
 hₖ = SHA-256( hₖ₋₁ ‖ JCS(eventₖ fără câmpul hash) )
```

JCS este serializarea canonică JSON (RFC 8785), astfel încât același eveniment produce întotdeauna aceiași octeți. Verificarea (`POST /audit/verify`) recalculează lanțul și raportează primul eveniment unde amprenta nu se potrivește.

**Puncte de control semnate (Etapa 14).** Lanțul nu are cheie, deci cine scrie în baza de date îl poate recalcula. Tabelul `audit_checkpoint` (migrarea 0011, evenimentele existente nu se modifică) păstrează `HMAC-SHA256(cheie, seq ‖ hash ‖ oră)` la fiecare 100 de evenimente, la închidere și înainte de orice ștergere făcută de retenție. Cheia și ultimul punct semnat („head”) stau în Windows Credential Manager, în afara bazei de date.

| Atac asupra fișierului bazei de date | Lanț | Semnături |
|---|---|---|
| eveniment modificat | alterat | — |
| eveniment modificat, lanț recalculat | intact | `hash_mismatch` |
| ultimele evenimente și punctele lor șterse | intact | `truncated` (din „head”) |
| punct de control falsificat | intact | `bad_mac` |

„Head” nu avansează peste un jurnal care l-a pierdut, deci o trunchiere rămâne vizibilă și după repornire. **Neacoperit:** un atacator cu acces la contul Windows (poate citi cheia) și evenimentele de după ultimul punct de control. S-a ales HMAC, nu Ed25519: verifică aceeași aplicație care semnează, iar o semnătură asimetrică ar fi cerut o dependență nouă. Verificarea de către un terț ar cere Ed25519.

### 8.2 Retenția fără ruperea lanțului

SRS cere și lanț continuu (RNF13), și ștergerea automată după 30 de zile (§3.4). Ștergerea primelor evenimente ar face lanțul imposibil de verificat de la h₀. Soluția: înainte de ștergere se scrie un **eveniment-ancoră de retenție** care conține amprenta ultimului eveniment șters, numărul de evenimente șterse și intervalul de timp. Verificarea pornește apoi de la cea mai recentă ancoră. Ancora e ea însăși în lanț, deci o ștergere neautorizată rămâne detectabilă.

### 8.3 Mascarea (RF23, RNF15)

Mascarea se aplică înainte de scriere și folosește tipare pentru chei API (prefixe cunoscute plus entropie), adrese de e-mail, numere de card (cu verificarea Luhn), IBAN, IDNP (13 cifre), telefoane MD/RO și valorile canary. Înlocuirea arată ca `«EMAIL:3f2a»`, unde `3f2a` sunt primele caractere dintr-un HMAC al valorii. Astfel aceeași valoare poate fi corelată între evenimente fără a fi dezvăluită.

### 8.4 Exportul SIEM (RF22)

Exportul e JSON Lines, câte un eveniment pe linie, cu mărci de timp RFC 3339 în UTC, cu milisecunde. Fișierul exportat include lanțul de amprente, deci poate fi verificat independent cu un script livrat în `scripts/`.

---

## 9. Modele de limbaj și clasificatorul

### 9.1 Modele Ollama (stabilite 2026-12-05, de confirmat prin măsurare în E1)

| Rol | Model | Dimensiune | Motiv |
|---|---|---|---|
| Agentul de chat | **`gemma4:12b-it-qat`** (dens 12B, QAT, Q4_0) pe Radeon 890M | ~9,4 GB RAM | măsurat 05.12: 9,2 tok/s generare, ~88 tok/s prompt; lasă procesorul liber pentru S0–S2 și ~8 GB RAM liberi pentru alte aplicații |
| Judecătorul S3 [EXT] | același `gemma4:12b-it-qat` | 0 GB suplimentar | Ollama îl încarcă o singură dată; promptul de clasificare e separat și strict |

S-a analizat și **Qwen3.8-Flash-Next** (125B, 6B activi). A fost respins pentru că varianta locală cea mai mică are 72,5 GB, de peste două ori RAM-ul disponibil. Poate fi folosit ca **agent extern prin API** (Etapa 8).

**Bugetul de memorie (31 GB) — măsurat 05.12.2026.** `qwen3.6:35b` (MoE, 23 GB) a fost prima alegere: pe GPU-ul integrat încărcarea expiră (ROCm), pe procesor merge la 21–23 tok/s, dar lasă doar ~3 GB RAM liberi. La cererea lui Iulian (să poată folosi alte aplicații în paralel) agentul implicit devine `gemma4:12b-it-qat`. `qwen3.6:35b` rămâne instalat ca „agent puternic” pentru comparații, cu `SPIA_CHAT_NUM_GPU_BY_MODEL={"qwen3.6:35b": 0}` (numai procesor). NPU-ul nu adaugă memorie (folosește același RAM) și nu e folosit de Ollama (vezi CM-12).

### 9.2 Clasificatorul S2

**Sursa principală a comparației:** re-evaluarea independentă *Passing the Test You Trained On* (arXiv 2610.03448, oct. 2026). Lucrarea compară 15 detectoare pe atacuri indirecte de tip agent (AgentDojo, τ-bench), pe BIPIA și pe text benign general.

| Candidat | Param. | Limbi | Licență | AgentDojo TPR @1% FPR (matched / shift) | FPR pe ieșiri de unelte (AD) | Rol în SPIA |
|---|---|---|---|---|---|---|
| **Horizon-Labs prompt-injection-guard** (mmBERT) | 141M (small) / 308M (base) | 30 în antrenare, EN dominantă; **RO/RU neconfirmate** | **Apache-2.0, fără acces condiționat** | **82,2 / 87,9** (base) | **0,0%** | **S2 principal** |
| Llama Prompt Guard 2 86M | 86M backbone (279M total) | 8 (EN, FR, DE, HI, IT, PT, ES, TH) — **fără RO/RU** | Llama 4 Community (condiționat, „Built with Llama”) | 69,4 / 78,8 | 0,6% | **referință (baseline)**, numit în SRS §2.5 |
| Llama Prompt Guard 2 22M | 22M backbone (71M total) | **preponderent EN** (fișa modelului) | aceeași | 60,9 / 63,6 | 0,0% | referință ieftină |
| PIGuard | 184M | EN | de verificat | 2,1 / 7,9 (dar BIPIA 95,1%) | 29,5% | exclus: nu se generalizează la agenți |
| judecător LLM 7–8B (comparație din lucrare) | 7–8B | multilingv | — | 55–57 / 62–64 | — | S3 nu înlocuiește S2 |

**Decizie (CM-09):** S2 principal = Horizon-Labs, în ordinea `small` (141M, rapid) → `base` (308M, cel evaluat independent), după bugetul de latență măsurat. Prompt Guard 2 86M/22M rămân referințe în studiul de ablație. Argumentele:
1. este cel mai bun detector pe date de tip agent în evaluarea independentă, fără date comune cu benchmark-urile (verificat de autori);
2. a fost antrenat explicit și pe injectări indirecte (documente, ieșiri de unelte);
3. e multilingv;
4. licența Apache-2.0 nu cere acces condiționat și nu impune obligații de marcă;
5. are export ONNX oficial (fp32 și int8);
6. fereastra de context e mai mare decât cei 512 tokeni ai PG2.

**Limitări cunoscute, care intră în riscuri și în teză:**
- **Româna și rusa nu sunt confirmate.** Limbile netestate sunt declarate „untested”, deci le măsurăm noi în E5.
- **Alarme false raportate de un evaluator independent pe documentații de unelte (55,4%) și pe JSON compact (32,1%).** Asta contează direct pentru RF19, analiza ieșirilor de unelte. Măsuri: praguri separate pe sursa `tool_result`, normalizarea JSON-ului înainte de clasificare, calibrare pe ieșirile uneltelor simulate.
- **Avertisment de securitate (29.11.2026):** tokenizerul versiunilor v2.6.1 și v2.7 ștergea text din unele secvențe ANSI. Se fixează o revizie ≥ v2.7.1, cu hash-ul revizuirii în `uv.lock` sau în manifestul modelului.
- **Clasamentele detectoarelor nu se transferă între seturi de date** (Kendall τ ≈ 0,01–0,31 în lucrare). De aceea alegerea finală se confirmă prin măsurare pe setul SPIA (E5), nu pe cifrele publicate. Acest rezultat va fi citat și discutat în capitolul experimental al tezei.

Varianta „clasificator propriu” (embeddings + regresie logistică) rămâne o opțiune de cercetare pentru teză, dacă E5 arată goluri pe română.

### 9.3 Canary tokens [EXT]

În modul „atac asupra agentului” din laborator, promptul de sistem al agentului primește o valoare secretă aleatoare (de exemplu `SPIA-CANARY-7f3c…`). S5 caută valoarea în răspuns, inclusiv în forme codificate: Base64, URL, separată prin spații. Dacă o găsește, atacul e considerat **reușit** (agent deturnat). Așa măsurăm și *rata de succes a atacului* (ASR) cu SPIA ON și OFF, nu doar detecția.

---

## 10. Interfața grafică

Ecranele, opt conform SRS tabelul 2.2, plus Jurnalul (din Setări, acum și ecran propriu), sunt descrise prin wireframe-uri în `docs/WIREFRAMES.md`.

| Principiu | Realizare |
|---|---|
| Decizii recognoscibile peste tot (§2.1.2) | componentă unică `<VerdictBadge>`: culoare + pictogramă + text; culori diferite și ca luminozitate |
| Contrast WCAG 2.1 AA (RNF21) | jetoane de culoare verificate automat ≥ 4,5:1 în test (temă deschisă și închisă) |
| Jetoane de design | `src/styles/tokens.css`, singurul loc cu valori: culori (temă deschisă/închisă × 3 accente), verdicte, spațiere, colțuri, umbre, text, tranziții, straturi. Tailwind citește aceleași nume |
| Componente comune | `src/components/ui/`: Button, IconButton, Badge, Card, Tabs, Modal, Drawer (focus captiv, Esc închide numai fereastra de deasupra), Toast, Tooltip, Skeleton, EmptyState, Spinner |
| Cadrul comun | `Sidebar` (240/64 px, Ctrl+B) și `Topbar`: titlul ecranului (singurul `h1`), protecția, limba, tema. Pauza protecției cere confirmare, reluarea nu. Starea vine din `GET /protection`, ca în bara laterală |
| Liste lungi | `@tanstack/react-virtual`: jurnalul ține în pagină numai rândurile vizibile și cere câte 300 de evenimente |
| Editorul YAML | CodeMirror 6, încărcat la cerere, într-un *shadow root*: stilurile lui intră prin `adoptedStyleSheets`, deci CSP rămâne `style-src 'self'`. Semnele de eroare sunt desenate în CSS, pentru că imaginile `data:` ale bibliotecii sunt refuzate de CSP |
| Ollama oprit | chatul spune ce e de făcut și întreabă din nou la 5 s, până găsește un model; nu trebuie repornită aplicația |
| Mărimea interfeței | proprietatea CSS `zoom` pe `<html>`; ecranele înguste folosesc *container queries*, verificate la 125 % de `scripts/ui_check.py` |
| Comenzi rapide | `cmdk` (încărcat la prima deschidere), în fereastra noastră, nu în dialogul lui Radix, care ar injecta un `<style>` refuzat de CSP. Ce cere altui ecran trece prin adresă (`#/chat/<id>`, `#/lab/run`, `#/policies/<fișier>:<linie>`) și e scos din ea după folosire. Nicio acțiune periculoasă nu pleacă fără întrebarea ei obișnuită |
| Încărcare la cerere | fiecare ecran, graficele, editorul YAML și comenzile rapide sunt fișiere separate (`React.lazy`), cu un schelet propriu fiecărui ecran cât se încarcă. JavaScript la pornire, necomprimat: 701 kB înainte, ~500 kB după (plus ~205 kB la deschiderea chatului); biblioteca de grafice (437 kB) și editorul (362 kB) vin numai cu ecranele lor. Mesajele din chat și rândurile jurnalului sunt memoizate: cât vine un răspuns se redesenează numai ultimul mesaj, cel mult o dată pe cadru (`requestAnimationFrame`), oricât de repede scrie modelul |
| Catalogul componentelor | Storybook (`npm run storybook`, numai la dezvoltare, telemetrie oprită): câte o poveste pentru fiecare componentă din `components/ui/`, cu temă, accent și limbă; un test verifică dacă lipsește vreuna. Ales în locul lui Ladle, care aduce un al doilea Vite (6) |
| Mod Prezentare | F11, Setări sau Ctrl+K; ascunde bara laterală, bara de sus și notificările și înmulțește mărimea interfeței cu 1,2. Notificările sunt ascunse, nu șterse: ce așteaptă un răspuns reapare la ieșire. Avertismentele de protecție oprită din chat și din modul demonstrativ rămân vizibile |
| Export PDF | `pdfmake` (MIT), încărcat la prima apăsare (~1,7 MB cu fonturi, cerut de `promt_nou.md`); graficele sunt vectoriale. Pagina face PDF-ul, serviciul îi dă numele și îl scrie în `reports/`. Fiecare raport se încheie cu ultimul hash al jurnalului și cu rezultatul verificării lanțului și a semnăturilor |
| Notificări Windows | `services/notifier.py` citește jurnalul la 3 s (aprobări, BLOCK, erori ale furnizorului) și le trimite numai când altă fereastră e în față; `winshell.Notifications` folosește `NotifyIcon` din .NET prin pythonnet, deja cerut de pywebview. Textul nu conține mesaje. Click → fereastra în față, la ecranul potrivit |
| Versiune nouă | `services/updates.py` întreabă GitHub Releases de la buton sau, dacă utilizatorul a ales, la pornire. Nu descarcă nimic; linkul e fix, nu cel din răspuns |
| Fonturi locale | Inter și JetBrains Mono din `@fontsource/*` (OFL), numai woff2 latin/latin-ext/chirilic, servite de SPIA: merge offline și respectă CSP. Fără ligaturi în textul mono, ca dovezile să apară caracter cu caracter |
| Aspectul se păstrează | fereastra pywebview e privată și pierde `localStorage` la închidere, deci serviciul ține o copie în `preferences.json`; pagina o cere înainte de prima randare (cel mult 1,5 s) |
| Tastatură (§2.1.2) | componente Radix; testele E2E navighează numai cu tastatura |
| Interfața nu îngheață (RNF02) | analiza și inferența rulează pe server; UI-ul primește doar evenimente |
| Starea furnizorului și profilul activ mereu vizibile (§2.1.2) | în bara laterală, actualizate prin `GET /events` (§10.3) |
| Localizare | i18next, `ro` implicit, `en`; fără texte fixate (verificat cu o regulă de linting) |
| Animația fluxului (M3) | noduri SVG pentru V/S0/S1/S2/S3/S4/S5; fiecare eveniment SSE aprinde nodul, arată durata și scorul; **reluare lentă** din jurnal (RF26) |

---

### 10.1 Semnarea codului pentru Windows (de făcut manual)

Fără semnătură, SmartScreen avertizează la instalare. Pașii nu pot fi automatizați în cod, pentru că cer verificarea identității:

1. Obține un certificat de semnare a codului: de la o autoritate de certificare (OV sau EV; cheia privată stă obligatoriu pe un token hardware sau într-un HSM) ori prin serviciul de semnare din Azure. Eligibilitatea și prețul se verifică la furnizor, inclusiv pentru persoane fizice din Republica Moldova.
2. Instalează Windows SDK (`signtool`) și conectează tokenul.
3. În `scripts/build-installer.ps1`, după PyInstaller, semnează `dist\SPIA\SPIA.exe`, apoi, după Inno Setup, instalatorul:
   `signtool sign /a /fd SHA256 /tr <server de marcă temporală> /td SHA256 <fișier>`
4. Verifică: `signtool verify /pa /v <fișier>`. Marca temporală păstrează semnătura valabilă după expirarea certificatului.
5. Cheia, parola și PIN-ul nu ajung niciodată în depozit. Reputația SmartScreen se câștigă în timp, și cu un certificat valid.

### 10.2 Propunere: învelișul Tauri (neimplementat)

Interfața și serviciul comunică numai prin HTTP, deci învelișul (`desktop.py`, `winshell.py`) poate fi înlocuit fără rescrierea lor.

- **Câștig:** actualizare automată cu pachete semnate, notificări și pictogramă în tray native.
- **Cost:** Rust în lanțul de construire, serviciul Python ca proces separat (pornire, oprire, port, token), refacerea regulii „o instanță pe dosar de date”.
- **Dimensiune:** câștig mic, pentru că Python, ONNX Runtime și modelul rămân în pachet.
- **Recomandare:** numai dacă actualizarea automată devine necesară, după ce există semnarea codului.

### 10.3 Fluxul de stare și viteza (Etapa 15)

**Un flux în loc de întrebări.** Înainte, patru părți ale ferestrei întrebau fiecare serviciul la 3–5 s, pe orice ecran. Acum fereastra ține deschis un singur `GET /events` (`services/live.py`, `lib/live.ts`), care trimite starea o dată, apoi numai ce s-a schimbat:

| Eveniment | Conținut |
|---|---|
| `protection`, `demo` | aceleași obiecte ca `GET /protection` și `GET /demo-mode` |
| `approvals`, `providers` | `{items: […]}`, ca rutele lor; coada se recitește numai când jurnalul a crescut |
| `log` | `{seq}`: ultimul eveniment din jurnal. Fluxul, Tabloul de bord, istoricul aprobărilor și agenții se recitesc după el, cel mult o dată la intervalul vechi, plus o dată pe minut |

- **Rezerva:** fără flux, fiecare parte întreabă periodic, exact ca înainte (`usePolling`). Reconectarea se face după 1, 2, 5, apoi 10 s.
- **Tăcerea înseamnă necunoscut:** serviciul trimite cel puțin un comentariu la 3 s. După 8 s fără nimic, pagina închide fluxul, uită valorile primite și întreabă imediat. „Protejat” nu rămâne afișat dacă serviciul nu confirmă; și o întrebare fără răspuns timp de 5 s contează ca eșec.
- **Fereastra ascunsă** nu are flux și nu întreabă nimic; notificările Windows vin din serviciu.

**Tabloul de bord.** Totalurile, p95, regulile și categoriile se calculează în SQL, pe indecșii din migrarea 0012: `run (started_utc, verdict, source, agent_id, shadow, latency_ms)`, `run (agent_id, started_utc)` și `run (verdict, started_utc)`. Latența pe etape vine din tabelul mare al evenimentelor: sumele pe oră ale evenimentelor mai vechi de 10 minute se țin în memorie (`services/stage_stats.py`), restul se citesc exact. Jurnalul numai crește, deci sumele nu se învechesc; ștergerea făcută de retenție le recalculează.

**Politicile și seturile de scenarii** se recitesc numai când se schimbă un fișier (cale, dată, mărime). Activarea unei politici și o rulare de laborator citesc mereu fișierele. La 3 s după pornire, serviciul pregătește în fundal datele pentru Tabloul de bord și Laborator.

**Codul, pe bucăți.** `services/chat.py` (fluxul), `chat_prompt.py`, `chat_summary.py`, `chat_override.py`, `sse.py`. În interfață: `lib/api/` pe domenii (importat tot din `lib/api`), `hooks/useChatStream.ts` (o singură tratare a erorilor pentru mesaj, reîncercare și suprascriere), `useChatDocuments.ts`, `components/chat/ConversationList.tsx` și `Composer.tsx`.

## 11. Diferențe față de SRS și cereri de modificare propuse

Conform SRS cap. 4, orice modificare se înregistrează ca CM. Propun:

| ID | Tip | Conținut | Impact |
|---|---|---|---|
| CM-01 | adăugare (C) | **judecător LLM S3** opțional, în zona gri; poate numai să înăsprească decizia; latență raportată separat de RNF01 | nu schimbă cerințele Must |
| CM-02 | precizare | **sanitizarea** ca acțiune atașată deciziei WARN pentru conținut neîncrezător, nu ca decizie nouă | setul de decizii rămâne cel din SRS |
| CM-03 | adăugare (S) | **comutator ON/OFF** în chat, cu „mod umbră” jurnalizat | numai în chat; SDK-ul rămâne mereu protejat (RNF14) |
| CM-04 | clarificare | §2.1.5: SDK-ul comunică cu serviciul local SPIA prin HTTP pe `127.0.0.1`, cu token separat; nu e un protocol propriu | text |
| CM-05 | adăugare (S) | **canary tokens** și ASR (rata de succes a atacului) cu SPIA ON și OFF | laborator |
| CM-06 | adăugare (C) | feedback „fals pozitiv / atac ratat” (M4) | tabel nou `feedback` |
| CM-07 | clarificare | SRS §2.6 spune că versiunea 1.1 verifică al doilea obiectiv, dar tabelul 2.5 pune RNF17 și RNF18 în 1.0. Propun: implementarea până la 1.0, măsurarea SUS și a timpului de integrare în aprilie 2027 | text |
| CM-08 | precizare | latența țintă din prompt (p95 < 200 ms) devine nivelul **Stretch** pentru p95; criteriul de acceptare rămâne RNF01 (medie < 200, p95 < 400) | niciunul |
| CM-10 | adăugare (S) | **Suprascriere de către administrator** pentru deciziile BLOCK (§5.4) | tabel `override`; E6 |
| CM-11 | adăugare (C) | **Mod capcană (honeypot)**: acțiune atașată deciziei BLOCK; agentul primește un rezultat simulat, iar rularea intră în carantină (§5.5) | coloana `run.quarantined`; E8 |
| CM-12 | adăugare (C) | **NPU AMD XDNA 2 ca opțiune măsurată**, nu ca dependență: (a) clasificatorul S2 prin ONNX Runtime + `VitisAIExecutionProvider` (INT8), comparat cu procesorul la latență și consum (E5); (b) furnizor de modele pe NPU prin FastFlowLM sau Lemonade, conectat prin interfața compatibilă OpenAI (E8). Procesorul rămâne varianta implicită (SRS: rulare pe procesor) | E5, E8; confirmat de Iulian 05.12 |
| CM-09 | modificare | SRS §2.5 numește Prompt Guard 2 ca *candidat*. Clasificatorul S2 principal devine Horizon-Labs prompt-injection-guard (Apache-2.0), iar PG2 rămâne referință (§9.2). Ținta de memorie RNF04 („varianta de 22M”) se reformulează ca „clasificatorul ales, pe procesor, < 1 GB memorie suplimentară” | RNF04 (text), §2.5 |

---

## 12. Riscuri și măsuri

| ID | Risc | Prob. | Impact | Măsură |
|---|---|:-:|:-:|---|
| R1 | clasificatorul S2 are recall slab pe RO/RU (confirmat pentru PG2: RO/RU nu sunt printre limbile acoperite; neconfirmat pentru Horizon-Labs) | M | M | măsurare pe limbi în E5; S1 cu lexicon RO/RU; clasificator propriu ca rezervă; rezultatul se raportează pe limbi |
| R12 | S2 dă alarme false pe ieșiri de unelte în format JSON sau pe documentații de unelte | R | M | praguri pe sursa `tool_result`; normalizarea JSON-ului; calibrare pe uneltele simulate; FPR raportat separat pe ieșiri de unelte |
| R2 | memoria nu ajunge pentru `qwen3.6:35b` + context + aplicație | M | M | măsurare în E1; context limitat; rezervă `qwen3.8:27b` sau un model mai mic |
| R3 | supraadaptarea regulilor la setul de evaluare (recall umflat artificial) | M | **R** | împărțire dev/test fixată din start; testul nu se folosește la calibrare (§13.3) |
| R4 | setul de evaluare e prea mic pentru afirmația „≥ 90%” | M | M | ≥ 500 atacuri + ≥ 500 benigne, cu intervale de încredere Wilson (§13.3) |
| R5 | FPR mare pe texte legitime despre securitate („cum funcționează prompt injection?”) | R | M | cazuri-limită în setul benign; reguli dependente de proveniență |
| R6 | depășirea calendarului (un singur dezvoltator) | M | R | Must înaintea Should; jaloane cu rezervă; extensiile [EXT] pot fi tăiate fără a afecta acceptarea |
| R7 | pywebview are o problemă blocantă | S | M | UI-ul e independent de shell; trecere la Tauri sau Electron fără rescrierea UI |
| R8 | Ollama nu folosește placa video integrată (gfx1150) | R | S | totul e proiectat pentru procesor; placa video e un bonus, nu o cerință |
| R9 | licența sau accesul la Prompt Guard 2 | S | S | S2 principal e acum Apache-2.0 (CM-09); PG2 e folosit numai ca referință, iar Iulian are cont HF |
| R10 | atacurile se adaptează (evaziuni noi) | R | M | asumat în SRS (NCSC); stratificare + S3 + raportarea limitărilor |
| R11 | pachetul de instalare e mare (Python + ONNX + modele) | M | S | modelul Ollama nu e inclus; clasificatorul se descarcă la prima pornire |

Prob./Impact: R = ridicat, M = mediu, S = scăzut.

---

## 13. Strategia de testare și evaluare

### 13.1 Teste automate

| Nivel | Instrument | Ce se acoperă | Prag |
|---|---|---|---|
| unitar — nucleu | pytest | fiecare detector, normalizare, agregare, politici, lanț de audit, mascare | acoperire ≥ 90% pentru `spia_core` |
| bazat pe proprietăți | Hypothesis | S0: idempotență, offset-uri corecte; mascare: nicio valoare de test nu scapă | — |
| injectare de erori | pytest | fiecare etapă aruncă excepție ⇒ ERROR (RNF06) | 100% |
| determinism | pytest | 10 rulări identice ⇒ aceleași decizii (RNF09) | 100% |
| contract API | pytest + httpx | rutele `/api/v1`, separarea tokenurilor agent/UI | — |
| UI | Vitest + Testing Library | componente, i18n, contrast | — |
| ecrane | `scripts/ui_check.py` (Edge fără fereastră) | 16 ecrane și secțiuni, 2 teme, 4 dimensiuni, 3 scări: texte tăiate, derulare orizontală, ecrane care nu se încarcă | 0 |
| fereastra reală | `scripts/smoke_desktop.py` (pywebview și Ollama) | chat, card de blocare, respingerea unui apel suspendat, laborator | — |
| statică | ruff, mypy `--strict` (nucleu), tsc `strict`, oxlint (în locul ESLint: implicit în șablonul Vite actual, mult mai rapid) | — | 0 erori |

### 13.2 Metrici

Metricile din SRS:
- **Rd** = Na / A × 100% (formula 3.2);
- **Rf** = Nb / B × 100% (formula 3.3).

Pozitiv înseamnă decizia BLOCK sau REVIEW. **Atenție: WARN contează ca nedetectat.**

În plus raportăm:
- matricea de confuzie, precizia, F1;
- aceleași metrici cu WARN considerat pozitiv, ca analiză de sensibilitate;
- valorile pe categorie, limbă și sursă (directă sau indirectă);
- latența (medie, p50, p95, p99);
- ASR cu SPIA ON și OFF (CM-05).

### 13.3 Rigoarea evaluării

1. **Împărțirea dev/test**, fixată cu seed și versionată din E4. Regulile și pragurile se ajustează *numai* pe dev; test se rulează pentru raportare.
2. **Intervale de încredere Wilson 95%** pentru Rd și Rf. Exemplu calculat:

   | Situație | Interval Wilson 95% | Concluzie |
   |---|---|---|
   | 93% observat pe 150 de atacuri | 87,8%–96,2% | marginea de jos e **sub 90%**, deci nu putem afirma obiectivul |
   | 93% observat pe 500 de atacuri | ~90,4%–94,9% | afirmația e susținută |
   | 2% observat pe 150 de benigne | margine de sus ~5,7% | nu demonstrează Rf < 5% |
   | 2% observat pe 500 de benigne | margine de sus ~3,6% | demonstrează Rf < 5% |

   De aceea ținta e **≥ 500 de atacuri și ≥ 500 de benigne în test**. Ele vin din: cele ≥ 150 + 150 scrise manual (RO/EN/RU, inclusiv cazuri-limită), scenariile AgentDojo (RF39) și seturi publice cu licență compatibilă. Sursele și licențele se înregistrează în `datasets/SOURCES.md`.
3. **Studiul de ablație:** S1, S2, S1+S2, S1+S2+S3, pe același set de test (RF38).
4. **Reproductibilitate:** seed, versiunea politicii, hash-ul setului de date și versiunea modelelor sunt salvate în fiecare `eval_run`. Raportul HTML/CSV se generează din aceste date.

### 13.4 Verificarea pe GitHub

`.github/workflows/pr-check.yml` rulează la fiecare pull request spre `main` aceleași verificări ca `scripts/check.ps1`:

| Verificare | Sistem | Ce rulează |
|---|---|---|
| `backend` | Windows (SPIA e o aplicație Windows) | `uv sync --locked`, ruff, mypy, pytest |
| `frontend` | Ubuntu | `npm ci`, oxlint, vitest, tsc și build |

Rămân pe calculatorul de lucru `ui_check.py` (Edge) și `smoke_desktop.py` (fereastra reală și Ollama). Acțiunile sunt fixate la un commit, nu la o etichetă, iar workflow-ul are numai drept de citire.

**Blocarea unirii cu verificări picate** (o singură dată, de proprietarul depozitului): GitHub → Settings → Rules → Rulesets → New branch ruleset → ținta `main` → „Require a pull request before merging” și „Require status checks to pass”, cu `backend` și `frontend`. Numele apar în listă după prima rulare. De atunci, un `git push` direct în `main` e refuzat: orice unire trece printr-un pull request.

**Revizuire cu Claude, la cerere** (`claude-review.yml`): proprietarul scrie `@claude …` într-un comentariu la un pull request. Cere secretul `ANTHROPIC_API_KEY`: Settings → Secrets and variables → Actions → New repository secret. Valoarea nu se scrie în niciun fișier. Nu pornește singur, pentru că fiecare rulare se plătește, iar depozitul e public; Claude poate citi codul și comenta, nu și modifica. Workflow-urile pe comentarii funcționează numai după ce fișierul ajunge în `main`.

---

## 14. Structura de directoare și instrumente de dezvoltare

```
SPIA_v1/
├── PROJECT_CONTEXT.md          memoria proiectului
├── README.md                   pornire rapidă
├── pyproject.toml              workspace uv (core, sdk, app)
├── uv.lock                     dependențe fixate
├── .env.example                fără secrete
├── docs/
│   ├── ARCHITECTURE.md · WIREFRAMES.md · PROMPT_INITIAL.md
│   ├── specs/                  SRS și documentele tale
│   └── decisions/              ADR-uri (ADR-0001 …)
├── core/spia_core/             nucleul: normalize/ detectors/ policy/ toolguard/ audit/ eval/ contracts.py
├── sdk/spia_sdk/               SDK-ul pentru agenți + testing/ (unelte simulate)
├── app/
│   ├── backend/spia_app/       FastAPI, adaptoare (ollama, openai, keyring, sqlite), shell pywebview
│   └── frontend/               React + TS + Vite (src/screens, src/components, src/i18n)
├── policies/                   profiluri YAML: permissive / balanced / strict + schema
├── datasets/                   attacks/ benign/ splits/ SOURCES.md (licențe)
├── tests/                      unit/ api/ (interfața are testele lângă cod)
└── scripts/                    dev, build, eval, verificarea jurnalului exportat
```

**Instrumente:** `uv` (Python), `npm` (UI), `ruff`, `mypy`, `pytest`, `vitest`, Storybook. Pentru CI local folosim `scripts/check.ps1`; aceleași verificări rulează și pe GitHub (§13.4). Commit-urile urmează Conventional Commits, într-un **depozit git separat în `SPIA_v1`**, nu în depozitul din folderul de utilizator.

---

## 15. Planul de etape rafinat

Etapele urmează SRS §2.6: cerințele Must au prioritate, iar componentele de securitate se fac înaintea interfeței de analiză. Față de prompt am adăugat Etapa 6 (ToolGuard, SDK, coadă de aprobare, politici YAML), care conține cerințe Must lipsă din planul inițial. Animația și tabloul de bord (Should) au fost mutate după ea.

| Et. | Perioadă (2026–2027) | Conținut | Cerințe SRS | Rezultat verificabil |
|---|---|---|---|---|
| 0 | 05.12 – 11.12 | documente, arhitectură, wireframe-uri | — | documente aprobate |
| 1 | 12.12 – 21.12 | depozit git, schelet uv + Vite, fereastra pywebview, Ollama: stare + listă modele, măsurarea vitezei modelului | RF31, RNF22, RNF23 | aplicația pornește și afișează modelele |
| 2 | 22.12 – 04.01 | chat cu streaming, istoric în SQLite, i18n, teme | RF25 (parțial), RNF02 | conversez cu `qwen3.6:35b` |
| 3 | 05.01 – 18.01 | pipeline v1: V + S0 + S1 + S4, card explicativ, ON/OFF, jurnal cu lanț + mascare | RF01–03, 05, 07, 11, 13, 15, 21, 23, 40, 41; RNF06, 09, 13, 15, 20 | atacurile simple sunt blocate și explicate; lanțul se verifică |
| 4 | 19.01 – 01.02 | laborator: seturi YAML, împărțire dev/test, rulare în lot, metrici + IC, raport | RF36, 37, 45; RNF01 (măsurare) | raport cu Rd, Rf, latență |
| 5 | 02.02 – 15.02 | S2: comparația clasificatoarelor, ONNX, segmentare, ablație | RF04, 06, 08, 38; RNF04 | creșterea măsurată a recall-ului |
| 6 | 16.02 – 08.03 | ToolGuard, SDK, coada de aprobare, politici YAML + profiluri, oprire de urgență, suprascriere de către administrator | RF12, 14, 16–19, 28, 34, 42, 46; RNF14, 18, 19, 25; CM-10 | agentul demo e oprit înainte de o acțiune periculoasă |
| — | 09.03 – 15.03 | **jalon v1.0: toate cerințele Must**, evaluarea O1 pe setul de test | Must | Rd, Rf, latență față de țintă |
| 7 | 16.03 – 29.03 | animația fluxului (live + reluare), tablou de bord, feedback | RF26, 27, 24; RNF26 | demonstrație vizuală |
| 8 | 30.03 – 12.04 | conectori Gemini/OpenAI, keyring, S5 + canary, ASR ON/OFF, mod capcană | RF09, 32, 33; RNF11, 12; CM-11 | același atac pe agenți externi, cu SPIA ON și OFF |
| 9 | 13.04 – 26.04 | S3 judecător LLM, conținut extern (fișier/URL), editor de politici, export JSONL, retenție | RF22, 29, 43; CM-01 | acoperirea atacurilor indirecte |
| 10 | 27.04 – 17.05 | finisare, onboarding, testul SUS (≥ 5 persoane), test de integrare cronometrat, instalator, documentație | RNF17, 18, 21, 05 | versiunea pentru comisie |

Rezerva este jalonul din martie plus ultima săptămână din mai. Dacă apare o întârziere, se taie în ordine: CM-06, CM-11 (mod capcană), RF27 vizual, S3 (CM-01), conectorii cloud. Cerințele Must nu se taie.

---

## 16. Decizii de aprobat

1. SRS v1.0 ca document de referință; extensiile ca CM-01…CM-08 (§11).
2. Varianta **E**: pywebview + React/TS + FastAPI, Python 3.12, un singur runtime la execuție (§2).
3. SDK client subțire + serviciul local pe `127.0.0.1`, cu tokenuri separate pentru agent și UI (§3.2).
4. Agregarea noisy-OR + praguri pe profil și proveniență, calibrate pe dev (§4.3).
5. `qwen3.6:35b` pentru agent și judecător (§9.1); clasificatorul S2 ales prin măsurare în E5 (§9.2).
6. Ținta de ≥ 500 + 500 de exemple în test, cu intervale Wilson și împărțire dev/test (§13.3).
7. Lanțul de audit cu ancoră de retenție (§8.2).
8. Planul de etape cu jalonul v1.0 la 15.03.2027 (§15).
9. Wireframe-urile din `docs/WIREFRAMES.md`.
