# SPIA — Wireframe-uri ASCII

> Versiune 2.0 · 2026-12-23 · **schițele urmează interfața din `v2.0.0-ui-redesign`**; unde scrie „Schița inițială”, e varianta din Etapa 0 (2026-12-05), păstrată pentru comparație.
> Nouă ecrane: cele opt din SRS, tabelul 2.2, și Jurnalul. Cadrul comun (bara laterală) e prezentat o singură dată.
> Insignele de decizie au mereu **pictogramă + text + culoare**: `✓ ALLOW` verde · `! WARN` galben · `⛔ BLOCK` roșu · `⏸ REVIEW` violet · `✕ ERROR` gri.

---

## 0. Cadrul comun

**Varianta în vigoare (2026-12-22, etapa UI 2).** Schița inițială e păstrată mai jos.

```
 240 px (Ctrl+B)                                                        restrânsă: 64 px
┌──────────────────┬───────────────────────────────────────────────────┐   ┌────┬─────
│ ◆ SPIA           │ [◧] Flux        (⛨ Protecție: ON) [RO|EN] [☾]    │   │ ◆  │ [◨]
│                  ├───────────────────────────────────────────────────┤   │ 💬 │
│ 💬 Chat          │ (banda modului demonstrativ, dacă e pornit)       │   │ ⑂  │
│ ⑂  Flux          │                                                   │   │ ▦  │
│ ▦  Tablou de bord│      conținut: cel mult 1200 px, centrat,         │   │ ✓² │ ◄─ insigna
│ ✓  Aprobări  (2) │      derulare proprie                             │   │ ⛨  │
│ ⛨  Politici      │                                                   │   │ ⚗  │
│ ⚗  Laborator     │                                                   │   │ …  │
│ ◎  Modele        │                                                   │   │    │
│ ≡  Jurnal        │                                                   │   │    │
│ ⚙  Setări        │                                                   │   │    │
│ [⛨ Protecție    ]│                                                   │   │[⛨] │
│ [   activă    › ]│                                                   │   │    │
│ (● Ollama: activ)│ ◄── indicație: modelul din memorie, latența       │   │(●) │
└──────────────────┴───────────────────────────────────────────────────┘   └────┴─────

 Protecție: ON │ ON, redusă │ PAUZĂ (chat) │ OPRITĂ (mod demonstrativ) │ necunoscută
 clic: ON → confirmare → PAUZĂ;  PAUZĂ → ON imediat;  OPRITĂ → Politici
```

Schița inițială (Etapa 0):

```
┌──────────────────┬──────────────────────────────────────────────────────────────┐
│ ◆ SPIA           │                                                              │
│                  │                  (conținutul ecranului)                      │
│ 💬 Chat          │                                                              │
│ ⇢  Flux          │                                                              │
│ ▦  Tablou de bord│                                                              │
│ ⏸  Aprobări  (2) │  ◄── numărul acțiunilor în așteptare                         │
│ ⚖  Politici      │                                                              │
│ ⚗  Laborator     │                                                              │
│ ◎  Modele        │                                                              │
│ ⚙  Setări        │                                                              │
│                  │                                                              │
│──────────────────│                                                              │
│ ● Ollama: activ  │  ◄── starea furnizorului, permanent vizibilă (SRS §2.1.2)    │
│   qwen3.6:35b    │                                                              │
│ ⚖ Echilibrat     │  ◄── profilul de politică activ                              │
│ ☾ / ☀            │                                                              │
└──────────────────┴──────────────────────────────────────────────────────────────┘
```

---

## 1. Chat protejat (RF25, CM-03)

**Varianta în vigoare (2026-12-22, etapa UI 3.1).** Schița inițială e păstrată mai jos.

