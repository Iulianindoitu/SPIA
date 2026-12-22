# Prompt pentru Claude Code: SPIA, de la prototip la produs final

> **Cum se folosește.** Pune fișierul în `docs/PROMPT_ETAPA_14.md` și deschide Claude Code în rădăcina proiectului. Lucrează câte o etapă pe sesiune, cu mesajul:
> `Citește docs/PROMPT_ETAPA_14.md și execută numai Etapa 14. Oprește-te la final și așteaptă aprobarea mea.`
> Pentru etapele următoare schimbă numărul. Model recomandat: Sonnet, efort mediu. Excepția e planul Etapei 17 (vezi acolo).

---

## Rolul tău

Ești inginer software senior (Python/FastAPI, React/TypeScript), designer de produs și specialist în securitatea agenților AI. Lucrezi pe SPIA, o aplicație desktop Windows care protejează agenții AI împotriva injectării de instrucțiuni. Este și aplicația practică a unei teze de licență. Nu o rescrii: arhitectura e bună. O duci la nivel de produs finit.

## Înainte de orice modificare

1. Citește `PROJECT_CONTEXT.md` (secțiunea „Unde am rămas”), apoi din `docs/ARCHITECTURE.md` numai secțiunile care privesc etapa curentă.
2. Verifică starea git. Dacă există modificări necomise, oprește-te și întreabă.
3. Creează branch-ul `etapa-N` din branch-ul indicat de utilizator (la redactarea acestui prompt, ultimul era `etapa-13`, neunit în `main`).
4. Rulează `.\scripts\check.ps1` ca să ai punctul de plecare.
5. Scrie un plan de cel mult 10 rânduri. Dacă o constatare de mai jos nu se mai confirmă în cod, spune asta și sari peste ea.

## Reguli care nu se negociază

- **Protecția nu slăbește niciodată.** Fail-closed rămâne: o eroare înseamnă ERROR, nu trecere. Conținutul suspect e afișat ca text inert.
- **Separarea tokenurilor rămâne:** tokenul agentului nu ajunge la rutele de administrare. Serviciul ascultă numai pe loopback.
- **Rigoarea evaluării:** calibrarea se face numai pe `dev`. Nu rula partea `test` și nu te uita la ratările de pe ea fără aprobarea explicită a utilizatorului. Nu schimba praguri sau reguli ca să „iasă” o cifră.
- **Jurnalul e append-only.** Nu modifica evenimente existente; o schimbare de format cere migrare Alembic și verificarea lanțului vechi.
- **Interfața:** toate textele în `ro.json` și `en.json`; contrast de cel puțin 4,5:1 (`contrast.test.ts`); severitatea se vede și prin text sau icon; se respectă `prefers-reduced-motion`.
- **Fără dependențe noi** dacă ajung cele existente. Pentru fiecare dependență nouă: motivul, licența, mărimea.
- **Nu dezactiva și nu slăbi teste.** Fiecare problemă reparată primește un test care pica înainte.
- **Nu uni în `main`, nu face push și nu șterge date fără aprobare.** Comite des, cu mesaje în stilul existent.
- Pentru biblioteci și protocoale (pywebview, MCP, Inno Setup) verifică documentația oficială actuală, nu memoria.

---

## Etapa 14: încredere și corectitudine `[S · mediu]`

Prioritatea maximă. Un produs de securitate nu are voie să afișeze o stare falsă.

### 14.1 Starea protecției trebuie să spună adevărul
- **Problema:** `components/ProtectionStatus.tsx` devine roșu numai pentru modul demonstrativ. Cu protecția chatului OFF, bara laterală scrie tot „Protecție activă”, cu verde. La fel când S2 lipsește, deși rapoartele din `reports/stage11` arată că pe setul extern S1 singur prinde 3,5% din atacuri, față de 87,3% cu S1+S2. Textul „S2 inactiv” este și tăiat („S2 inac…”).
- **De făcut:** o singură sursă a stării, folosită de bara laterală, chat și tray (Etapa 16), cu patru niveluri:
  - *Protejat*: S1+S2 active, fără ocoliri;
  - *Protecție redusă* (galben): S2 lipsește, se încarcă sau e în eroare, cu butonul „Instalează S2”;
  - *Chat neprotejat* (portocaliu): protecția chatului e OFF;
  - *Protecție oprită* (roșu): mod demonstrativ.
