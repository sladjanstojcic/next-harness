---
title: sem kao dodatak harness-u
nav_order: 11
parent: Reference
---

# sem kao dodatak harness-u

sem ne ulazi u harness, ni kao MCP server. Gotovo sve što bi harness od njega dobio harness već radi. Proba MCP servera na tri projekta pokazala je da ga agent sam ne koristi, čak ni kad mu sistemska uputa kaže da ga koristi. Kad ga zadatak izričito traži, agent riješi isto onoliko zadataka kao bez njega, ali trošak poraste oko 20 %.

Izvor je README repozitorija [Ataraxy-Labs/sem](https://github.com/Ataraxy-Labs/sem), pročitan 8. decembra 2026. Tada je posljednje izdanje bilo v0.30.1 od 10. novembra 2026. Proba je pokrenuta istog dana na zasebnoj virtualnoj mašini. Pregledana verzija harness-a je commit `bb7e0ec`.

## Šta je sem

sem je alat napisan u Rustu koji radi nad Gitom. Parsira kod alatom tree-sitter i razlike prikazuje po funkcijama, klasama i metodama umjesto po redovima. Ima ove glagole:

- **find i grep.** Gdje je nešto definisano, ko ga poziva i šta ono koristi.
- **impact.** Šta zavisi od jedne funkcije ili od cijele izmjene, i koji testovi do nje dolaze.
- **check.** Pokreće kompajler, provjeru tipova, linter i testove projekta i daje jednu presudu.
- **certify.** Izvještaj za recenzenta za raspon commitova: šta je promijenjeno i koji pozivaoci su ostali neizmijenjeni.
- **promises.** Pravila oblika koda kao tree-sitter upiti u `.sem/promises/*.json`.
- **mcp.** Isti glagoli kao alati za agente.

## Poređenje s harness-om

| Funkcija u sem-u              | Šta harness već ima                                                                              | Ocjena                                                                                                                    |
| ----------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| `sem check`                   | Done gate i `check ci`: tipovi, lint, revizija, granice uvoza, neiskorišten kod, kopije, testovi | Drugi pokretač istih alata. Ne ulazi.                                                                                     |
| `sem impact --tests`          | `vitest related` nad izmijenjenim datotekama                                                     | Za JS i TS sem i sam koristi graf modula, isto kao vitest. Nema dobitka.                                                  |
| `promises` i pravila grafa    | Pravila sadržaja u reviziji i dependency-cruiser za uvoze                                        | Drugo mjesto za pravila. Harness drži svako pravilo jednom, u kodu. Ne ulazi.                                             |
| Hook poslije izmjene          | Lint, revizija i `tsc` u Done gate-u                                                             | `tsc` već javlja pozivaoca kojeg promjena potpisa slomi. Ne ulazi.                                                        |
| `sem config setup`            | Zaključane postavke hookova i `.githooks/`                                                       | Mijenja `~/.claude/settings.json`, zamjenjuje `git diff` i dodaje pre-commit hook. Sudara se sa zaključavanjem. Ne ulazi. |
| `sem certify`                 | Recenzije zadataka u planovima                                                                   | Moglo bi recenzentu dati popis pozivalaca. Pripada alatu za planove, ne harness-u.                                        |
| MCP: `sem_find`, `sem_impact` | Ništa. Agent pretražuje sa grep i LSP alatom                                                     | Jedino mjesto bez preklapanja. Proba ispod: agent ga ne koristi sam, a uz njega ne radi bolje. Ne ulazi.                  |

## Zašto ne ulazi

- **Problemi iz projekata nisu tu.** Istraživanje [Kvalitet koda koji pišu agenti](../2026-12-07-kvalitet-koda/index.md) pokazuje da blokade najviše daju neiskorišten kod, veličina datoteka i komande u ljusci. Te provjere harness već ima. sem ne nudi ništa za prijedloge iz tog istraživanja.
- **Greške u logici su najveća kategorija recenzija, sa 262 nalaza.** sem ne provjerava logiku. Može samo pokazati pozivaoce, a proba ispod nije pokazala da agent s tim radi bolje.
- **Zavisnost.** npm paket `@ataraxy-labs/sem` pri instalaciji preuzima binarnu datoteku. Projekt bi morao dozvoliti njegovu skriptu za instalaciju. Alat ima i oblak i brojanje upotrebe. Oba su po README-u lokalna ili isključena dok ih korisnik ne uključi.
- **Alat se brzo mijenja.** Za deset mjeseci izašlo je 71 izdanje, od v0.2.0 do v0.30.1, a komande su preimenovane. Pravilo u harness-u koje se oslanja na njegov izlaz moralo bi pratiti ta preimenovanja.

## Proba MCP servera

Proba je imala dva dijela. Prvi je provjerio da li su sem-ovi odgovori o pozivaocima tačni. Drugi je provjerio da li agent sa sem-om radi bolje ili jeftinije. Tačan odgovor za oba dijela daje TypeScript-ov jezički servis, isti koji koristi editor.

Proba je radila na posebnoj virtualnoj mašini, sa 4 GiB memorije i 4 procesora. sem v0.30.1 je instaliran iz binarne datoteke za Linux, a kontrolni zbir je provjeren. Brojanje upotrebe i oblak su bili isključeni. Klonirana su tri javna projekta:

| Projekat                  | Commit    | Datoteka `.ts` i `.tsx` | Šta je mjereno     |
| ------------------------- | --------- | ----------------------: | ------------------ |
| next-harness              | `bb7e0ec` |                     312 | cijeli repozitorij |
| umami, Next.js aplikacija | `71b7be5` |                   1 542 | cijeli repozitorij |
| vercel/ai, monorepo       | `f6c4ee4` |                   8 145 | samo `packages/ai` |

### Tačnost

U svakom projektu je izabrano 50 izvezenih funkcija koje se koriste iz druge datoteke. Za svaku su poređene datoteke koje je pozivaju. sem daje dva popisa: sigurne pozivaoce i moguće pozivaoce. Agent bez sem-a radi isto što i `git grep -lw`, pa je i on mjeren.

| Projekat     | sem sigurni: preciznost / obuhvat | sem uz moguće: preciznost / obuhvat | `git grep`: preciznost / obuhvat |
| ------------ | --------------------------------- | ----------------------------------- | -------------------------------- |
| next-harness | 1,00 / 0,96                       | 0,97 / 1,00                         | 0,92 / 1,00                      |
| umami        | 1,00 / 0,89                       | 0,70 / 1,00                         | 0,39 / 1,00                      |
| vercel/ai    | 0,87 / 0,94                       | 0,61 / 1,00                         | 0,49 / 1,00                      |

- **Sigurni pozivaoci su tačni, ali ih nije dovoljno.** sem ne prati uvoz kroz putanje sa `@/`, kakve koriste i Next.js projekti pod harness-om. Takve pozive stavi među moguće i kaže da je popis nepotpun. U umami-ju je samo 14 od 50 odgovora označilo kao potpune, a u vercel/ai 5 od 50.
- **Lažni pozivaoci u vercel/ai.** U provjerenom primjeru to je `index.ts` koji funkciju samo ponovo izvozi. sem takvu datoteku računa kao pozivaoca.
- **Brzina.** Medijan upita je od 13 do 70 ms, zavisno od projekta. Prvo indeksiranje traje 3 s u umami-ju i 16 s u vercel/ai. Keš za tri projekta zauzima 849 MB.

### Agent sa i bez sem-a

Za svaki projekat su izabrana četiri zadatka s poznatim tačnim odgovorom:

- **Pozivaoci.** Navesti datoteke koje koriste neku funkciju.
- **Testovi.** Navesti test datoteke koje funkciju koriste direktno ili preko jedne funkcije.
- **Potpis.** Dodati funkciji novi obavezni parametar i ispraviti sve pozive, uz `tsc` bez novih grešaka.
- **Preimenovanje.** Preimenovati funkciju čije ime nosi i nešto drugo u projektu, na primjer metoda ili tekst. To drugo mora ostati isto.

Svaki zadatak je pokrenut dva puta bez sem-a i dva puta sa sem-om. To je ukupno 48 pokretanja. Svako je bilo `claude -p` s modelom Opus u Claude Code 2.1.337, bez hookova projekta i bez drugih MCP servera. Sve probe zajedno, i one prije serije, koštale su 7,52 USD po cijenama API-ja.

**Upotreba.** Kad je server samo priključen, agent ga ne poziva. Alati se prvo moraju učitati kroz ToolSearch, a agent radije koristi Grep. Jedna proba je na kraju napisala da "nije koristila alat za graf poziva", iako joj je sistemska uputa rekla da ga koristi prvog.

| Kako je agent upućen na sem                                      | Pokretanja | Pokretanja sa sem pozivom |
| ---------------------------------------------------------------- | ---------: | ------------------------: |
| Bez upute                                                        |          1 |                         0 |
| Blaga uputa u sistemskom tekstu ("prefer it")                    |          3 |                         0 |
| Obavezna uputa u sistemskom tekstu ("use it as your first step") |          1 |                         0 |
| Zahtjev u samom zadatku                                          |         24 |                        24 |

Uputa u `AGENTS.md` ili u vodiču harness-a bila bi sistemski tekst, pa po ovome ne bi pokrenula sem. U seriji od 48 pokretanja zadatak je zato izričito tražio sem.

**Rezultat serije:**

|                             | Bez sem-a | Sa sem-om |
| --------------------------- | --------: | --------: |
| Riješeno                    |  23 od 24 |  23 od 24 |
| Prosječna cijena pokretanja | 0,128 USD | 0,154 USD |
| Medijan poteza              |         5 |         7 |
| Medijan trajanja            |      22 s |      28 s |
| Prosječno ulaznih tokena    |   126 000 |   155 000 |
| Poziva Grep alata ukupno    |        29 |        28 |

- **Uspjeh je isti.** Svaka varijanta je pala na jednom zadatku o testovima. Bez sem-a je jedan odgovor imao 27 suvišnih datoteka, a sa sem-om jedan odgovor jednu suvišnu.
- **sem nije zamijenio pretragu, nego se dodao na nju.** Grep je pozvan jednako često, a uz njega su došli ToolSearch i sem pozivi.
- **Po parovima** sa istim zadatkom i ponavljanjem, sem je bio jeftiniji u 5 od 24 i brži u 8 od 24.
- **Svaka vrsta zadatka je skuplja sa sem-om:**

| Zadatak       | Bez sem-a | Sa sem-om |
| ------------- | --------: | --------: |
| Pozivaoci     | 0,089 USD | 0,098 USD |
| Testovi       | 0,158 USD | 0,189 USD |
| Potpis        | 0,130 USD | 0,162 USD |
| Preimenovanje | 0,137 USD | 0,167 USD |

### Ispravke u ocjenjivanju

Dvije greške su nađene u mojoj provjeri, ne kod agenata, i ispravljene su prije zaključka:

- **Testovi u vercel/ai.** Prvi tačan odgovor je za "funkciju koja je poziva" uzimao najbližu unutrašnju funkciju, metodu `transform`. Ispravljen je na funkciju najvišeg nivoa, a sačuvani odgovori su ponovo ocijenjeni skriptom `rescore-tests.mjs.txt`. Ostala dva projekta se nisu promijenila.
- **Preimenovanje u vercel/ai.** Dva pokretanja, po jedno u svakoj varijanti, provjera je označila kao neuspjela. Oba su promijenila komentar koji govori upravo o preimenovanoj funkciji, što je ispravno. U tabeli su ta dva pokretanja ubrojana kao riješena. U `results/summary.json` su i dalje označena kao neuspjela.

## Šta nije provjereno

- Tri projekta i 12 zadataka su mali uzorak. Razlika u uspjehu manja od jednog zadatka ne bi se vidjela.
- Zadaci traju po pola minute. Duga sesija u kojoj agent mnogo puta traži pozivaoce nije mjerena.
- Proba je koristila samo Opus. Slabiji model bi mogao imati više koristi od sem-a, a nije mjeren.
- Projekat pod harness-om s putanjama `@/` nije mjeren. umami ima iste putanje, pa se očekuje isti nepotpun popis sigurnih pozivalaca.
- `sem certify` za recenzente u planovima nije probano.

## Datoteke probe

- `bench/`: skripte koje su pokrenute, sačuvane s nastavkom `.mjs.txt`, jer harness ne dozvoljava JavaScript datoteke u repozitoriju. `accuracy` mjeri tačnost, `gen-tasks` bira zadatke, `run` pokreće agente i ocjenjuje ih, `summarize` sabira rezultate.
- `results/accuracy-*.json`: tačnost po funkciji.
- `results/tasks.json`: zadaci s tačnim odgovorima.
- `results/runs/`: ocjena i odgovor svakog pokretanja. Zapisi razgovora agenata nisu sačuvani, jer sadrže kod tuđih projekata.
- `results/summary.json`: zbir po zadatku, projektu i varijanti.
