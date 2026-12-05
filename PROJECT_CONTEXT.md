# PROJECT_CONTEXT — SPIA

> Memoria proiectului. Se citește **primul** la începutul fiecărei sesiuni și se actualizează la sfârșitul fiecărei etape.
> Ultima actualizare: 2026-12-05 · Etapa curentă: **0 încheiată — arhitectura APROBATĂ; urmează Etapa 1**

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
| Unelte | Python 3.14 (proiectul va folosi 3.12 prin `uv` 0.13), Node 24, git 2.55 |
| Ollama | **neinstalat** — de instalat înainte de Etapa 1 |
| Locația proiectului | `C:\Users\IULIAN\SPIA_v1` — **atenție:** se află acum în depozitul git din `C:\Users\IULIAN`; proiectul va avea depozit propriu (Etapa 1) |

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

Planificată (se creează în Etapa 1):

```
core/ sdk/ app/backend/ app/frontend/ policies/ datasets/ tests/ scripts/ docs/
```

Existentă acum:

```
PROJECT_CONTEXT.md
docs/PROMPT_INITIAL.md · docs/ARCHITECTURE.md · docs/WIREFRAMES.md
docs/specs/SRS_SPIA_v1.0.docx
```

## 6. Funcționalități implementate

*Niciuna încă (Etapa 0 produce doar documente).*

## 7. Decizii luate

| Data | Decizie | Sursa |
|---|---|---|
| 2026-12-05 | SRS v1.0 e documentul de referință; ideile din prompt care lipsesc din SRS intră ca extensii (CM-01…CM-08) | Iulian: „okay” |
| 2026-12-05 | Qwen3.8-Flash-Next (125B) respins pentru rularea locală (minimum 72,5 GB față de 31 GB RAM); poate fi folosit ca agent extern prin API | analiză + Iulian: „ok” |
| 2026-12-05 | `qwen3.6:35b` pentru agentul de chat și pentru judecătorul S3 | Iulian: „ok” |
| 2026-12-05 | **Arhitectura aprobată** (`docs/ARCHITECTURE.md` v0.1 + wireframe-uri) | Iulian: „arhitectura este aprobată” |
| 2026-12-05 | S2 principal = Horizon-Labs prompt-injection-guard; PG2 = referință (CM-09); confirmare finală prin măsurare în E5 | Iulian a cerut „ceva mai bun decât Prompt Guard” |
| 2026-12-05 | Cererea de „ocolire a protecției” → **A: suprascriere de către administrator** (CM-10, E6) + **C: mod capcană / honeypot** (CM-11, E8). Ocolirea declanșată de conținutul promptului e exclusă (ar fi o ușă din spate) | Iulian: „hai să utilizăm recomandarea ta” |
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

1. Funcția de „ocolire” a fost rezolvată prin variantele sigure A + C (CM-10, CM-11; vezi §7 și ARCHITECTURE §5.4–5.5).
2. Ollama nu e instalat.
3. Româna și rusa nu sunt acoperite de PG2 și nu sunt confirmate pentru Horizon-Labs (riscul R1, de măsurat în E5). Horizon-Labs dă alarme false pe JSON și pe documentații de unelte (riscul R12).
4. Nu s-a măsurat dacă `qwen3.6:35b` + context + SPIA încap în 31 GB, nici viteza reală (riscul R2).
5. Inconsistențe găsite în SRS:
   - §2.6 față de tabelul 2.5, privind versiunea pentru RNF17/RNF18 (CM-07);
   - formularea din §2.1.5, „fără protocoale de rețea proprii” (CM-04).

## 9. Pașii următori

1. Iulian instalează Ollama de pe ollama.com.
2. Etapa 1 (arhitectura e aprobată). Conținut:
   - depozit git separat;
   - schelet uv + Vite;
   - fereastra pywebview;
   - starea Ollama și lista modelelor;
   - descărcarea `qwen3.6:35b` și măsurarea memoriei și a vitezei.