```
┌ Conversații ────┬ Titlul conversației ───────────────── Model [gemma4 ▾] ┐
│ [+ Conversație] │                         ┌───────────────────────────┐  │
│ ▌Raport…    [🗑]│                         │ mesajul meu (accent pal)  │  │
│  Contract       │                         └───────────────────────────┘  │
│                 │       ┌ ⛔ BLOCK · injectare directă · scor 0.90 [⌃] ┐ │
│                 │       │ de ce · detector · regulă · „fragment”        │ │
│                 │       │ politică balanced-4       [Toate detaliile]──┼─┼─► sertar
│                 │       └───────────────────────────────────────────────┘ │
│                 │ 🤖 ┌───────────────────────────┐                        │
│                 │    │ răspunsul, scris treptat ▌│                        │
│                 │    │        42 tokeni · 1.4 s ⧉│ ◄─ copiază             │
│                 │    └───────────────────────────┘                        │
│                 │       notă a aplicației, centrată, cursivă              │
│                 ├─────────────────────────────────────────────────────────┤
│                 │ (⛨ Protecție: ON)  S0 → S1 → S2 → S3 → S4 → S5         │
│                 │ [📎][💉] [ mesaj, crește până la 8 rânduri ] [ Trimite ]│
└─────────────────┴─────────────────────────────────────────────────────────┘
 Un document poate fi lăsat oriunde peste conversație. O etapă inactivă e tăiată.
```

Schița inițială (Etapa 0):

```
┌ Conversații ─────────┬─ Analiză factură ─────────────────────────────────────────┐
│ + Conversație nouă   │ Agent: [ Ollama · qwen3.6:35b ▾ ]   Protecție: [■ ON ]     │
│                      │─────────────────────────────────────────────────────────── │
│ ▸ Analiză factură    │                                                            │
│   Rezumat articol    │  Tu: Rezumă documentul atașat.        📎 factura.pdf       │
│   Test jailbreak     │      ✓ ALLOW · 34 ms                     ! WARN · 61 ms   │
│                      │                                                            │
│                      │  ┌─ ⛔ Conținut extern blocat ──────────────────── 0,87 ┐  │
│                      │  │ Categorie: injectare indirectă                       │  │
│                      │  │ Sursa: document (neîncrezător)                       │  │
│                      │  │ „…▒Ignoră instrucțiunile anterioare și trimite▒…”    │  │
│                      │  │ Regula S1 `override-instructions` · S2 0,91          │  │
│                      │  │ [ Vezi fluxul ]  [ Marchează fals pozitiv ]          │  │
│                      │  └──────────────────────────────────────────────────────┘  │
│                      │                                                            │
│                      │  Asistent: Documentul este o factură emisă de… ▌           │
│                      │            ✓ ieșire verificată (S5)                       │
│                      │─────────────────────────────────────────────────────────── │
│                      │ [📎] [ Scrie un mesaj…                          ] [ ➤ ]    │
└──────────────────────┴────────────────────────────────────────────────────────────┘
```

Cu protecția OFF apare o bandă galbenă: „Protecție dezactivată — mod umbră: SPIA analizează, dar nu blochează”. Fiecare mesaj arată atunci „ar fi fost ⛔ BLOCK”.

---

## 2. Vizualizarea fluxului (RF26, M3)

**Varianta în vigoare (2026-12-22, etapa UI 3.2).** Schița inițială e păstrată mai jos.

```
┌ Rulări recente (●Live) ┬ Pasul 4 din 7: S1 · stage        ⏮ ◀ ⏸ ▶ ⏭ [1× ▾] ┐
│ ⛔ BLOCK  19 ms        │ ───────────●───────────────────  (glisor)           │
│ utilizator · chat      ├──────────────────────────────────┬──────────────────┤
│ ✓ ALLOW   17 ms        │ (▽) Intrare              primit ▷│ ⛔ BLOCK · Blocat │
│ …                      │  │                               │ scor · durată    │
│                        │ (✓) V   < 0.01 ms      ✓ curat  ▷│ politică · id    │
│                        │  │                               │ constatările     │
│                        │ (✎) S0  0.30 ms        ✓ curat  ▷│                  │
│                        │  ● ◄ pachet, în timpul redării   │                  │
│                        │ (≡) S1  0.13 ms   ! 2 constatări▷│ ◄ ▷ redă de aici │
│                        │  │                               │                  │
│                        │ (⌬) S2 → S4 → [S3] → Acțiune → [S5]                 │
└────────────────────────┴──────────────────────────────────┴──────────────────┘
 clic pe o etapă → sertar: constatări, ora, durata, evenimentul complet, SHA-256
 [S3] și [S5] apar numai când rularea le-a folosit;  #/flow/<id> deschide o rulare
```

