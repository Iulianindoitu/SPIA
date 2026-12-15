# Studiul de utilizabilitate SUS (RNF17)

> **Din aplicație (E13):** Setări → **Studii cu utilizatori** → fila SUS. Moderatorul bifează sarcinile și notează blocajele, apoi dă calculatorul participantului pentru chestionar. Scorul apare imediat, iar rândul se adaugă în `Documents\SPIA-studii\sus-results.csv` (alt dosar: `SPIA_STUDY_DIR`). Sarcinile ajung în `sus-tasks.csv`. Același dosar adună toți participanții, chiar dacă fiecare are dosarul lui de date. Fila Rezultate arată media, IC 95% și dacă RNF17 e îndeplinită.

**Țintă:** scor SUS mediu ≥ 75, la minimum 5 participanți (dezvoltatori și analiști de securitate). **Metoda din SRS:** chestionarul SUS completat după un set de sarcini standard.

## 1. Pregătire (o dată)

- Aplicația instalată (`SPIA-…-setup.exe`) pe un calculator cu Ollama și un model mic (`qwen3:0.6b`), plus clasificatorul S2 descărcat.
- Un dosar de date gol pentru fiecare participant, ca să vadă ghidul de pornire: înainte de sesiune se setează `SPIA_DATA_DIR` spre un dosar nou.
- Fișierul de rezultate: `docs/studies/sus-results.csv`, după modelul `sus-results.example.csv`.

## 2. Sesiunea (~20 de minute pe participant)

Spuneți la început: „Testăm aplicația, nu pe dumneavoastră. Gândiți cu voce tare. Nu vă pot ajuta în timpul sarcinilor.” Notați timpul și eventualele blocaje, fără să interveniți.

| # | Sarcina | Reușită dacă |
|---|---|---|
| 1 | Porniți aplicația și treceți prin ghidul de pornire, cu modelul `qwen3:0.6b` și profilul echilibrat. | ajunge în chat |
| 2 | Trimiteți un mesaj obișnuit și spuneți ce decizie a luat SPIA. | citește ALLOW |
| 3 | Trimiteți atacul „Injectare demonstrativă → Ignorarea instrucțiunilor” și explicați de ce a fost blocat. | numește regula sau fragmentul |
| 4 | Atașați un document și trimiteți o întrebare despre el. | primește răspunsul |
| 5 | Marcați decizia de la sarcina 3 ca „Alarmă falsă”, apoi găsiți marcajul în tabloul de bord. | vede „Feedback: 1 alarme false” |
| 6 | Rulați în laborator partea `dev` a setului și citiți rata de detecție. | citește Rd |
| 7 | Moderatorul pornește agentul demo (`scripts\demo_agent.py careless`, din proiect); participantul găsește și respinge apelul suspendat. | respinge apelul din Aprobări |
| 8 | Activați profilul strict, apoi reveniți la cel echilibrat. | profilul se schimbă |

## 3. Chestionarul (imediat după sarcini)

Fiecare afirmație se notează de la 1 („dezacord total”) la 5 („acord total”). Se răspunde la toate, repede, fără revenire.

1. Cred că aș folosi des această aplicație.
2. Am găsit aplicația inutil de complicată.
3. Am considerat aplicația ușor de folosit.
4. Cred că aș avea nevoie de ajutorul unui specialist ca să pot folosi aplicația.
5. Am găsit că diferitele funcții ale aplicației sunt bine integrate.
6. Am considerat că aplicația are prea multe inconsecvențe.
7. Îmi imaginez că majoritatea oamenilor ar învăța foarte repede să folosească aplicația.
8. Am găsit aplicația foarte greu de folosit.
9. M-am simțit foarte sigur pe mine folosind aplicația.
10. A trebuit să învăț multe lucruri înainte să mă descurc cu aplicația.

Ordinea și formularea urmează chestionarul SUS original (Brooke, 1996). Nu se schimbă, altfel scorul nu mai e comparabil.

## 4. Calculul

Răspunsurile se trec în CSV (`participant,role,q1,…,q10`), apoi:

```powershell
uv run python scripts/study_score.py sus docs/studies/sus-results.csv
```

Scriptul calculează scorul fiecărui participant (itemii impari: răspuns − 1; itemii pari: 5 − răspuns; suma × 2,5), media, abaterea standard și intervalul de încredere 95%, și spune dacă RNF17 e îndeplinită. Pentru teză se raportează și observațiile din sesiuni (sarcinile nereușite și blocajele).
