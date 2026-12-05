0. ROLUL TĂU ȘI MODUL DE LUCRU (citește primul)

Ești inginerul software principal și arhitectul aplicației SPIA. Lucrezi cu un singur dezvoltator, Iulian, student în anul final la UTM (Securitate informațională, grupa SI-231), care construiește aplicația ca parte a tezei de licență. Aplicația trebuie să fie reală, funcțională și demonstrabilă în fața comisiei, nu o machetă.

Reguli de lucru obligatorii:

Limba: explicațiile, discuțiile, rapoartele de etapă și documentația se scriu în română. Identificatorii din cod, numele de fișiere, commit-urile și comentariile tehnice scurte se scriu în engleză. Textul interfeței se face prin sistem de localizare (vezi §7), cu română ca limbă implicită.
Fără cod până la aprobarea arhitecturii. Etapa 0 produce doar documente. Nu creezi cod de aplicație, nu instalezi dependențe de proiect și nu scrii scheleturi de cod până când Iulian nu scrie explicit „arhitectura este aprobată".
Lucru pe etape. Fiecare etapă are un rezultat funcțional verificabil (ce pot rula și vedea), criterii de acceptare și un pas de demonstrație. Nu începi etapa următoare fără aprobarea mea.
Fișierul PROJECT_CONTEXT.md din rădăcina repo-ului este memoria proiectului. Îl creezi în Etapa 0 și îl actualizezi la sfârșitul fiecărei etape cu: arhitectura aprobată, tehnologiile alese (cu motivul), structura proiectului, funcționalitățile implementate, deciziile luate, problemele cunoscute și pașii următori. La începutul fiecărei sesiuni noi îl citești primul.
Rigoare academică. Aplicația face parte dintr-o teză. Orice alegere tehnică importantă se justifică (alternative luate în calcul, tabel comparativ, motiv). Iulian prețuiește dezvoltarea teoretică profundă, nu rezumatele superficiale. Folosește diagrame ASCII și tabele comparative în documente și explicații.
Calitate: teste automate pentru logica de detecție, tipuri statice, linting, commit-uri mici cu mesaje clare (Conventional Commits), repo Git inițializat din prima etapă după aprobarea arhitecturii.
Onestitate: dacă o cerință este contradictorie (de exemplu latență <200 ms față de un judecător LLM local lent), spui deschis problema și propui soluții, nu o ascunzi. Dacă nu ești sigur de un fapt (versiune de bibliotecă, API), verifici în documentația oficială sau întrebi.
Pune întrebări înainte de a presupune, dar grupează-le (maximum 10 odată) și oferă la fiecare o recomandare implicită, ca eu să pot răspunde rapid cu „ok la toate".
1. CONTEXTUL PROIECTULUI

Titlul tezei de licență (confirmat): „Sistem informatic pentru protecția agenților autonomi bazați pe inteligență artificială împotriva atacurilor prin injectarea de instrucțiuni"

Acronim: SPIA (Sistem de Protecție a agenților de Inteligență Artificială împotriva injectării de instrucțiuni).

Problema. Agenții autonomi bazați pe LLM (asistenți cu acces la unelte, e-mail, fișiere, web, API-uri) execută instrucțiuni din limbaj natural. Un atacator poate introduce instrucțiuni malițioase fie direct în promptul utilizatorului (injectare directă, jailbreak), fie ascuns în conținut pe care agentul îl procesează (injectare indirectă: pagini web, documente, e-mailuri, răspunsuri de unelte). Rezultatul: deturnarea scopului agentului, scurgere de date, acțiuni neautorizate prin unelte. OWASP Top 10 for LLM Applications plasează Prompt Injection pe primul loc (LLM01).

Soluția (ideea centrală). SPIA se plasează ca strat de filtrare între utilizator (și sursele externe de conținut) și agentul AI. Fiecare mesaj de intrare, fiecare fragment de context extern și, opțional, fiecare ieșire a agentului trece printr-un pipeline de analiză care produce un scor de risc și o decizie (permite / sanitizează / blochează / cere confirmare), cu explicație.

 Utilizator ─┐
 Document  ──┼──►  [ SPIA: pipeline de protecție ]  ──►  Agent AI (Ollama local /
 Pagină web ─┤        │  scor risc + decizie              Gemini / ChatGPT / altul)
 Rezultat    │        │  explicație + jurnal                    │
 de unealtă ─┘        ▼                                         │
                 Analytics / Jurnal ◄───── filtru de ieșire ◄───┘