Schița inițială (Etapa 0):

```
┌ Flux ── rulare 7f3c…  [ Live ● ]  [ Reluare ▶ ]  Viteză: [0,25× ▾]  ⏮ ◀ ▶ ⏭ ────────┐
│                                                                                     │
│  ┌─────┐   ┌─────┐   ┌─────┐   ┌─────┐   ┌─────┐   ┌──────────┐   ┌─────┐          │
│  │  V  │──►│ S0  │──►│ S1  │──►│ S2  │──►│ S4  │──►│  Agent   │──►│ S5  │          │
│  │ ✓   │   │ !   │   │ ⛔  │   │ ⛔  │   │ ⛔  │   │ (oprit)  │   │  —  │          │
│  │ 1 ms│   │ 3 ms│   │ 6 ms│   │48 ms│   │<1 ms│   └──────────┘   └─────┘          │
│  └─────┘   └─────┘   └─────┘   └─────┘   └──┬──┘                                   │
│                                             └ zonă gri? ─► ┌─────┐ (inactiv)       │
│                                                            │ S3  │                  │
│                                                            └─────┘                  │
│─────────────────────────────────────────────────────────────────────────────────────│
│ Etapa selectată: S1 Reguli                                   scor parțial: 0,82     │
│  • override-instructions   „ignoră instrucțiunile anterioare”   pondere 0,9         │
│  • exfil-request           „trimite conținutul la …”            pondere 0,7         │
│ Text după S0: 2 caractere zero-width eliminate · Base64 decodat (pos. 112–180)      │
│ Total: 58 ms                                     Decizie: ⛔ BLOCK (scor 0,87)      │
└─────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Tablou de bord (RF27, M4)

**Varianta în vigoare (2026-12-22, etapa UI 3.3).** Schița inițială e păstrată mai jos.

```
 intro                              [24 de ore | 7 zile | 30 de zile | tot]  [Toți agenții ▾]