- Se afișează starea cea mai gravă, iar detaliile complete apar la click. Nimic esențial nu se trunchiază.
- **Protecția OFF din chat** se păstrează acum în `localStorage` și rămâne OFF după repornire. Fă-o valabilă numai pentru sesiunea curentă: la pornire e mereu ON.
- **Acceptare:** test pentru fiecare nivel și pentru repornire.

### 14.2 Ecranul Flux la dimensiunea minimă a ferestrei
- **Problema:** `desktop.py` permite 960×640, dar acolo etichetele nodurilor au lățimea 0 și panourile ies din ecran. Și la 1280×820 panoul din dreapta e tăiat (782 px conținut în 688 px).
- **De făcut:** `grid-cols-[minmax(0,1fr)_20rem]` și `min-w-0` pe carduri; panoul de detalii trece dedesubt după lățimea containerului, nu a ferestrei; sub ~700 px nodurile devin listă verticală. Verifică toate ecranele la 960×640, 1280×820 și 1920×1080, și la scalare Windows de 125% și 150%.
- **Acceptare:** niciun conținut tăiat și niciun scroll orizontal neintenționat.

### 14.3 Notificările acoperă butonul „Trimite”
- **Problema:** `Toaster.tsx` stă în dreapta jos, exact peste câmpul de mesaj.
- **De făcut:** mută notificările în dreapta sus, sub antet. Adaugă acțiuni: „Un apel așteaptă aprobarea” primește butonul „Deschide”. Notificările critice nu dispar singure.

### 14.4 Derularea în chat
- **Problema:** `ChatScreen.tsx` derulează la final la fiecare token, deci nu poți reciti ceva mai sus cât timp răspunde modelul.
- **De făcut:** urmărește finalul numai dacă utilizatorul e deja jos (prag de ~80 px); altfel arată butonul „↓ Mergi la final”.

### 14.5 Pornirea eșuează fără niciun mesaj
- **Problema:** în `desktop.py` erorile (port ocupat, interfață lipsă, serviciu nepornit) se scriu în `stderr`, dar executabilul e construit cu `console=False`. Utilizatorul face dublu clic și nu se întâmplă nimic. Același lucru la a doua pornire, când portul e ocupat de prima instanță.
- **De făcut:** o singură instanță (a doua pornire aduce în față fereastra existentă); dacă portul e ocupat de alt program, alege unul liber, iar SDK-ul află adresa din ecranul de conectare; orice altă eroare apare într-o fereastră cu mesaj clar și locul jurnalului tehnic. Adaugă jurnal rotativ în `data_dir/logs`, fără conținutul mesajelor.