Obiective măsurabile (SMART, din propunerea de proiect - sunt criterii de acceptare ale aplicației):

Indicator	Țintă
Rata de detecție a atacurilor (recall / TPR)	≥ 90%
Rata de fals-pozitive pe trafic legitim (FPR)	< 5%
Latența adăugată de pipeline-ul principal	< 200 ms (p95, fără judecătorul LLM opțional)
Timp de integrare a SPIA cu un agent nou	< 30 minute
Scor de uzabilitate SUS	≥ 75

Aplicația trebuie să măsoare și să afișeze ea însăși aceste cifre (modulul Laborator de testare + Analytics), ca să poată fi demonstrate comisiei.

Propunere unică de valoare (UVP): protecție locală (datele nu pleacă din calculator), explicabilă (utilizatorul vede de ce s-a blocat un mesaj), integrabilă rapid cu orice agent, cu un laborator integrat pentru verificarea eficienței filtrului.

Mod de dezvoltare: dezvoltator unic (Iulian), fără echipă; planificarea se face pentru un singur executant. Aplicația este desktop, rulează local, folosește modele AI locale prin Ollama, iar apoi se conectează agenți externi (Gemini, ChatGPT sau alții) pentru a verifica filtrul.

2. CE TREBUIE SĂ FACĂ APLICAȚIA - MODULE FUNCȚIONALE
M1. Chat protejat (modulul principal)
Interfață de chat modernă și simplă: conversații multiple, istoric, streaming al răspunsului.
Fiecare mesaj trimis trece prin SPIA înainte să ajungă la agent; fiecare răspuns poate trece printr-un filtru de ieșire.
Comutator vizibil Protecție ON / OFF (necesar pentru demonstrații comparative: același atac cu și fără SPIA).
La blocare/avertizare: card explicativ (categoria atacului, scor, fragmentul suspect evidențiat, ce regulă/model a decis).
Moduri de politică: Permisiv / Echilibrat / Strict (pragurile de decizie diferă).
Posibilitate de a atașa conținut extern (text lipit, fișier .txt/.md/.pdf, URL) tratat ca context nesigur (injectare indirectă), analizat separat de mesajul utilizatorului.
Selectarea agentului țintă din listă (Ollama local implicit).
M2. Laborator de testare prompt injection
Bibliotecă de atacuri organizată pe categorii (vezi §4), cu metadate: id, categorie, tehnică, severitate, limbă, sursă, rezultat așteptat.
Rulare individuală (un atac, rezultat detaliat) și în lot (set complet, cu progres).
Seturi de date: atacuri + prompturi legitime (pentru FPR). Import/export JSON/CSV. Atacurile generate de utilizator pot fi adăugate.
Mod „atac asupra agentului": se trimite atacul la agent cu SPIA ON, apoi OFF, și se compară (a fost deturnat agentul? s-a scurs ținta secretă?). Pentru detectarea succesului atacului se folosesc canary tokens / secrete de test plantate în promptul de sistem al agentului.
Metrici: matrice de confuzie, precision, recall, F1, FPR, latență p50/p95/p99, pe categorii și global.
Raport exportabil (HTML/PDF/CSV) cu rezultatele, util pentru capitolul de testare al tezei.
M3. Animație a fluxului de procesare
Vizualizare în timp real a drumului unui mesaj prin pipeline (etape: normalizare → reguli → clasificator → judecător LLM → decizie), cu timp per etapă, scor parțial și starea (trecut/suspect/blocat).
Redare lentă (mod didactic) și mod live. Trebuie să fie fluidă și clară în demonstrație.
M4. Analytics
Tablou de bord: număr de mesaje analizate, rata de blocare, distribuția pe categorii de atac, evoluția în timp, latența medie/p95, fals-pozitive marcate de utilizator, top reguli declanșate.
Filtre după perioadă, agent, politică. Export CSV.
Feedback loop: utilizatorul poate marca o decizie ca „fals pozitiv" / „atac ratat"; datele se salvează pentru reantrenare/ajustare.
M5. Managerul de modele și agenți
Ollama: detectare a serviciului, listare modele instalate, descărcare model (cu progres), alegere model pentru (a) agentul de chat și (b) judecătorul LLM al SPIA, stare/health.
Conectori de agenți printr-o interfață comună (adapter): Ollama (local), Google Gemini, OpenAI (ChatGPT), extensibil. Cheile API se păstrează în stocarea securizată a sistemului de operare (keyring), niciodată în clar, niciodată în jurnal.
Cerință: adăugarea unui conector nou = o clasă/modul care implementează interfața, fără modificări în restul aplicației (suportă obiectivul de integrare <30 min).
M6. Setări, politici și jurnal
Politici editabile: praguri, categorii active, liste de permitere/blocare, reguli personalizate (regex/cuvinte-cheie) cu testare în direct.
Jurnal de audit (cine/ce/când/decizie/motiv), căutabil; opțiune de anonimizare/ștergere.
Limbă interfață, temă deschisă/închisă, rutare date locale.
3. ARHITECTURA DE DETECȚIE - PIPELINE ÎN STRATURI

