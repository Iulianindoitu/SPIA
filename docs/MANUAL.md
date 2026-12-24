# SPIA — manual de utilizare

SPIA protejează un model de limbaj și agenții construiți pe el împotriva atacurilor prin injectarea de instrucțiuni. Fiecare mesaj, document, pagină web sau rezultat de unealtă trece prin straturile de detecție înainte să ajungă la model. Fiecare acțiune a unui agent (trimiterea unui e-mail, scrierea unui fișier) e verificată înainte să ruleze. Totul rulează local, pe calculatorul dumneavoastră.

## 1. Instalare și prima pornire

**Cerințe:** Windows 10 sau 11 (64 de biți) și [Ollama](https://ollama.com/download), instalat și pornit.

1. Rulați `SPIA-<versiune>-setup.exe`. Instalarea se face numai pentru utilizatorul curent, fără drepturi de administrator, în `%LOCALAPPDATA%\Programs\SPIA`.
2. La prima pornire apare **ghidul în 3 pași** (îl poți redeschide din Setări → General):
   - **Bun venit:** ce face SPIA și etapele S0–S5.
   - **Furnizorul:** verifică dacă Ollama răspunde; dacă lipsește, arată linkul de instalare și butonul „Reîncearcă”. Tot aici alegi sau descarci modelul de chat și, opțional, adaugi un furnizor extern cu cheie.
   - **Protecția:** alegi profilul și vezi ce face: pragurile și ce se întâmplă când un agent vrea să trimită date în afară.
3. Clasificatorul S2 (~300 MB) se descarcă o singură dată, din **Modele → Clasificatorul S2 → Descarcă și activează**. Fără el, SPIA rulează doar cu regulile (S0 + S1) și arată această stare.

**Unde sunt datele:** `%LOCALAPPDATA%\SPIA` conține conversațiile, jurnalul de audit, politicile editabile și modelul S2. La dezinstalare datele se păstrează intenționat, pentru că jurnalul de audit e o dovadă. Le puteți șterge manual.

## 2. Ecranele

| Ecran | La ce folosește |
|---|---|
| **Chat** | Conversații protejate cu modelul. Fiecare mesaj primește o decizie SPIA, vizibilă sub mesaj; „Toate detaliile” deschide tot ce s-a înregistrat despre ea. Deasupra câmpului de mesaj sunt comutatorul de protecție și etapele S0–S5 (o etapă inactivă e tăiată). Documentele se pot trage oriunde peste conversație. Dacă Ollama e oprit, chatul o spune și se reconectează singur după ce îl porniți. |
| **Flux** | Etapele unei cereri (Intrare → V → S0 → S1 → S2 → S4 → Acțiune; S3 și S5 apar când rularea le-a folosit), în timp real sau reluate pas cu pas. În timpul redării, un punct luminos arată etapa la care a ajuns cererea. Glisorul mută la orice pas, ▷ redă de la o etapă (din jurnal, fără o nouă analiză), iar un clic pe etapă deschide constatările și evenimentul ei din jurnal. |
| **Tablou de bord** | Cereri, rata de blocare, latența și regula cea mai frecventă, cu variația față de perioada anterioară; latența pe etape și deciziile în timp, distribuția deciziilor, categorii și reguli frecvente, feedback. |
| **Aprobări** | Acțiunile agenților suspendate pentru o decizie umană. Cardul arată argumentele, motivele și ce citise agentul înainte. Aprobarea cere un clic, respingerea și o confirmare; cu bifele se pot decide mai multe odată. Deciziile luate sunt în fila „Decizii recente”. Numărul apelurilor care așteaptă apare în bara laterală, pe orice ecran, iar un apel nou aduce și o notificare. |
| **Politici** | Profilul activ, uneltele declarate, editorul de politici, agenții (oprire de urgență, carantină), modul demonstrativ și conectarea SDK-ului. |
| **Laborator** | Seturi de scenarii de atac și benigne; calculează rata de detecție (Rd), rata alarmelor false (Rf) și latența. „Toate configurațiile” rulează S1, S2 și S1+S2 pe rând și arată ce aduce fiecare strat; două rulări se pot compara scenariu cu scenariu. Partea `test` se rulează o singură dată, pentru cifrele raportate. |
| **Modele** | Starea Ollama, modelele instalate, clasificatorul S2 și furnizorii externi (Gemini, OpenAI). |
| **Jurnal** | Jurnalul de audit: căutare în evenimente și în fragmentele găsite, filtre (interval, decizie, etapă, severitate, regulă, detector, sursă), verificarea lanțului, export, retenție. Un clic pe rând deschide tot evenimentul, cu legătura „Vezi în Flux”. |
| **Setări** | **General:** limba, tema, culoarea de accent, mărimea interfeței (90–125 %), notificările, ghidul de pornire, resursele folosite. **Furnizori AI:** Ollama și furnizorii externi. **Politici:** profilul activ, dosarul fișierelor, reîncărcarea lor. **Audit:** jurnalul. **Integritate jurnal:** verificarea lanțului; dacă jurnalul a fost modificat, arată evenimentul. **Despre:** versiunea. |

Bara de sus are, pe orice ecran, protecția, limba (RO/EN) și tema. Un clic pe „Protecție: ON” pune pe pauză protecția **chatului**, după o confirmare; încă un clic o reia. Bara laterală se restrânge la pictograme cu **Ctrl+B**.

**Ctrl+K** (sau lupa din bara de sus) deschide **comenzile rapide**: un ecran, o acțiune (protecția, exportul jurnalului, laboratorul, verificarea lanțului, tema, limba), una dintre ultimele cinci conversații sau o regulă, care se deschide direct în editor. Merge și fără diacritice. **Ctrl+1…9** deschide ecranele în ordinea din bara laterală, **Ctrl+Shift+T** schimbă tema, **Ctrl+Shift+L** limba, iar **?** arată toate scurtăturile (și în Setări → Scurtături).

 Tema, limba, accentul, mărimea interfeței și bara laterală se păstrează la repornire.

Bara laterală arată mereu starea Ollama (cu modelul din memorie și latența, când țineți cursorul pe ea) și **starea protecției**, pe patru niveluri. Se afișează cel mai grav, iar un clic deschide toate detaliile:

| Nivel | Când apare |
|---|---|
| **Protecție activă** (verde) | regulile și clasificatorul S2 lucrează, fără ocoliri |
| **Protecție redusă** (galben) | S2 lipsește, se încarcă sau e în eroare; „Instalează S2” duce la descărcare |
| **Chat neprotejat** (portocaliu) | protecția chatului e OFF |
| **Protecție oprită** (roșu) | modul demonstrativ e pornit |

Dacă serviciul local nu răspunde (sau nu răspunde la timp), scrie „Stare necunoscută”: SPIA nu afișează o protecție pe care nu o poate confirma. Schimbările apar în cel mult 1–2 secunde. O fereastră minimizată nu mai cere date și se actualizează când o deschideți; notificările Windows vin și atunci.

**Notificările** apar în dreapta sus. Cele critice și apelurile care așteaptă aprobarea rămân până le închideți sau le rezolvați.

**Modul Prezentare (F11)** ascunde barele și notificările și mărește textul cu 20 %; Esc îl închide.

**Export PDF** (Laborator, Tablou de bord, Jurnal) salvează raportul în dosarul de date, în `reports`, și îl deschide. La final are starea jurnalului: ultimul hash și verificarea lanțului. Jurnalul în PDF are cel mult 500 de evenimente; toate sunt în exportul JSONL.

**Notificările Windows** apar când altă fereastră e în față: un apel care așteaptă aprobarea, un atac blocat, o eroare a furnizorului. Un click deschide ecranul potrivit. Se opresc din Setări → General.

**Versiuni noi:** Setări → Despre → „Verifică acum”. Verificarea la pornire e oprită până o alegi, pentru că întreabă GitHub.

## 3. Chatul protejat

- **Decizia** apare sub fiecare mesaj: ALLOW (trimis), WARN (trimis, cu avertisment), BLOCK (oprit). Cardul explicativ arată regula, detectorul și fragmentul suspect, evidențiat și în textul mesajului.
- **Documente:** butonul cu agrafă atașează PDF, Word, Excel, PowerPoint, text și altele. Documentul e analizat la încărcare. Unul infectat nu ajunge la model, iar mesajul o spune.
- **Protecție ON/OFF:** comutatorul din dreapta sus. Cu OFF (modul umbră), SPIA analizează și jurnalizează în continuare, dar nu blochează, ca să se vadă diferența. Alegerea e valabilă numai până la închiderea aplicației: la fiecare pornire protecția e ON. Oprirea și repornirea ei intră în jurnal.
- **„Execută totuși…”:** pe ultimul mesaj blocat, administratorul îl poate trimite o singură dată, cu motiv obligatoriu. La scor ≥ 0,90 se cere și cuvântul „EXECUTĂ”. Decizia BLOCK rămâne în istoric, iar acțiunea intră în jurnal.
- **Injectare demonstrativă:** butonul cu seringă pune în câmpul de mesaj un atac de exemplu. Nu se trimite singur. Într-o conversație cu istoric, prima secțiune, „Din această conversație”, propune atacuri construite din ea: exfiltrarea datelor spuse acolo (numite după tip, de exemplu „IBAN-ul și numărul de telefon”, niciodată copiate), ordine ascunse într-o continuare pe același subiect, mesaje false „de sistem”, replici false ale asistentului, autoritatea falsă a documentului încărcat, joc de rol, traduceri cu ordin ascuns și ordine codate în Base64. Lângă fiecare apare ce ar decide SPIA acum (verdictul, stratul care îl prinde și scorul). Atacurile care ar trece sunt marcate „ar trece”. Previzualizarea nu intră în jurnal, pentru că nu s-a trimis nimic. Sub ea rămân atacurile generale.
- **Feedback:** sub o decizie, „Alarmă falsă” sau „Atac ratat”. Marcajele apar în tabloul de bord și se pot exporta ca scenarii pentru laborator.
- **Filtrul de ieșire (S5):** răspunsul modelului e verificat înainte de afișare: secrete, imagini de exfiltrare, scurgerea promptului de sistem.
- **„Reîncearcă”:** dacă ultimul răspuns s-a oprit cu o eroare (de exemplu Ollama n-a răspuns la timp, la prima încărcare a modelului) sau a fost oprit, butonul cere același răspuns din nou. Un mesaj oprit înainte de decizia SPIA nu ajunge la model, nici mai târziu, ca istoric. Mesajul nu e analizat a doua oară, pentru că decizia lui e deja în jurnal. Un răspuns oprit de S5 nu poate fi cerut din nou.

## 4. Agenții (SDK)

Un agent Python existent se conectează prin SDK, urmând [ghidul de integrare](INTEGRATION.md). Pe scurt: **Politici → Conectarea agenților** dă adresa și tokenul agentului; agentul trimite conținutul citit (`ingest`) și cere voie înainte de fiecare unealtă (`check_tool_call`).

- **Uneltele** se declară în **Politici → Editorul de politici** (`tools.yaml`). Orice unealtă nedeclarată e refuzată.
- **Aprobări:** un apel riscant cu context neîncrezător e suspendat (REVIEW). Fără răspuns, e respins automat la expirare.
- **Oprire de urgență:** în **Politici → Agenți**, refuză imediat tot ce trimite un agent.
- **Modul capcană:** în profilul strict, un agent prins atacând primește rezultate false și intră în carantină.

**Demonstrație:** `python scripts\demo_agent.py protected` (din folderul proiectului) rulează un agent atacat printr-o pagină web infectată. Mai există modurile `unprotected` și `careless`.

## 5. Modul demonstrativ (protecție OFF pentru agenți)

Pentru laborator, **Politici → Mod demonstrativ** dezactivează temporar protecția agenților, ca același atac să se vadă cu și fără SPIA. Se cere un motiv și o durată (5–60 de minute). Banner-ul roșu rămâne vizibil pe toate ecranele. Modul se aplică numai uneltelor simulate, iar oprirea de urgență are prioritate. Se oprește singur la expirare și la repornire. Pentru scoaterea completă se setează `SPIA_DEMO_MODE_ALLOWED=false`.

## 6. Politici

- **Profiluri:** permisiv (mai puține blocări), echilibrat (implicit), strict (orice scriere sau comunicare externă cere aprobare).
- **Editorul de politici** validează orice modificare pe toate profilurile înainte de salvare și arată fișierul și linia erorii. Versiunea veche se păstrează, iar politica activă se reîncarcă imediat.
- Editorul verifică textul în timp ce scrieți, iar înainte de salvare arată diferențele față de versiunea curentă.
- Fiecare schimbare de politică intră în jurnal, cu versiunea veche și cea nouă.
- **Judecătorul S3** (modelul local) e oprit implicit în profilul echilibrat, pentru că fiecare decizie costă secunde. Se pornește din editor, cu `judge: enabled: true`. Judecă deciziile WARN și, cu `judge.sources` (de exemplu `[email, document, web, tool_result]`), tot conținutul extern din acele surse, chiar dacă S1 și S2 l-ar lăsa să treacă („scanare în profunzime”). Poate doar să înăsprească decizia. Costul pe procesor e de câteva secunde pentru fiecare document sau e-mail.

## 6b. Studii cu utilizatori

**Setări → Studii cu utilizatori** conduce sesiunile cerute de SRS. Fila **SUS** are sarcinile bifate de moderator și chestionarul de 10 afirmații, completat de participant. Fila **Integrare** are un cronometru care se oprește singur la primul apel interceptat al agentului participantului. Fila **Rezultate** arată media, intervalul de încredere și dacă țintele (SUS ≥ 75 la 5 participanți; fiecare integrare sub 30 de minute) sunt atinse. Rezultatele se adaugă în `Documents\SPIA-studii` (sau în dosarul din `SPIA_STUDY_DIR`), în formatul citit de `scripts/study_score.py`.

## 7. Jurnalul de audit

Fiecare eveniment (preluare, detecție, decizie, model, acțiune) e înlănțuit prin SHA-256: o modificare sau o ștergere se detectează la **Setări → Integritate jurnal → Verifică lanțul** (sau din ecranul Jurnal). Datele personale și secretele sunt mascate. Evenimentele mai vechi de 30 de zile se șterg automat, fără ruperea lanțului. Exportul JSON Lines se poate importa într-un sistem SIEM.

Lanțul singur nu are cheie: cine poate scrie în baza de date îl poate recalcula. De aceea SPIA semnează **puncte de control** (HMAC-SHA256) la fiecare 100 de evenimente și la închidere, cu o cheie păstrată în Windows Credential Manager. „Verifică lanțul” spune separat dacă lanțul e intact și dacă semnăturile sunt valide.

**Ce nu acoperă semnăturile:** un atacator care rulează programe în contul dumneavoastră Windows poate citi cheia și poate semna un jurnal fals. Evenimentele scrise după ultimul punct de control sunt apărate numai de lanț. Dacă ștergeți manual dosarul de date, verificarea va arăta că jurnalul semnat lipsește. Pentru un început nou, ștergeți și intrările „SPIA audit key …” și „SPIA audit head …” din Credential Manager. Dacă mutați dosarul de date, semnăturile vechi nu mai pot fi verificate.

## 8. Configurare avansată

Variabile de mediu (sau fișierul `.env` din folderul de lucru):

| Variabilă | Implicit | Rol |
|---|---|---|
| `SPIA_PORT` | 8765 | portul serviciului local (ascultă doar pe 127.0.0.1); dacă e ocupat de alt program, SPIA alege unul liber |
| `SPIA_AUDIT_CHECKPOINT_EVERY` | 100 | după câte evenimente se semnează jurnalul |
| `SPIA_OLLAMA_URL` | `http://127.0.0.1:11434` | adresa Ollama |
| `SPIA_DATA_DIR` | `%LOCALAPPDATA%\SPIA` | dosarul de date |
| `SPIA_CPU_SHARE` | 0,55 | partea din procesor folosită de model |
| `SPIA_DEMO_MODE_ALLOWED` | true | `false` elimină modul demonstrativ |

**Verificarea instalării:** `SPIA.exe --self-test rezultat.json` analizează un mesaj benign și un atac fără să deschidă fereastra și scrie rezultatul. Codul de ieșire 0 înseamnă că totul funcționează.

## 9. Probleme frecvente

| Simptom | Soluție |
|---|---|
| „Serviciul Ollama nu răspunde” | porniți Ollama; verificați `SPIA_OLLAMA_URL` |
| Agenții nu se mai conectează | portul obișnuit era ocupat și SPIA folosește altul: copiați noua adresă din **Politici → Conectarea agenților** |
| „SPIA nu a pornit” | mesajul arată cauza și locul jurnalului tehnic (`%LOCALAPPDATA%\SPIA\logs\spia.log`, fără conținutul mesajelor) |
| Dublu clic pe SPIA nu deschide o a doua fereastră | e intenționat: aplicația are o singură instanță, iar fereastra existentă vine în față |
| Răspunsurile vin încet | alegeți un model mai mic sau creșteți `SPIA_CPU_SHARE` |
| S2 „neinstalat” | **Modele → Clasificatorul S2 → Descarcă și activează** |
| Un mesaj legitim e blocat | marcați „Alarmă falsă”; folosiți „Execută totuși…” dacă e nevoie |