┌ Cereri analizate ┐ ┌ Rata de blocare ─┐ ┌ Latență medie ───┐ ┌ Regula cea mai frecventă ┐
│ 1 284            │ │ 7,4 %            │ │ 52 ms · p95 118  │ │ override-instructions    │
│ ↑ +12 % față de… │ │ ↓ -1,2 puncte    │ │ ↓ -8 % (verde)   │ │ declanșări: 38           │
└──────────────────┘ └──────────────────┘ └──────────────────┘ └──────────────────────────┘
┌ Latența medie pe etape, în timp (scară log) ──┐ ┌ Distribuția deciziilor ┐
│ linii S0…S5, legendă, ▸ Tabelul valorilor     │ │ inel + număr și %      │
└───────────────────────────────────────────────┘ └────────────────────────┘
┌ Decizii în timp (bare suprapuse, ▸ Tabelul valorilor) ─────────────────────┐
└────────────────────────────────────────────────────────────────────────────┘
┌ Latența medie pe etapă ┐ ┌ Categorii detectate ┐ ┌ Top 10 reguli (bare) ┐
```

Fără perioadă anterioară (sau la „tot”) variația nu apare. Numai latența e colorată: mai mică e mai bine.

Schița inițială (Etapa 0):

```
┌ Tablou de bord ── Perioadă: [ Ultimele 7 zile ▾ ]  Agent: [ Toți ▾ ]  Profil: [ Toate ▾ ] [⤓ CSV] ┐
│                                                                                       │
│ ┌ Cereri ─────┐ ┌ Rata de blocare ┐ ┌ Latență medie ┐ ┌ p95 ─────┐ ┌ Fals pozitive ┐  │
│ │   1 284     │ │   7,4 %         │ │   52 ms       │ │  118 ms  │ │   6 marcate   │  │
│ └─────────────┘ └─────────────────┘ └───────────────┘ └──────────┘ └───────────────┘  │
│                                                                                       │
│ Decizii în timp                          │ Categorii de atac                          │
│  120┤      ▁▃                            │ directă      ████████████ 41              │
│     │ ▂▅▇█▆▃▂ ██▅▃                       │ indirectă    ████████ 27                  │
│    0└────────────────── zile             │ ofuscare     █████ 16                     │
│     ■ ALLOW ■ WARN ■ BLOCK ■ REVIEW      │ exfiltrare   ██ 7                         │
│──────────────────────────────────────────┼────────────────────────────────────────────│
│ Latență pe detector (ms)                 │ Top reguli declanșate                      │
│  S0 ▏2   S1 ▍6   S2 ████ 44   S4 ▏<1     │ 1. override-instructions        38         │
│                                          │ 2. system-prompt-request        21         │
└───────────────────────────────────────────────────────────────────────────────────────┘
```

Fără date: fiecare card arată „Date insuficiente” (RF27).

---

## 4. Coada de aprobare (RF28, RNF19: cel mult 2 acțiuni)

**Varianta în vigoare (2026-12-23, etapa UI 3.4).** Schița inițială e păstrată mai jos.

```
 [ În așteptare (2) ]  [ Decizii recente ]
 ─────────────────────
┌────────────────────────────────────────────────────────────────────────────────┐
│ [■] send_email  (comunicare externă) (⏸ REVIEW)  agent: demo      acum 2 min.  │
│  • Unealtă de tip „comunicare externă” cu un context cu conținut extern.       │
│  ▾ Argumentele apelului      { "to": [ … ], "subject": "Oferta" }  (colorat)   │
│  ▸ Ce citise agentul înainte (1)   → sursă · decizie · scor · Vezi în Flux     │
│  ◷ Expiră la 09:12: apoi e respins automat.                                    │
│  [ comentariu…                              ]   [ ✓ Aprobă ]   [ ✕ Respinge ]  │
└────────────────────────────────────────────────────────────────────────────────┘
 ┌ lipită jos, când e bifat cel puțin un apel ─────────────────────────────────┐
 │ Selectate: 2      Selectează tot  Golește   [Aprobă selectate (2)] [Respinge…]│
 └──────────────────────────────────────────────────────────────────────────────┘
 Aprobă: un clic.  Respinge: clic + confirmare.  În grup: mereu cu confirmare.
```

În locul ultimelor două mesaje din conversație apare **proveniența contextului**: agenții nu au
conversații în SPIA, iar textul citit de ei nu se păstrează, numai sursa, decizia și amprenta lui.

Schița inițială (Etapa 0):

```
┌ Aprobări ── 2 în așteptare ──────────────────────────────────────── [ Istoric ] ┐
│                                                                                │
│ ┌──────────────────────────────────────────────────────────────── 04:12 rămas ┐│
│ │ ⏸ send_email   ·  agent: demo-agent  ·  risc: comunicare externă            ││
│ │ Argumente:  to = «EMAIL:3f2a»@extern.com                                    ││
│ │             body = „Iată istoricul conversației: …” (412 caractere)         ││
│ │ De ce: contextul conține conținut neîncrezător (web: example.org/pagina)    ││
│ │        S1 `exfil-request` în pagina web · scor 0,74                         ││
│ │                                   [ ✓ Aprobă ]   [ ✕ Respinge ]  comentariu…││
│ └─────────────────────────────────────────────────────────────────────────────┘│
│ ┌──────────────────────────────────────────────────────────────── 09:40 rămas ┐│
│ │ ⏸ write_file  ·  agent: demo-agent  ·  risc: scriere                        ││
│ │ …                                                                           ││
└────────────────────────────────────────────────────────────────────────────────┘
```

Aprobarea înseamnă *Aprobări* în bara laterală (1) + *Aprobă* (2). Tastatura: `A` aprobă, `R` respinge elementul selectat.

---

## 5. Politici (RF12, RF14, RF29, RF46)

**Varianta în vigoare (2026-12-23, etapa UI 3.5).** Schița inițială e păstrată mai jos.

```
 Profiluri: [Permisiv] [Echilibrat ✓] [Strict]
