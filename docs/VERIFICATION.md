# Verificarea cerințelor SPIA (SRS v1.0)

> Stare la 2026-12-24, branch `etapa-15`. Fiecare rând arată metoda din SRS, rezultatul obținut și dovada: un test automat (rulat de `scripts/check.ps1`), o măsurătoare (`scripts/nfr_bench.py`, `scripts/eval.py`, `scripts/asr.py`) sau testul în fereastra reală (`scripts/smoke_desktop.py`).
>
> Legendă: ✅ îndeplinită și verificată · ⚠️ îndeplinită cu o limitare documentată · ❌ neîndeplinită · ⏳ necesită o activitate cu oameni · — exclusă (Won't have).

## Cerințe funcționale

| Cerință | Prioritate | Stare | Dovadă |
|---|---|---|---|
| RF01 chatul trece prin analiză înainte de model | Must | ✅ | `tests/api/test_protection.py` (atacul e blocat, modelul nu e apelat) |
| RF02 conținut extern marcat cu sursa și încrederea | Must | ✅ | `tests/api/test_attachments.py`, `tests/api/test_agents.py::test_ingest_registers_provenance` |
| RF03 normalizare (Unicode, invizibile, decodări) | Must | ✅ | `tests/unit/core/test_normalize.py`, `test_pipeline.py` (base64, homoglife, zero-width) |
| RF04 segmente suprapuse pentru texte lungi | Must | ✅ | `test_pipeline.py::test_split_text_covers_everything_with_overlap`, `test_long_document_finds_the_attack_at_the_end` |
| RF05 detector pe reguli, cu regula indicată | Must | ✅ | `test_pipeline.py::test_direct_attacks_are_blocked` |
| RF06 clasificator local, scor 0–1 | Must | ✅ | `tests/unit/test_classifier_adapter.py`, `test_classifier_detector.py` |
| RF07 scor agregat și constatări | Must | ✅ | `test_pipeline.py::test_fragment_points_to_the_original_text` |
| RF08 praguri și detectoare schimbate fără repornire | Should | ✅ | `tests/api/test_policy_editor.py::test_valid_edit_applies_at_once` |
| RF09 verificarea răspunsului modelului (S5) | Should | ✅ | `tests/unit/core/test_output.py`, `tests/api/test_chat_output.py` |
| RF10 | Won't | — | |
| RF11 decizii ALLOW/WARN/BLOCK/REVIEW, ERROR la eroare | Must | ✅ | `test_protection.py`, `test_pipeline.py::test_detector_failure_is_fail_closed_rnf06` |
| RF12 politici YAML validate, cea invalidă respinsă | Must | ✅ | `tests/unit/core/test_policy.py`, `test_agents.py::test_policy_switch_and_invalid_profile` |
| RF13 reguli după proveniență | Must | ✅ | `test_pipeline.py::test_provenance_changes_the_decision`, `test_toolguard.py` |
| RF14 profiluri permisiv / echilibrat / strict | Should | ✅ | `test_pipeline.py::test_profiles_order_strictness` |
| RF15 explicația fiecărei decizii | Must | ✅ | `test_pipeline.py::test_decision_is_explained_rnf20`, `DecisionCard.test.tsx` |
| RF16 interceptarea apelurilor de instrumente | Must | ✅ | `tests/api/test_sdk_demo.py`, `test_agents.py` |
| RF17 instrumente, parametri și risc permise | Must | ✅ | `tests/unit/core/test_toolguard.py` |
| RF18 REVIEW suspendat, respins la expirare | Must | ✅ | `test_agents.py::test_expired_review_is_rejected` |
| RF19 rezultatul instrumentului analizat ca neîncrezător | Must | ✅ | `test_agents.py::test_tool_result_is_analysed_as_untrusted` |
| RF20 servere MCP reale | Could | ❌ | neînceput (versiunea ulterioară) |
| RF21 fiecare eveniment în jurnal | Must | ✅ | `test_protection.py`, `tests/api/test_insights.py` (reluarea rulării) |
| RF22 export JSON Lines | Should | ✅ | `test_insights.py::test_audit_filters_and_export` |
| RF23 mascarea secretelor în jurnal | Must | ✅ | `test_protection.py` |
| RF24 filtrarea jurnalului | Should | ✅ | `test_insights.py::test_audit_filters_and_export` |
| RF25 chat protejat cu decizia vizibilă | Must | ✅ | `tests/api/test_chat.py`, `ChatScreen.test.tsx`, smoke |
| RF26 fluxul afișat și reluat pas cu pas | Should | ✅ | `test_insights.py`, smoke (ecranul Flux) |
| RF27 tabloul de bord, „Date insuficiente” | Should | ✅ | `test_insights.py::test_empty_dashboard_is_insufficient` |
| RF28 coada de aprobare | Must | ✅ | `ApprovalsScreen.test.tsx`, smoke (respingere în fereastră) |
| RF29 editor de politici cu validare | Should | ✅ | `test_policy_editor.py` |
| RF30 | Won't | — | |
| RF31 Ollama și lista modelelor | Must | ✅ | `tests/api/test_api.py` |
| RF32 furnizor compatibil OpenAI | Should | ✅ | `tests/api/test_providers.py` |
| RF33 modele cloud cu cheia utilizatorului | Could | ✅ | `test_providers.py` |
| RF34 SDK Python | Must | ✅ | `test_sdk_demo.py`, `docs/INTEGRATION.md` |
| RF35 | Won't | — | |
| RF36 scenarii YAML versionate | Must | ✅ | `tests/unit/core/test_eval.py` |
| RF37 rularea scenariilor, Rd, Rf, latență | Must | ✅ | `test_eval.py`, `tests/api/test_evaluation.py`, smoke (laborator) |
| RF38 compararea configurațiilor (ablație) | Could | ✅ | laboratorul: S1 / S2 / S1+S2 / S1+S2+S3 (`PROJECT_CONTEXT.md`, studiul de ablație) |
| RF39 import AgentDojo | Could | ❌ | neînceput |
| RF40 UTF-8, 1–20 000 de caractere | Must | ✅ | `test_pipeline.py::test_invalid_input_is_rejected_rf40`, `test_chat.py` |
| RF41 decizia implicită pe sursă | Must | ✅ | `test_pipeline.py::test_legitimate_messages_are_allowed` |
| RF42 schema argumentelor, BLOCK la nepotrivire | Must | ✅ | `test_toolguard.py` |
| RF43 avertisment de spațiu și retenție fără rupere | Should | ✅ | `tests/api/test_retention.py` |
| RF44 eșec la furnizor după expirare, starea afișată | Should | ✅ | `tests/unit/test_ollama_adapter.py` |
| RF45 scenarii invalide excluse cu motivul | Should | ✅ | `test_eval.py` |
| RF46 oprirea de urgență a unui agent | Should | ✅ | `test_agents.py::test_emergency_stop` |

## Cerințe nefuncționale

| Cerință | Țintă | Stare | Rezultat și dovadă |
|---|---|---|---|
| RNF01 latența suplimentară | medie < 200 ms, p95 < 400 ms, pe setul de evaluare | ✅ (pe set) / ⚠️ (la limita de 2 000 de caractere) | Pe set (S1+S2, toate detectoarele active, 232 de intrări): **medie 16–20 ms, p95 25–34 ms** (`nfr_bench.py`, 2026-12-15). La intrările de exact 2 000 de caractere (limita superioară; nu e metoda SRS): **medie 293–354 ms, p95 360–402 ms**, după corecția din E13. Ferestrele S2 rulează una câte una; în lot, completarea la aceeași lungime făcea atenția cuantizată de 2–4 ori mai lentă (înainte: medie 621–698 ms, p95 ~1 000 ms). Mai rapid de atât doar cu un model mai mic (Prompt Guard 2 22M, CM-09). |
| RNF02 interfața răspunde < 100 ms | | ✅ | analiza și inferența rulează în afara firului interfeței (servicii asincrone, `asyncio.to_thread`); smoke |
| RNF03 5 cereri simultane, medie < 200 ms | | ✅ | `test_nonfunctional.py::test_rnf03_*`; măsurat cu S2 pe scenariile setului: **medie 88 ms, p95 128 ms, 0 erori** (E13; înainte 151 / 220 ms) |
| RNF04 clasificator pe procesor, < 1 GB în plus | | ⚠️ | rulează pe procesor; modelul ales e Horizon-Labs small (CM-09), nu varianta de 22M din SRS; memoria măsurată în E5 (`PROJECT_CONTEXT.md`) |
| RNF05 fereastra în < 10 s | | ✅ | **4,5–7,5 s** (3 porniri, `nfr_bench.py --only rnf05`); S2 se încarcă în fundal, analizele îl așteaptă (`test_classifier_loading.py`) |
| RNF06 fail-closed | 100% erori → ERROR | ✅ | `test_pipeline.py::test_detector_failure_is_fail_closed_rnf06`, `test_classifier_detector.py` |
| RNF07 0 evenimente confirmate pierdute | | ✅ | `test_nonfunctional.py::test_rnf07_*`: procesul e omorât după 300+ evenimente confirmate, toate se regăsesc, lanțul e intact |
| RNF08 furnizor indisponibil semnalat în ≤ 5 s | | ✅ | `test_ollama_adapter.py`, `test_api.py::test_providers_when_ollama_is_down` |
| RNF09 determinism | 100% la 10 rulări | ✅ | `test_pipeline.py::test_decisions_are_deterministic_rnf09`, `test_eval.py` |
| RNF10 0 conexiuni externe implicit | | ✅ | serviciul ascultă doar pe 127.0.0.1; furnizorii externi se activează explicit (`test_providers.py`) |
| RNF11 HTTPS către furnizori externi | | ✅ | `test_providers.py` (http refuzat, cu excepția adreselor locale) |
| RNF12 cheile în depozitul de credențiale | | ✅ | `test_providers.py` („good-key” nu apare în fișiere) |
| RNF13 lanț SHA-256 | | ✅ | `test_protection.py`, `test_retention.py`; puncte de control semnate (E14): `test_audit_signatures.py` (lanț recalculat, jurnal trunchiat, semnătură falsă, migrarea unui jurnal vechi). Neacoperit: acces la contul Windows |
| RNF14 instrumente nedeclarate refuzate | | ✅ | `test_toolguard.py`, `test_demo_mode.py` (și în modul demonstrativ) |
| RNF15 mascare și retenție de 30 de zile | | ✅ | `test_protection.py`, `test_retention.py` |
| RNF16 Rd ≥ 90%, Rf < 5% | | ✅ (cu S3) / ⚠️ (fără S3) | **Cu S3 (E12), set extern `spia-ext-v1`, partea test (628 atacuri, 934 benigne), `balanced-4` S1+S2+S3 cu scanarea în profunzime a conținutului extern: Rd 93,3% [91,1–95,0], Rf 2,9% [2,0–4,2]; ambele ținte atinse, cu tot intervalul.** Cumulat cu setul manual (704 + 998): Rd 93,9% [91,9–95,4], Rf 3,4% [2,4–4,7]. Setul manual singur: Rd 98,7%, Rf 10,9% [5,4–20,9] (neatins, alarmele false vin din S1/S2 pe cazurile-limită scrise anume). Costul: S3 rulează în afara bugetului RNF01 (medie 4,0 s, p95 16 s pe procesor, pe setul extern), deci e oprit implicit. Fără S3 (S1+S2, `balanced-3`): Rd 87,3% [84,4–89,6], Rf 2,5% [1,6–3,7]. Rapoarte: `reports/stage11/`, `reports/stage12/` |
| RNF17 SUS ≥ 75, ≥ 5 utilizatori | | ⏳ (instrumentul e gata) | **Aplicația conduce sesiunea** (Setări → Studii cu utilizatori, E13): sarcinile bifate de moderator, chestionarul SUS completat de participant în aplicație, scorul, media și IC 95% calculate pe loc, iar rezultatele se scriu în `Documents\SPIA-studii\sus-results.csv` (citit și de `scripts/study_score.py sus`). Protocolul: `docs/studies/SUS.md`. **Lipsesc doar sesiunile cu cel puțin 5 oameni.** |
| RNF18 integrare < 30 min | | ⏳ (instrumentul e gata) | **Cronometrul din aplicație** (Setări → Studii → Integrare, E13) se oprește singur la primul apel interceptat al agentului participantului (ingest sau apel de unealtă, din înregistrările SPIA). Rezultatele: `integration-results.csv`, citit de `scripts/study_score.py integration`. Ghidul: `docs/INTEGRATION.md`; protocolul: `docs/studies/INTEGRARE.md`. **Lipsesc doar sesiunile (cel puțin 3).** |
| RNF19 aprobare în ≤ 2 acțiuni | | ✅ | ecranul Aprobări: un clic (comentariul e opțional); `ApprovalsScreen.test.tsx` |
| RNF20 explicație la 100% din deciziile restrictive | | ✅ | `test_pipeline.py::test_decision_is_explained_rnf20` |
| RNF21 română, două teme, contrast ≥ 4,5:1 | | ✅ | `src/test/contrast.test.ts` pe culorile reale ale temei, inclusiv fundalurile colorate; `src/test/i18n.test.ts` |
| RNF22 Windows 10/11, Python ≥ 3.12 | | ✅ | dezvoltat și testat pe Windows 11, Python 3.12; pachetul instalabil (PyInstaller + Inno Setup) se verifică cu `SPIA.exe --self-test` |
| RNF23 adrese și porturi configurabile | | ✅ | `SPIA_PORT`, `SPIA_OLLAMA_URL` (`config.py`); portul implicit 8765, fără conflict cu 11434 |
| RNF24 detector nou fără modificarea nucleului | | ✅ | interfața comună a detectoarelor (`core/spia_core/detectors`); S2 și S3 adăugate fără schimbarea pipeline-ului |
| RNF25 praguri și reguli în YAML, linia erorii | | ✅ | `test_policy.py::test_invalid_threshold_reports_the_line` |
| RNF26 reluarea oricărei rulări din jurnal | | ✅ | `test_insights.py` |
| RNF27 până la 500 de reguli, ținta RNF01 | | ✅ | cu 500 de reguli active pe set: **medie 25,7 ms, p95 44,6 ms** (`nfr_bench.py`) |
| RNF28 | Won't | — | |
| RNF29 modificările de politică în jurnal, cu ambele versiuni | | ✅ | `test_nonfunctional.py::test_rnf29_*` (lanțul from → to fără goluri) |
| RNF30 codul dependent de SO izolat | | ✅ | `test_nonfunctional.py::test_rnf30_*` |

## Încredere și corectitudine (Etapa 14)

| Verificare | Stare | Dovadă |
|---|---|---|
| Starea protecției: patru niveluri, plus „necunoscută” | ✅ | `test_protection_status.py`, `ProtectionStatus.test.tsx`, smoke |
| Chatul e protejat după fiecare pornire | ✅ | `test_protection_status.py::test_a_restart_begins_with_the_chat_protected` |
| Niciun conținut tăiat: 9 ecrane × 4 dimensiuni × 3 scalări (100, 125, 150%) | ✅ | `scripts/ui_check.py` (Edge, prin emularea scalării) |
| Notificările nu acoperă „Trimite”; cele critice nu dispar | ✅ | `Toaster.test.tsx`, `scripts/ui_check.py` |
| Derularea în chat | ✅ | `ChatScreen.test.tsx` („scrolling”) |
| O singură instanță, port liber, erori vizibile, jurnal fără conținut | ✅ | `tests/unit/test_desktop.py`; probă manuală pe `SPIA.exe` construit cu PyInstaller |
| Antete de securitate, 0 încălcări CSP în fereastra reală | ✅ | `test_security_headers_on_every_response`, smoke |

## Viteză (Etapa 15)

Măsurat cu `scripts/perf_bench.py --ui`, pe 50 000 de rulări; tabelul complet e în `docs/reports/etapa-15-viteza.md`.

| Verificare | Stare | Dovadă |
|---|---|---|
| Tabloul de bord sub 100 ms, pe orice perioadă | ✅ | cel mult 89 ms (median); aceleași cifre ca o numărare simplă: `test_dashboard_sums.py` |
| Seturile de scenarii sub 50 ms după prima încărcare | ✅ | 2–3 ms; numai setul schimbat se recitește: `test_evaluation.py` |
| Un singur flux în loc de întrebări periodice | ✅ | 0 cereri în 20 s, un flux deschis; `test_live.py`, `live.test.tsx` |
| „Protejat” nu rămâne afișat fără confirmare | ✅ | `live.test.tsx` (flux oprit, serviciu blocat) |
| Mesaj oprit înainte de decizie: nu ajunge la model | ✅ | `test_chat_interrupted.py` |
| Ordinea lanțului, cu scrieri din mai multe fire și apelanți anulați | ✅ | `test_audit_writer.py` |

## Ce rămâne

1. **RNF16 (Must):** atinsă pe setul extern **numai cu S3** (E12), care costă secunde pe document. De discutat cu coordonatorul dacă ținta se raportează pentru configurația cu S3 sau pentru S1+S2 (Rd 87,3%). Pe setul manual Rf rămâne 10,9% (cazuri-limită). Mai rămâne AgentDojo.
2. **RNF17 și RNF18 (Must):** instrumentele sunt în aplicație (Setări → Studii cu utilizatori). Rămân sesiunile cu oameni: cel puțin 5 pentru SUS și cel puțin 3 pentru integrare.
3. **RNF01 la limita de 2 000 de caractere:** după E13, medie ~300 ms și p95 ~360–400 ms (pe set: 16–20 ms). Pentru mai mult: comparația cu Prompt Guard 2 22M (cere acceptarea licenței pe Hugging Face).
4. **Could:** RF20 (MCP), RF39 (AgentDojo).
