---
title: Blokade poslije upisa i zaštita brisanja
nav_order: 14
parent: Reference
---

# Blokade poslije upisa i zaštita brisanja

Vrijedi uraditi tri stvari. Prva: provjera poslije upisa ne treba da prijavljuje neiskorištena imena i veličinu datoteke, jer ih provjera na kraju poteza prijavljuje svakako. Druga: zaštita brisanja treba da dozvoli brisanje u sistemskom privremenom folderu i da prati `cd` unutar komande. Treća: `.playwright-mcp/` treba da bude u listi koju init upisuje u `.gitignore`.

Pitanje je bilo da li harness koči agenta provjerama koje noviji modeli više ne trebaju. Povod je objava [Unhobbling agent harnesses](https://claude.dev/blog/unhobbling-agent-harnesses/) od 8. decembra 2026. Ona savjetuje da se provjerava gotov rad prema jasnim kriterijima, da se agentu vrate konkretni nalazi uz ograničen broj popravki, i da se izbjegnu pregledi međukoraka.

Činjenice su provjerene 10. decembra 2026. Dnevnici blokada (`.git/harness/blocks.jsonl`) dvanaest projekata pod harness-om spojeni su i prebrojani alatom `jq`, koji samo čita. Kod je čitan na grani `feat/code-quality-rules`, commit `74bdc1c`. Rečenica koja počinje sa „Zaključak:” je tumačenje ovog istraživanja.

## Šta kažu dnevnici

Dnevnici pokrivaju period od 9. novembra do 10. decembra 2026 i sadrže 2379 blokada. Od toga je 1541 poslije upisa, 464 su zabrane prije alata, 281 je blokada na kraju poteza, a 93 puta je potez završen s provjerama koje još padaju.

| Pravilo                                       | Gdje          | Blokada |
| --------------------------------------------- | ------------- | ------- |
| `@typescript-eslint/no-unused-vars`           | poslije upisa | 856     |
| `rm-outside-repo`                             | prije alata   | 290     |
| `max-lines`                                   | poslije upisa | 213     |
| `unknown-root`                                | poslije upisa | 135     |
| `vitest-failed`                               | kraj poteza   | 97      |
| `folder-size`                                 | poslije upisa | 53      |
| `@typescript-eslint/no-unused-vars`           | kraj poteza   | 16      |
| `max-lines`                                   | kraj poteza   | 31      |
| blokade koje je korisnik označio kao pogrešne | svuda         | 1       |

## Neiskorištena imena poslije upisa

Od 856 blokada, 819 je iz jednog Electron projekta. Poruke su oblika „'useMemo' is defined but never used” i „'saved' is assigned a value but never used”. Jedna datoteka je u istoj sesiji blokirana 12 puta.

Brza provjera gasi samo pravila koja traže tipove (`HARNESS_FAST_LINT` u `presets/eslint.ts`). Pravilo o neiskorištenim imenima ne traži tipove, pa ostaje uključeno poslije svakog upisa. Isto pravilo radi i na kraju poteza, gdje je blokiralo 16 puta.

Zaključak: agent koji mijenja datoteku u više koraka prolazi kroz stanje u kojem je import dodat prije upotrebe ili je upotreba uklonjena prije importa. Blokada u tom stanju ne nalazi grešku, nego prekida rad. Harness već ima isti presedan: pravilo `domain-test` je ostavljeno za kraj poteza jer je agent pisao pravilo jedan poziv prije njegovog testa (`core/gates/fast-gate.test.ts`).

## Veličina datoteke poslije upisa

Od 246 blokada pravila `max-lines`, 173 su za datoteke od 251 do 260 linija, 44 za 261 do 300, 17 za 301 do 400 i 12 za više od 400. Jedna datoteka je u istoj sesiji blokirana 10 puta. Brojanje je iz perioda u kojem su se brojali i komentari. Grana `feat/code-quality-rules` to mijenja: komentari se ne broje, a nalaz nosi savjet o podjeli po odgovornosti.

Zaključak: datoteka koja raste kroz nekoliko upisa pređe granicu prije nego što je agent završio misao. Podjela po odgovornosti je odluka koja se bolje donosi jednom, na kraju poteza, kad se vidi cijela datoteka.

## Zaštita brisanja

Zabrana `rm-outside-repo` je najčešća zabrana prije alata, a u decembru je izdata 130 puta. Dnevnik čuva razlog, ne i komandu. Zato je 337 odbijenih komandi izvučeno iz transkripata sesija:

| Šta je komanda brisala                                        | Komandi |
| ------------------------------------------------------------- | ------- |
| putanju u `/tmp` ili `/private/tmp`                           | 86      |
| od toga privremeni folder koji klijent dodjeljuje sesiji      | 53      |
| relativnu putanju poslije `cd` u repozitorij, u istoj komandi | 63      |
| vrijednost varijable ljuske                                   | 43      |

Grana je već popravila komande u više linija, ANSI-C navodnike i komande koje rade na udaljenoj mašini. Funkcija `removesOutside` u `core/hooks/shell.ts` i dalje računa relativnu putanju od foldera sesije, a ne od foldera u koji je komanda ušla sa `cd`, i ne poznaje privremeni folder.

Zaključak: klijent sam upućuje agenta da privremene datoteke drži u privremenom folderu van repozitorija. Zabrana čišćenja tog foldera ne štiti ništa što pripada korisniku.

## Folder alata Playwright MCP

Blokada `unknown-root` za folder `.playwright-mcp/` izdata je 104 puta u devet projekata, posljednji put 10. decembra. Alat za preglednik tamo piše svoje zapise, a harness ih vidi poslije sljedeće komande ljuske. Lista `IGNORED` u `core/init/ignore-files.ts` sadrži `.next/` i `test-results/`, a `.playwright-mcp/` ne. Četiri od dvanaest projekata nemaju taj folder u `.gitignore`, među njima i predložak.

## Šta nije provjereno

- Dnevnik ne bilježi dozvoljene ishode. Zato se ne može izbrojati koliko je blokada neiskorištenih imena palo usred izmjene, a koliko na gotovoj datoteci.
- Brojevi iz objave potiču s probnog testa korisničke podrške, a ne s pisanja koda. Ovdje nije mjereno koliko poteza ili tokena blokade koštaju.
- Odbijene komande su razvrstane po obrascu u tekstu komande, bez izvršavanja. Jedna komanda može pasti u više redova tabele.
- Nije provjereno koliko bi nalaza o veličini datoteke nestalo samo zato što se komentari više ne broje.
