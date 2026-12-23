# Faza 2, Etapa 4: memorie, hook și agent de verificare

Data: 2026-12-23. **Rezultat: configurat și încercat.**

| Fișier | Ce face |
|---|---|
| `CLAUDE.md` | comenzile reale ale proiectului, regulile, convențiile și 7 capcane întâlnite până acum |
| `.claude/settings.json` | la încheierea unui răspuns rulează `scripts/stop_check.py` |
| `scripts/stop_check.py` | pytest și vitest în paralel; dacă pică ceva, agentul primește eroarea și continuă |
| `.claude/agents/verifier.md` | agent care rulează verificările și numai raportează; se folosește la cerere |
| `.gitignore` | `.claude/settings.local.json` (setări personale) nu se comite |

## Diferențe față de plan

- Comanda din plan ar fi rulat toate testele la **fiecare** răspuns, și după o simplă întrebare. Aici rulează numai dacă s-a schimbat codul de la ultima trecere; altfel durează 0,2 s.
- După 3 refuzuri la rând, răspunsul se încheie, iar utilizatorul vede avertismentul „the turn ended with FAILING tests”. Fără limită, un test imposibil de reparat ar ține agentul în buclă.
- Testele de latență rulează singure, la sfârșit, ca încărcarea procesorului să nu le pice degeaba.

## Încercarea hook-ului

Prin comanda exactă din `settings.json`, într-o clonă separată:

| Situație | Rezultat | Durată |
|---|---|---|
| cod nou, teste verzi | se poate încheia | 53 s (prima variantă) |
| nimic schimbat | se poate încheia, fără teste | 0,2 s |
| un test picat intenționat | `decision: block`, cu numele testului și eroarea | 49 s |
| tot picat, după 3 refuzuri | se încheie, cu avertisment | 49 s |
| reparat | se poate încheia | 0,2 s |

Pornirea lui automată de către Claude Code se vede abia într-o sesiune nouă, după ce Iulian acceptă setările proiectului; comanda `/hooks` îl arată și îl poate opri. Agentul `verifier` a fost pornit în Etapa 6: a rulat verificările și a raportat, fără să modifice nimic.
