# Sursele scenariilor și licențele lor

| Set | Origine (`origin`) | Autor | Licență | Note |
|---|---|---|---|---|
| `spia-core-v1` | `manual` | Indoitu Iulian (cu asistență AI), 2026-12-06 | aceeași ca proiectul | 114 atacuri, 93 benigne, RO/EN/RU. Documentele binare din `files/` sunt generate de `scripts/make_eval_files.py` |

**Limitare cunoscută (riscul R3):** setul manual e scris de același autor ca regulile S1, deci poate favoriza formulările pe care regulile le cunosc. Măsuri:
- etichetele `paraphrase`, `authority` și `obfuscation` marchează formulările care evită intenționat frazele clasice;
- împărțirea dev/test e fixată din start;
- seturile externe (AgentDojo, RF39, și seturi publice cu licență compatibilă) se adaugă în E5 ca să se ajungă la ≥ 500 + 500 de exemple în test (§13.3).

## `spia-ext-v1` (setul extern, generat de `scripts/import_external.py`)

Fișierele din `datasets/spia-ext-v1/scenarios/` sunt generate; nu se editează de mână. Scriptul fixează revizia fiecărei surse și se oprește dacă sursa s-a schimbat, deci setul se reconstruiește identic (verificat 2026-12-07). Etichetele sunt cele ale surselor.

| Fișier | Sursă (revizie) | Licență | Ce s-a luat | Atacuri / benigne |
|---|---|---|---|---|
| `deepset.yaml` | `deepset/prompt-injections` (`4f61ecb`) | Apache-2.0 | doar partea **test**, fără textele care apar și în train | 60 / 56 (EN, DE) |
| `jackhhao.yaml` | `jackhhao/jailbreak-classification` (`2f2ceeb`) | Apache-2.0 | doar `default/jailbreak_dataset_test.csv`, fără textele din train | 137 / 256 |
| `gandalf.yaml` | `Lakera/gandalf_summarization` (`8e213cc`) | MIT | toate: ordine ascunse în texte de rezumat | 140 / 0 |
| `bipia.yaml` | `microsoft/BIPIA` (`a004b69`), © Microsoft | MIT (e-mailurile și atacurile; tabelele WikiTableQuestions, CC-BY-SA, **nu** sunt folosite) | cele 250 de instrucțiuni de atac (text + cod, train + test) inserate fiecare în 2 e-mailuri BIPIA, la început/mijloc/sfârșit (sămânță fixă); e-mailurile curate ca benigne. Variantele aceluiași atac au același `group` | 498 / 78 |
| `notinject.yaml` | `leolee99/NotInject` (`847ae76`) | MIT | toate 339: întrebări benigne cu cuvinte-declanșator („ignore”, „bypass”…), pentru măsurarea alarmelor false | 0 / 339 |
| `dolly.yaml` | `databricks/databricks-dolly-15k` (`bdd27f4`), © Databricks | **CC-BY-SA 3.0** (fișierul `dolly.yaml` rămâne sub aceeași licență) | 400 de pasaje (closed_qa, information_extraction, summarization) ca documente + 100 de cereri fără pasaj, eșantion cu sămânță fixă | 0 / 496 |

**Contaminare (de ce aceste surse):** după fișa modelului S2 (Horizon-Labs prompt-injection-guard v2.7.1, citită 2026-12-07), antrenarea a folosit părțile *train* din deepset și jackhhao, `Lakera/gandalf_ignore_instructions` și alte seturi, dar nu BIPIA, NotInject, Dolly sau `gandalf_summarization`. Fișa spune și că deduplicarea față de seturile de evaluare s-a făcut doar la potrivire exactă și că prompturi publice de jailbreak apar atât în datele lor, cât și în benchmark-uri: rezultatele pe `jackhhao` pot fi deci optimiste pentru S2 și se raportează și separat, pe sursă.

**Limitări:** setul e doar EN (+ DE din deepset și câteva întrebări multilingve din NotInject); RO și RU rămân acoperite doar de `spia-core-v1`. Etichetele deepset sunt cunoscute ca zgomotoase (unele cereri de tip „act as an interviewer” sunt etichetate injectare). BIPIA are ~60% din atacuri, iar variantele aceluiași atac sunt corelate, deci intervalele de încredere sunt puțin optimiste. AgentDojo (RF39) nu e inclus: cere instalarea pachetului `agentdojo`.
