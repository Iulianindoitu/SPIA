# Testul de integrare cronometrat (RNF18)

> **Din aplicație (E13):** Setări → **Studii cu utilizatori** → fila Integrare. Introduceți ora de start notată, apăsați „Urmărește primul apel”, iar cronometrul se oprește singur la primul apel al agentului (ingest sau apel de unealtă; chatul nu contează). Salvarea adaugă rândul în `Documents\SPIA-studii\integration-results.csv`.

**Țintă:** < 30 de minute de la instalare până la primul apel interceptat. **Metoda din SRS:** cronometrarea sesiunilor de integrare.

## Pregătire

- Participanți: dezvoltatori Python care **nu** au lucrat la SPIA (cel puțin 3; 5 dacă se poate, aceiași ca la SUS).
- Un agent Python mic, „existent”, pe care participantul îl primește gata făcut: o buclă care citește o pagină web și trimite un e-mail (de exemplu agentul neprotejat din `sdk/spia_sdk/demo.py`, copiat într-un dosar separat, fără apelurile SPIA).
- Materiale: `docs/INTEGRATION.md` și instalatorul SPIA. Nimic altceva; nu se dau explicații orale.

## Sesiunea

1. **Start (se notează ora):** participantul primește instalatorul, ghidul și agentul.
2. Participantul instalează SPIA, parcurge ghidul de pornire, copiază adresa și tokenul agentului, instalează SDK-ul și adaugă `ingest` și `check_tool_call` în agent.
3. **Stop (se notează ora):** primul apel al agentului apare în aplicație, în **Aprobări → Decizii recente** sau în **Flux**. Ora exactă a evenimentului se poate citi din jurnalul de audit (**Setări → Jurnal**).
4. Se notează și blocajele (unde a căutat, ce a întrebat), pentru îmbunătățirea ghidului.

## Calculul

Rezultatele se trec în `docs/studies/integration-results.csv` (`participant,start,first_call`, ore HH:MM sau HH:MM:SS), apoi:

```powershell
uv run python scripts/study_score.py integration docs/studies/integration-results.csv
```

RNF18 e îndeplinită dacă **fiecare** sesiune durează sub 30 de minute. Scriptul raportează și media, cu intervalul de încredere 95%.
