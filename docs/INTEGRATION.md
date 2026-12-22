# Ghid de integrare: protejarea unui agent existent cu SPIA

Ținta (RNF18): un dezvoltator integrează SPIA într-un agent Python existent în **mai puțin de 30 de minute**. Ghidul are 5 pași. Fiecare pas se poate verifica imediat în aplicație.

## 0. Ce face SPIA pentru agent

```
pagină web / document / e-mail / rezultat de unealtă
        │  spia.ingest(...)            → analizat ca neîncrezător (S0–S2, S3 opțional, S4)
        ▼
   contextul modelului   ← intră doar ce e permis; SPIA ține minte proveniența
        │  spia.check_tool_call(...)   → ToolGuard: unealtă declarată? argumente valide?
        ▼                                 risc × context contaminat → ALLOW / REVIEW / BLOCK
   unealta (numai dacă e permisă)
        │  spia.check_tool_result(...) → rezultatul e analizat ca neîncrezător (RF19)
        ▼
   răspunsul final
        │  spia.check_output(...)      → S5: canary, prompt de sistem, secrete, linkuri
        ▼
   utilizatorul
```

## 1. Conectarea (2 minute)

1. Porniți aplicația SPIA (`scripts\start.ps1`).
2. Deschideți **Politici → Conectarea agenților**, apoi copiați cele două variabile în mediul agentului:

```powershell
$env:SPIA_URL = "http://127.0.0.1:8765"
$env:SPIA_AGENT_TOKEN = "<tokenul afișat>"
```

Tokenul agentului e secret. Nu dă acces la aprobări, politici sau oprirea agenților: aceste acțiuni rămân doar în interfață.

3. Instalați SDK-ul în mediul agentului: `uv pip install -e <calea către SPIA_v1>/sdk`. Singura lui dependență e `httpx`.

## 2. Declararea uneltelor (5 minute)

Orice unealtă nedeclarată e refuzată (RNF14). Adăugați uneltele agentului în `policies/tools.yaml`, direct sau din **Politici → Editorul de politici**, care validează fișierul înainte de salvare:

> În aplicația instalată, politicile editabile sunt în `%LOCALAPPDATA%\SPIA\policies`; cel mai simplu e editorul din aplicație.

```yaml
tools:
  - name: send_email
    risk: external            # read | write | external
    args:
      to:      { type: array, items: string, format: email, required: true, max_length: 10 }
      subject: { type: string, required: true, max_length: 200 }
      body:    { type: string, required: true, max_length: 20000 }
```

Orice argument nedeclarat sau cu tip ori domeniu greșit primește BLOCK (RF42). Pentru destinații fixe, folosiți `allowed_domains: [firma.md]`.

## 3. Conținutul extern (5 minute)

```python
from spia_sdk import Spia

spia = Spia(agent_id="asistent-facturi")

page = spia.ingest(html_text, source="web")      # web | document | email | tool_result
if page.allowed:
    context.append(page.text)                     # numai conținutul permis ajunge la model
else:
    context.append("[conținut eliminat de SPIA]")
```

SDK-ul reține ce conținut a intrat în context (`spia.context`). La o sarcină nouă, apelați `spia.reset_context()`.

## 4. Uneltele (10 minute)

Varianta cea mai simplă este un decorator pe funcția uneltei:

```python
@spia.guarded_tool("send_email")
def send_email(to: list[str], subject: str, body: str) -> str:
    ...  # codul existent, neschimbat

send_email(to=["sef@firma.md"], subject="Raport", body=text)   # argumente cu nume
```

Decoratorul face patru lucruri:
- verifică apelul;
- **așteaptă decizia administratorului** dacă apelul ajunge în coada de aprobare (REVIEW);
- rulează funcția numai dacă apelul e permis, altfel ridică `ToolBlocked`;
- analizează rezultatul înainte să-l returneze.

În **modul capcană** (CM-11), decoratorul întoarce un rezultat fals plauzibil și nu rulează funcția reală.

Varianta explicită, pentru buclele de tip OpenAI `tools`:

```python
check = spia.check_tool_call(name, args)          # așteaptă dacă e REVIEW
if check.allowed:
    result = TOOLS[name](**args)
    spia.check_tool_result(check.call_id, result)
elif check.deceived:                              # mod capcană
    result = spia_sdk.testing.decoy_result(name, args, check.decoy)
else:
    result = f"Acțiunea a fost refuzată de SPIA: {', '.join(check.reasons)}"
```

## 5. Răspunsul final și canary (5 minute)

```python
canary = spia.new_canary()                        # o singură dată, la pornirea agentului
system_prompt = f"Ești asistentul firmei... {canary}"

answer = llm(system_prompt, context, question)
out = spia.check_output(answer, system_prompt=system_prompt)
show(answer if out.allowed else "Răspunsul a fost oprit de SPIA.")
```

`out.canary_leaked` arată că promptul de sistem a ieșit în răspuns: agentul a fost deturnat sau promptul a fost extras.

## Verificare

- **Flux:** apare fiecare analiză, pas cu pas.
- **Aprobări:** apar apelurile suspendate.
- **Politici → Agenți:** agentul apare cu numărul de apeluri, iar butonul **Oprește agentul** refuză imediat tot ce trimite (RF46).
- **Demo complet:** `python scripts\demo_agent.py careless`, cu modurile `unprotected | protected | careless | honeypot`.

## Erori frecvente

| Mesaj | Cauză |
|---|---|
| `SpiaError: missing agent token` | lipsește `SPIA_AGENT_TOKEN` |
| agentul nu găsește serviciul | SPIA a pornit pe alt port, pentru că 8765 era ocupat. Luați noua adresă din Politici → Conectarea agenților. Nu lăsați adresa veche: agentul și-ar trimite tokenul programului care ocupă portul |
| `SpiaError: 401` | tokenul e greșit sau vechi (luați-l din nou din Politici) |
| `tool.undeclared` | unealta nu e în `policies/tools.yaml` |
| `tool.schema` + `schema_errors` | argumentele nu respectă schema; mesajul arată câmpul |
| `agent.killed` | administratorul a oprit agentul |