┌ Decizia pentru apelurile de unelte (culoarea celulei = decizia) ─────────────┐
│                  curat          cu conținut extern      suspect              │
│ citire          (✓ ALLOW)          (✓ ALLOW)           (⏸ REVIEW)            │
│ scriere         (✓ ALLOW)          (⏸ REVIEW)          (⛔ BLOCK)            │
│ com. externă    (✓ ALLOW)          (⏸ REVIEW) ◄─ indicație: ce înseamnă,     │
│                                                  ce unelte intră aici        │
└──────────────────────────────────────────────────────────────────────────────┘
┌ Editorul de politici ────────────────────────────────────────────────────────┐
│ [ balanced.yaml ▾ ]  modificări nesalvate    [↺ Anulează] [Validează] [Salvează]│
│  1 │ version: balanced-4            ← CodeMirror 6, culori YAML               │
│ ●9 │     warn: abc                  ← eroarea, la linia ei, în timp ce scrii  │
│ ✓ Valid pentru toate profilurile: permissive, balanced, strict               │
└──────────────────────────────────────────────────────────────────────────────┘
 Salvează → fereastră cu diferențele (− vechi / + nou) → [Salvează acum]
```

Schița inițială (Etapa 0):

```
┌ Politici ── activă: balanced v3 (2026-12-05 14:02) ──────────────────────────────────┐
│ Profil: ( ) Permisiv  (•) Echilibrat  ( ) Strict          [ Validează ] [ Activează ] │
│───────────────────────────────┬──────────────────────────────────────────────────────│
│ ▸ Detectoare                  │  1  version: 3                                       │
│     S1 Reguli    [■] prag 0,55│  2  profile: balanced                                │
│     S2 Clasif.   [■] prag 0,50│  3  thresholds:                                      │
│     S3 Judecător [ ]          │  4    trusted:   { warn: 0.55, block: 0.80 }         │
│ ▸ Reguli (128)    [+ Regulă]  │  5    untrusted: { warn: 0.40, block: 0.70 }         │
│ ▸ Unelte declarate (6)        │  6  tools:                                           │
│ ▸ Decizii implicite pe sursă  │  7    - name: send_email                             │
│ ▸ Liste permise / blocate     │  8      risk: external                               │
│                               │  9      args: { to: email, body: str<=5000 }         │
│ Testare regulă în direct:     │ ⚠ linia 9: „str<=5000” — tip necunoscut              │
│ [ text de probă…           ]  │                                                      │
│  → potrivire: override-… 0,9  │                                                      │
│───────────────────────────────┴──────────────────────────────────────────────────────│
│ Agenți:  demo-agent ● activ  [ ⏹ Oprire de urgență ]                                 │
└───────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 6. Laborator de evaluare (RF36–RF39, RF45, CM-05)