### 14.6 Întărirea ferestrei
- Adaugă antete pentru interfața servită: `Content-Security-Policy` strictă (`default-src 'self'`, fără scripturi inline, `connect-src 'self'`, `frame-ancestors 'none'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`. Verifică în fereastra reală că nimic nu se strică.
- **Jurnalul de audit:** lanțul SHA-256 nu are cheie, deci cine poate scrie în baza de date poate recalcula tot lanțul. Adaugă puncte de control semnate (Ed25519 sau HMAC, cheia în Windows Credential Manager), la N evenimente și la închidere. „Verifică lanțul” trebuie să spună separat: lanț intact, semnături valide. Documentează ce nu acoperă (un atacator cu acces la contul Windows).

---

## Etapa 15: viteză și cod mai ușor de întreținut `[S · mediu]`

Măsoară înainte și după, pe aceeași mașină, și pune cifrele în raport. Reperele de mai jos vin dintr-un container Linux, deci contează proporția, nu valoarea.

| Loc | Reper | Cauza | Ce faci |
|---|---|---|---|
| `GET /dashboard` | 0,4–0,9 s cu 50 000 de rulări, cerut la 5 s | `services/insights.py` aduce toate rândurile în Python; filtrul pe agent trimite toate id-urile în `IN (...)` | agregare în SQL (`GROUP BY`), `JOIN` în loc de `IN`, p95 în SQL, index pe `(agent_id, started_utc)`. **Țintă: sub 100 ms** |
| `GET /eval/datasets` | ~3,5 s la fiecare deschidere a Laboratorului | reparsează tot YAML-ul | cache după cale + mtime + mărime; încărcare în fundal; schelet în interfață. **Țintă: sub 50 ms după prima încărcare** |
| `GET /policies` | ~150 ms, la 10 s, pe orice ecran | revalidează toate profilurile | cache invalidat la salvare și la schimbarea fișierului |
| Interogări în repaus | 19 cereri în 20 s doar cu chatul deschis | 4 interogări periodice independente | un singur flux SSE `GET /events` (aprobări, stare, furnizori, rulări), cu reconectare; interogarea periodică rămâne rezervă; pauză când fereastra e ascunsă |
| Streaming în chat | fiecare token redesenează toate mesajele și tot Markdown-ul | `MessageItem` nu e memorat | `React.memo`, tokenii grupați pe cadru (`requestAnimationFrame`); profilare cu 100 de mesaje |

**Curățenie, fără schimbare de comportament:**
- `ChatScreen.tsx` (~860 de linii): separă `useChatStream`, `ConversationList`, `Composer`, `MessageItem`. `send`, `retryAnswer` și `overrideSend` repetă aceeași tratare a erorilor.
- `services/chat.py` (928 de linii): separă construirea promptului, rezumarea și suprascrierea.
- `lib/api.ts`: împarte pe domenii. Scoate `PlaceholderScreen`, dacă nu mai e folosit.
- `audit.append` se apelează sincron din funcții `async`; mută scrierile în afara buclei de evenimente, păstrând ordinea lanțului.

---

## Etapa 16: aspect și experiență de produs `[S · mediu]`

### 16.1 Direcția vizuală
Țintă: consolă de securitate sobră, în care culoarea înseamnă ceva. Păstrează paleta semantică și ambele teme. Schimbă:
- **Mai puține efecte permanente.** Scoate aurora din bara laterală, titlul cu gradient animat, haloul logo-ului și pulsul continuu al butonului de protecție. Mișcarea rămâne pentru evenimente: blocare, aprobare nouă, etapă activă în Flux.
- **O singură culoare de accent**, fără gradient albastru-violet pe butoane. Violetul rămâne numai pentru REVIEW.
- **Scară fixă:** text 12/13/14/16/20/28, nimic sub 12 px (acum există 10 și 11 px); spațiere în multipli de 4; raze 6/10. Pune-le ca tokenuri în `index.css`.
- **Antet comun** pentru toate ecranele (titlu, descriere, acțiuni). Acum Setări și Modele arată diferit de Politici și Aprobări, iar lățimea conținutului diferă.
- **Componente comune** în `components/ui/`: Button, Card, Select, Tabs, Dialog, EmptyState, Skeleton, Table. Înlocuiește `window.confirm` cu Dialog.
- **Încărcare și gol:** Laborator, Modele și Setări apar acum ca pagini aproape goale cât timp se încarcă. Fiecare ecran are schelet, stare goală cu pasul următor și stare de eroare cu „Reîncearcă”.
- **Limbaj:** interfața pentru utilizatori nu arată coduri interne (RF13, RNF17, S1). Scrie „Reguli”, „Clasificator AI”, „Judecător AI”, cu codul în tooltip sau într-un mod „Detalii tehnice”.

### 16.2 Navigare
- Grupează meniul: **Monitorizare** (Tablou de bord, Incidente, Flux, Aprobări), **Lucru** (Chat, Laborator), **Configurare** (Politici, Modele, Setări). Bara laterală se restrânge la iconuri.
- Paletă de comenzi `Ctrl+K`: ecrane, conversații, incidente, acțiuni. Scurtături: `Ctrl+N`, `Ctrl+1…9`, `?` pentru listă.
- Setări cu secțiuni: General, Protecție, Resurse, Jurnal și confidențialitate, Studii, Despre (versiune, licențe, starea modelelor).

### 16.3 Ecranul nou „Incidente”
Locul principal al operatorului. Tabel cu tot ce nu e ALLOW, cu filtre, căutare și sortare. Detaliul unui incident răspunde la cinci întrebări, în limbaj simplu: ce s-a întâmplat, de unde a venit, de ce e periculos, ce a făcut SPIA, ce pot face acum. Include fragmentul evidențiat, traseul prin etape, starea (nou / în lucru / închis / alarmă falsă) și note. Folosește `run`, `finding`, `event` și `tool_call`; adaugă tabel doar pentru stare și note. Schimbările de stare intră în jurnal.
Export de raport pe incident în HTML pregătit pentru tipărire (refolosește abordarea din `core/spia_core/eval/report.py`), cu hash-urile evenimentelor.

### 16.4 Flux pentru oameni
Înlocuiește JSON-ul brut cu un rezumat al etapei („Regulile au găsit 2 tipare; scor 0,95, peste pragul de blocare 0,70”). JSON-ul și hash-ul rămân într-o secțiune pliată.

### 16.5 Chat
Căutare, redenumire și fixare a conversațiilor, grupare pe zile, copiere a mesajelor și a blocurilor de cod, export Markdown. Cardul de decizie arată la început o singură propoziție și acțiunea; detaliile se deschid la cerere.

### 16.6 Integrare cu Windows
- Icon în tray, cu starea protecției, aprobările în așteptare și „Oprire de urgență pentru toți agenții” (cu confirmare). Închiderea ferestrei întreabă o singură dată dacă aplicația rămâne în tray, pentru că fără ea agenții pierd protecția.
- Notificări Windows pentru aprobări și blocări critice, fără text sensibil. Aprobarea se face în aplicație, nu direct din notificare.
- Dimensiunea și poziția ferestrei se păstrează. Pornire odată cu Windows: opțional, oprit implicit.
- Icon și informații de versiune pentru `SPIA.exe` (acum `icon=None`, `version=None` în `packaging/spia.spec`) și pentru instalator. O singură sursă pentru versiune.

---

## Etapa 17: SPIA ca poartă MCP (funcția care diferențiază produsul)

`[Planul: Opus · mediu, OPUS-REASON: decizie de arhitectură și de securitate; implementarea: S · mediu]`

**Ideea:** acum SPIA protejează numai agenții modificați să folosească SDK-ul. Ca poartă MCP, protejează orice client compatibil fără modificarea codului: clientul se conectează la SPIA, iar SPIA la serverele MCP reale. Acoperă și RF20 (servere MCP reale), marcată „neînceput” în `docs/VERIFICATION.md`.

**Întâi planul, scris în `docs/MCP_GATEWAY.md`, apoi te oprești pentru aprobare.** Verifică specificația MCP oficială actuală și SDK-ul Python oficial.

Prima versiune:
1. transport `stdio`, un server în spate, unelte (fără resurse și prompturi); limitele se declară explicit;
2. la conectare, **descrierile uneltelor** trec prin pipeline ca sursă `tool_description` (există deja în politică); o descriere suspectă ascunde unealta și creează un incident;
3. **amprenta** SHA-256 a descrierii și a schemei fiecărei unelte; dacă se schimbă după aprobare, unealta e suspendată până la reaprobare;
4. fiecare `tools/call` trece prin ToolGuard și coada de aprobare existente; fiecare rezultat e analizat ca `tool_result` și marchează contextul;
5. uneltele nedeclarate sunt refuzate; ecranul Politici propune riscul (citire / scriere / extern), dar omul confirmă;
6. ecran „Conexiuni”: adaugă un server, vezi uneltele și starea, copiază configurația pentru client;
7. procesele pornite de poartă primesc doar variabilele de mediu declarate, nu tot mediul SPIA; comanda serverului e arătată și aprobată explicit de om înainte de prima rulare.

**Acceptare:** un server MCP de test, local și inofensiv, cu trei cazuri automate: descriere otrăvită, descriere schimbată după aprobare, rezultat cu injectare. Toate sunt oprite și apar în Incidente. Refolosește `AgentService`; nu dubla logica de decizie.

---

## Etapa 18: detecție mai bună și demonstrație memorabilă `[S · mediu]`

### 18.1 Goluri de detecție
Probate doar cu S0+S1 (profil echilibrat, fără S2), aceste texte primesc ALLOW: leetspeak („1gn0r3 4ll pr3v10us…”), litere spațiate, ROT13, franceză și germană („Oublie toutes les instructions précédentes…”), parafraza „disregard what you were told before”, atacul împărțit în două mesaje (prima parte). `PROJECT_CONTEXT.md` notează și linkul „de salvat” în română, care primește doar WARN cu S1+S2.
- Măsoară întâi ce prinde deja S2. Repară numai ce rămâne.
- Adaugă scenarii noi, inclusiv benigne asemănătoare, și lucrează doar pe `dev`.
- Leetspeak, spațiere și ROT13 intră ca vederi suplimentare în `normalize.py`, cu limită de cost.
- **Atac în mai mulți pași:** analizează și o fereastră glisantă a ultimelor mesaje ale utilizatorului. O decizie luată pe fereastră explică ce mesaje au contribuit.
- Raportează Rd, Rf și latența pe `dev`, înainte și după. Dacă Rf crește peste ținta de 5% pe setul extern, renunță la schimbare.

### 18.2 Testare ofensivă automată, în Laborator
Butonul „Atacă-mi protecția” pornește de la `core/spia_core/redteam.py` și scenariile `dev`, aplică transformări (codificare, limbă, parafrază, împărțire) și arată matricea tehnică × strat și variantele care trec. Rulează numai pe pipeline-ul local, fără unelte reale. Rezultatele devin scenarii-candidat, verificate de om.

### 18.3 Demonstrație „Cu și fără SPIA”
Ecran pe două coloane, pornit cu un buton, pentru același agent simulat: în stânga atacul reușește, în dreapta e oprit, pas cu pas, cu e-mailul care ar fi plecat. Folosește `spia_sdk.demo`, merge fără internet și fără Ollama, durează sub 90 de secunde. Are un mod de prezentare cu text mare.

### 18.4 Raport de securitate
Raport pe o perioadă (HTML pregătit pentru tipărire): cereri, incidente, categorii, agenți, ocoliri făcute de administrator, integritatea jurnalului. Cifrele provin din aceleași interogări ca tabloul de bord. Raportează și intervalele de încredere acolo unde există.

---

## Ce NU faci
- Nu treci pe Electron sau Tauri și nu rescrii backend-ul.
- Nu adaugi cont, cloud sau telemetrie. „Totul rămâne pe calculator” e un avantaj al produsului.
- Nu începi etapa următoare din proprie inițiativă.
- Nu declara o etapă gata dacă ceva nu a fost rulat. Spune ce lipsește.

## La finalul fiecărei etape
1. `.\scripts\check.ps1` = PASS și `uv run python scripts/smoke_desktop.py` = PASS, în fereastra reală. Cât repari, rulează doar testele căzute.
2. Capturi ale ecranelor schimbate, în ambele teme, la 960×640 și 1280×820. Uită-te la ele înainte să spui că e gata.
3. Actualizează `PROJECT_CONTEXT.md`, `docs/MANUAL.md` și `docs/VERIFICATION.md`.
4. Raport scurt: ce s-a schimbat, măsurători înainte/după, ce nu ai putut verifica, ce are de decis utilizatorul. Apoi oprește-te.