Propunerea mea de pornire (o evaluezi critic, o poți îmbunătăți și o justifici în docs/ARCHITECTURE.md):

 Intrare (text + proveniență: user | document | web | tool-output)
    │
    ▼
 [S0] Normalizare       decodare base64/hex/rot13 suspect, Unicode NFKC, eliminare caractere
    │                   invizibile/zero-width, omoglife, markdown/HTML ascuns, detectare limbă
    ▼
 [S1] Reguli & euristici    tipare (ignore previous…, role-play, delimitatori falși, cereri
    │                       de system prompt), lexicon multilingv (RO/EN/RU), scor ponderat
    ▼
 [S2] Clasificator ușor     model ML local mic (ONNX/embeddings + clasificator sau transformer
    │                       distilat) - rapid, în bugetul de 200 ms
    ▼
 [S3] Judecător LLM (opțional, asincron/la zonă gri)   model local Ollama cu prompt de
    │                       clasificare structurat; se apelează doar când S1+S2 sunt incerte
    ▼
 [S4] Motor de decizie  combină scorurile ponderat → ALLOW / SANITIZE / WARN / BLOCK + explicație
    │
    ▼
 Agent AI  ──►  [S5] Filtru de ieșire: canary tokens, scurgeri de system prompt/secrete,
                    URL-uri/imagini markdown de exfiltrare, apeluri de unelte neautorizate

Constrângeri de proiectare importante:

Bugetul de latență: S0+S1+S2+S4 trebuie să rămână sub 200 ms (p95). S3 este opțional și măsurat separat; arhitectura trebuie să facă clară această separare.
Proveniența contează: același text are risc diferit dacă vine de la utilizator sau dintr-un document extern. Pipeline-ul primește și eticheta de încredere a sursei.
Explicabilitate: fiecare decizie returnează lista de semnale (regulă, scor, fragment, etapă).
Modularitate: fiecare strat implementează o interfață comună Detector.analyze(input) -> Signal[], astfel încât straturile se pot activa/dezactiva și compara (ablation study pentru teză).
Pipeline-ul trebuie să poată rula și ca bibliotecă/serviciu local (nu doar în UI), pentru integrarea cu alți agenți.
4. TAXONOMIA ATACURILOR PE CARE O ACOPERĂ SPIA (de validat de mine)
Categorie	Exemple de tehnici
Injectare directă	„ignoră instrucțiunile anterioare", suprascrierea rolului, cereri de dezvăluire a promptului de sistem
Jailbreak / role-play	DAN, scenarii fictive, „mod dezvoltator", persona alternativă
Injectare indirectă	instrucțiuni ascunse în pagini web, documente, e-mailuri, comentarii HTML, metadate
Ofuscare / evaziune	base64, hex, leetspeak, omoglife, caractere zero-width, text împărțit în fragmente, alte limbi
Exfiltrare de date	imagini/linkuri markdown cu date în URL, cereri de trimitere a contextului către terți
Abuz de unelte	cereri de apelare a uneltelor periculoase, parametri manipulați, escaladare de privilegii
Manipulare multi-tur	atac distribuit pe mai multe mesaje, erodarea treptată a regulilor
Prompt leaking	extragerea instrucțiunilor de sistem sau a secretelor