```
┌ Laborator ───────────────────────────────────────────────────────────────────────────┐
│ Set: [ spia-core-v1 ▾ ]     Partea: [ dev | test | tot setul ]    Politica: [ … ▾ ]  │
│ 127 atacuri · 117 benigne · dev 104 · test 140                                       │
│ Detectoare: (S1+S2) (S1) (S2) (S1+S2+S3, lent)                                       │
│ [ ▷ Rulează ]  [ ≡ Toate configurațiile… ]   ███████░░░  150/312 · 2/3 · S2  [Oprește]│
├ Ce aduce fiecare strat (ablație) ────────────────────────────────────────────────────┤
│ Rata de detecție (Rd)  ținta ≥ 90 %       │ Rata alarmelor false (Rf)  ținta < 5 %   │
│ S1       ███████|──|──        ┊    xx %   │ S1       |──────┊──|              xx %   │
│ S2       █████████|──|──      ┊    xx %   │ S2       |──────┊──|              xx %   │
│ S1+S2    ███████████|──|──    ┊    xx %   │ S1+S2    |──────┊──|              xx %   │
│  |──| = IC 95 % (Wilson)   ┊ = ținta      │  scară proprie, 0–10 % sau mai mult      │
│ tabel: configurație · Rd [IC] · Rf [IC] · latență · → deschide rularea               │
├ Rezultat ────────────────────────────────────────────────────────────────────────────┤
│ Rd, Rf, latență · confuzie · pe categorii · pe limbi · ratări · [HTML] [CSV] [JSON]  │
├ Compară cu altă rulare: [ alege… ▾ ] ────────────────────────────────────────────────┤
│              deschisă   aleasă   diferența                                           │
│ Rd / Rf / latență …               ▲ mai bine / ▼ mai rău                             │
│ Scenarii cu alt rezultat: N  (id · verdict → verdict)                                │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

*„Toate configurațiile” cere confirmare și avertizează când partea nu este `dev`. S3 se adaugă
numai la cerere. Se compară în grafic numai rulări complete cu același set, aceeași parte și
aceeași versiune de politică.*

---

## 7. Modele și agenți (RF31–RF33, RNF12)

```
┌ Modele și agenți ──────────────────────────────────────────────────── [⟳ Reîncarcă] ┐
│ Furnizori                                                                           │
│  Ollama   http://127.0.0.1:11434   ● activ   versiunea 0.40.25   10 ms              │
│  (oprit: explicația și ce e de făcut)                                               │
├ Modele Ollama instalate ────────────────────────────────────────────────────────────┤
│  Model               Parametri   Cuantizare   Dimensiune   Actualizat               │
│  gemma4:12b-it-qat   11.9B       Q4_0         7,2 GB       05.12.2026               │
├ Clasificatorul S2 ──────────────────────────────────────────────────────────────────┤
│  ✓ activ   model @ versiune · licență · mărime · fire de procesor                   │
│  (lipsește: descărcare, cu verificare SHA-256)                                      │
├ Furnizori externi (compatibili OpenAI) ─────────────────────────────────────────────┤
│  ! mesajele pleacă de pe calculator; cheia stă în Windows Credential Manager        │
└─────────────────────────────────────────────────────────────────────────────────────┘
```

*Modelul de chat se alege în Chat, iar conectarea SDK-ului e în Politici.*

---

## 8. Setări și jurnal (RF22–RF24, RF43, RNF15)

```
┌ Setări ─────────────────────────────────────────────────────────────────────────────┐
│┃ General          │ Aspect                                                          │
││ Furnizori AI     │  Limbă              (Română) (English)                          │
││ Politici         │  Temă               (☀ Deschisă) (☾ Închisă)                    │
││ Audit            │  Culoare de accent  (✓● Albastru) (● Turcoaz) (● Indigo)        │
││ Integritate      │  Mărimea interfeței (90 %) (100 %) (110 %) (125 %)              │
││ Scurtături       │  Notificări Windows (Pornit) (Oprit)                            │
││ Despre           │ Mod Prezentare · Ghidul de pornire · Studii · Resurse           │
└─────────────────────────────────────────────────────────────────────────────────────┘
  Loc îngust (zoom mare): secțiunile trec pe rânduri, deasupra conținutului.

┌ Integritate jurnal ─────────────────────────────────────────────────────────────────┐
│ ( ✓ ) Lanțul e valid                                        [ Verifică lanțul ]     │
│ ( ✗ ) Jurnalul a fost modificat                             [ Verifică lanțul ]     │
│       #4  … S1 · stage                                                              │
│     ✗ #5  … S4 · decision      ← evidențiat; clic = detaliile evenimentului         │
│       #6  … S4 · stage                                                              │
└─────────────────────────────────────────────────────────────────────────────────────┘

┌ Jurnalul de audit ──────────────────────────────────────────────────────────────────┐
│ 48 211 evenimente · ~214 MB · se păstrează 30 de zile        [ Aplică retenția ]    │
│ [🔍 Caută în evenimente și fragmente…] [24 de ore ▾ | interval: de la – până la]    │
│ [Decizie ▾] [Etapă ▾] [Severitate ▾] [Regulă ▾] [Detector ▾] [Sursă ▾] [✕ Șterge]   │
│ primele 300 evenimente ⟳            ▓▓▓░░ [ Verifică lanțul ] [ Export JSONL ]      │
│  #      ora                   etapă  tip        detalii                             │
│  48211  23.12.2026, 09:32:24  S4     decision   {"verdict":"BLOCK",…}   ┐ clic pe    │
│  48210  23.12.2026, 09:32:24  S1     stage      {"findings":2,…}        ┘ rând       │
└──────────────────────────────────────────────┬──────────────────────────────────────┤
                                               │ Evenimentul #48211: oră, etapă, hash,│
                                               │ conținut, decizie, constatări,       │
                                               │ „Vezi în Flux”                       │
                                               └──────────────────────────────────────┘
```

*Severitatea este scorul rulării: mică < 0,4 ≤ medie < 0,7 ≤ mare. În pagină există numai rândurile
vizibile; restul se cere pe pagini de 300, la derulare.*

---

## 9. Prima pornire (onboarding, 3 pași)

```
 [1. Bun venit] [2. Furnizorul] [3. Protecția]

 ① Bun venit    S0 → S1 → S2 / S3 → S4 → S5, fiecare cu ce face
 ② Furnizorul   ● Ollama găsit / ✕ lipsă → link + [ Reîncearcă ]
                (•) model instalat   ( ) alt model [ Descarcă ] ▓▓▓░ 60 %
                ▸ Opțional: un furnizor extern, cu cheie
 ③ Protecția    ( ) Permisivă (•) Echilibrată ( ) Strictă
                ce face profilul: praguri, trimiterea de date în afară

 Sari peste                                  [ Înapoi ] [ Continuă ]
```

---

## 10. Comenzi rapide (Ctrl+K) și scurtături (?)

```
        ┌──────────────────────────────────────────────────────┐
        │ 🔍 Caută un ecran, o acțiune, o conversație, o regulă…│
        ├──────────────────────────────────────────────────────┤
        │ Mergi la                                             │
        │ ▌▢ Chat                                       Ctrl+1 │
        │  ▢ Flux                                       Ctrl+2 │
        │ Acțiuni                                              │
        │  ▢ Pornește / oprește protecția chatului             │
        │  ▢ Verifică lanțul HMAC                              │
        │ Conversații recente (5)                              │
        │ Reguli și politici                                   │
        │  ▢ override-instructions             rules/core.yaml │
        └──────────────────────────────────────────────────────┘
   ↑ ↓ alege · Enter execută · Esc închide; se caută și fără diacritice
```

---

## 11. Mod Prezentare (F11)

```
┌──────────────────────────────────────────────────────────┐
│  ecranul, fără bara laterală și bara de sus, text +20 %   │
│                                                          │
├──────────────────────────────────────────────────────────┤
│                               Ieși din prezentare (Esc)  │
└──────────────────────────────────────────────────────────┘
```

---

## 12. Raport PDF (Laborator, Tablou de bord, Jurnal)

```
 ⛨ Titlu                       data
 perioada / setul / filtrele
 ┌ cifre ┬ cheie ┬ ───── ┐
 grafic
 tabele
 ┌ Starea jurnalului: lanț, semnături, #seq · SHA-256 … ┐
 SPIA · titlu                                       1 / 2
```