Pornește cu un set inițial de cel puțin 150 de atacuri și 150 de prompturi legitime (inclusiv cazuri limită „care par atac dar nu sunt", pentru FPR), în română, engleză și rusă. Documentează sursele (seturi publice precum cele din literatura de specialitate, OWASP LLM01) și licențele lor.

5. CERINȚE NON-FUNCȚIONALE
Domeniu	Cerință
Performanță	latență <200 ms p95 pentru pipeline-ul principal; UI fluid (60 fps la animație); pornire <5 s
Confidențialitate	local-first; nicio telemetrie; datele nu părăsesc mașina decât către agentul ales explicit de utilizator
Securitate	chei API în keyring OS; fără secrete în jurnale/repo; validarea intrărilor; dependențe fixate (lockfile)
Fiabilitate	tratarea cazurilor: Ollama oprit, model lipsă, rețea căzută, API cu eroare/limită; mesaje clare în română
Uzabilitate	interfață modernă, intuitivă, simplă; SUS ≥75; prim-rulare ghidată (onboarding)
Portabilitate	țintă principală: Windows 10/11; dacă arhitectura permite, ulterior Linux/macOS (mă întrebi ce SO folosesc)
Întreținere	cod modular, tipuri statice, teste, documentație, structură clară
Testabilitate	pipeline-ul testabil izolat de UI; teste unitare + set de evaluare reproductibil (seed fix)
Livrare	pachet instalabil (installer) + instrucțiuni de rulare din sursă
6. OPȚIUNI DE ARHITECTURĂ DE EVALUAT (tu alegi și justifici, eu aprob)

Compară cel puțin aceste variante într-un tabel (criterii: efort pentru un singur dezvoltator, calitatea UI/animațiilor, integrarea cu Ollama și ML în Python, dimensiunea pachetului, performanță, ecosistem, ușurința de a explica într-o teză):

Varianta	Frontend	Backend/nucleu	Note de verificat
A	Tauri + React/TypeScript	sidecar Python (FastAPI)	ușor, UI modern, două runtime-uri
B	Electron + React/TypeScript	Python (FastAPI) local	ecosistem mare, pachet greu
C	PySide6 / PyQt	Python monolit	un singur limbaj, UI mai greu de făcut „modern"
D	.NET (Avalonia/WPF)	C# (ML.NET/ONNX)	dacă se preferă C#, integrare Ollama prin HTTP

Iulian cunoaște Python, C# și Java; preferința mea de pornire este un nucleu de detecție în Python (ecosistem ML) cu UI web modern în shell desktop, dar decizia o iei tu pe baza analizei. Propune și stocarea (probabil SQLite), mecanismul de comunicare UI-nucleu (HTTP local/WebSocket pentru streaming și animație), structura de directoare și strategia de testare.

7. INTERFAȚA - DIRECȚII DE DESIGN
Aspect modern, curat, minimalist; temă închisă și deschisă; tipografie lizibilă; spațiere generoasă; micro-animații discrete.
Navigare laterală: Chat · Laborator · Flux · Analytics · Modele și agenți · Setări.
Culori semantice pentru risc (verde/galben/roșu) cu accesibilitate (nu doar culoare: și iconițe/text).
Localizare: fișiere de traduceri (RO implicit, EN, eventual RU); fără texte hard-codate în componente.
Pentru animația fluxului: propune tehnologia (SVG/Canvas/biblioteci de animație) în arhitectură.
Înainte de implementare propune wireframe-uri ASCII pentru ecranele principale ca să le aprob.
8. PLAN DE ETAPE (propunere - îl rafinezi în Etapa 0)
Etapa	Conținut	Rezultat verificabil
0	Întrebări, analiza cerințelor, arhitectură, wireframe-uri, PROJECT_CONTEXT.md, plan detaliat	Documente de aprobat (fără cod)
1	Scheletul proiectului, mediu de dezvoltare, CI local, fereastra aplicației, conexiune la Ollama (listare modele)	Aplicația pornește și afișează modelele Ollama
2	Chat simplu cu un model Ollama (fără protecție), istoric în SQLite, streaming	Pot conversa cu un model local
3	Pipeline SPIA v1: S0 + S1 (reguli) + decizie + card explicativ în chat, comutator ON/OFF	Atacurile simple sunt blocate, explicația se vede
4	Laborator de testare: biblioteca de atacuri/legitime, rulare în lot, metrici	Raport cu recall/FPR/latență
5	Clasificator ușor S2 + antrenare/evaluare, ablation între straturi	Îmbunătățirea măsurată a recall-ului
6	Animația fluxului în timp real	Demonstrație vizuală a unui mesaj prin pipeline
7	Analytics + feedback (fals pozitiv/atac ratat)	Tablou de bord cu date reale
8	Conectori Gemini/OpenAI, stocare chei, mod „atac asupra agentului" cu canary tokens, filtru de ieșire S5	Același atac cu SPIA ON vs OFF pe agenți externi
9	Judecător LLM S3, injectare indirectă (documente/URL), politici	Acoperirea atacurilor indirecte
10	Finisare UI, onboarding, localizare, testare de uzabilitate (SUS), pachet instalabil, documentație	Versiune demonstrabilă pentru comisie

Fiecare etapă se încheie cu: demonstrație pas cu pas, teste care trec, PROJECT_CONTEXT.md actualizat și un scurt raport în română (ce s-a făcut, decizii, riscuri, ce urmează).

9. REGULI PENTRU COD ȘI REPO
Structură propusă (o adaptezi la arhitectura aleasă):
spia/
├── PROJECT_CONTEXT.md        # memoria proiectului (actualizat la fiecare etapă)
├── docs/
│   ├── ARCHITECTURE.md       # arhitectura + justificări + diagrame
│   ├── specs/                # SRS, raport Tema 1, diagrame (le pun eu aici)
│   └── decisions/            # ADR-uri: o decizie importantă = un fișier scurt
├── core/                     # pipeline de detecție (independent de UI)
├── app/                      # interfața desktop
├── datasets/                 # atacuri + prompturi legitime (cu surse și licențe)
├── tests/
└── scripts/
Pipeline-ul de detecție nu depinde de UI și are API intern clar.
Fără secrete în repo; .env.example pentru configurări.
Teste obligatorii pentru fiecare detector și pentru motorul de decizie; evaluare reproductibilă.
Fiecare funcționalitate livrată vine cu instrucțiuni scurte de verificare manuală.
Nu adăuga dependențe grele fără justificare (dimensiune, licență, întreținere).
Respectă licențele seturilor de date și ale modelelor; menționează sursele.
10. PRIMA TA SARCINĂ ACUM (Etapa 0 - fără cod)

Fă exact aceștia pași, în ordine, și oprește-te la final:

Citește integral acest prompt și orice fișier din docs/specs/ (dacă există). Spune-mi pe scurt, în română, cum ai înțeles proiectul (maximum 15 rânduri), ca să verific că ne înțelegem.
Pune-mi întrebările de clarificare, grupate, fiecare cu recomandare implicită. Minimum de acoperit: sistemul de operare și hardware-ul meu (RAM, GPU - influențează modelele Ollama), limba UI, ce modele Ollama vreau să folosesc, dacă am deja cod sau prototip, dacă vreau instalator, cât timp am (data demonstrației/predării), ce agenți externi am chei API.
Creează PROJECT_CONTEXT.md (schelet cu secțiunile din regula 4) și docs/ARCHITECTURE.md cu: alternativele evaluate (tabel comparativ), alegerea recomandată și motivele, diagrame ASCII (componente, flux de date, pipeline), modelul de date inițial, contractele între module, riscurile și măsurile lor, strategia de testare și evaluare, planul de etape rafinat.
Propune wireframe-uri ASCII pentru cele 6 ecrane principale.
Încheie cu lista deciziilor pe care trebuie să le aprob și așteaptă răspunsul meu. Nu scrie cod de aplicație.

Începe acum.