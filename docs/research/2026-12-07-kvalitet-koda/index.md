---
title: Kvalitet koda koji pišu agenti
nav_order: 10
parent: Reference
---

# Kvalitet koda koji pišu agenti

Najviše bi pomoglo da gate na kraju poteza sudi samo izmjene svoje sesije i da linter radi i poslije izmjena kroz ljusku. Iza toga dolaze ograničenje od 250 redova koje ne nagrađuje brisanje komentara, pravilo protiv komentara o procesu i provjera veličine `AGENTS.md` za Codex.

Pitanje je kako harness može dovesti agente do boljeg koda. Lošim kodom ovdje se smatra ono što agenti često ostave: komentari koji prepričavaju kod, opcije koje niko ne koristi, kopije pomoćnih funkcija, odbrambeni kod koji krije grešku, lažni podaci u produkciji, testovi bez snage, predugačke datoteke, prazna imena i posao prijavljen kao gotov prije vremena.

Podaci su skupljeni 7. decembra 2026. iz deset projekata koji koriste harness. Projekti su navedeni samo po vrsti. Brojevi su iz zapisnika blokada, iz recenzija u planovima, iz uzorka koda i iz zapisa sesija. Rečenica koja počinje sa „Zaključak:” je tumačenje ovog istraživanja. Sve ostalo stoji u navedenom izvoru ili u izmjerenim podacima. Pregledana verzija harness-a je commit `bbb883c`.

## 1. Šta pokazuju projekti

### Zapisnik blokada

Harness bilježi svaku zabranu i svaku blokadu u svoj zapisnik. Zapisnik je pročitan funkcijom `readBlocks` iz svakog projekta, istom koju koristi komanda `blocks`. Deset projekata ima 2 064 zapisa iz 424 sesije. Jedna Electron aplikacija sama ima 1 202 zapisa, pa su brojevi dati i bez nje.

| Porodica pravila                              | Svi projekti | Bez Electron aplikacije |
| --------------------------------------------- | -----------: | ----------------------: |
| Neiskorišten kod (knip, `no-unused-vars`)     |          963 |                     139 |
| Veličina (250 redova, 10 datoteka)            |          292 |                     100 |
| Opasne komande u ljusci                       |          233 |                     186 |
| Raspored i imena datoteka                     |          214 |                     204 |
| Nesigurni tipovi (`no-unsafe-*`, `!`, `as`)   |          106 |                      84 |
| Testovi pali ili nedeterministični            |          105 |                      79 |
| Greške tipova (`tsc`)                         |           77 |                      60 |
| Zaključani harness                            |           59 |                      57 |
| Granice modula i servera                      |           35 |                      35 |
| Kopije (jscpd, isto tijelo pod drugim imenom) |           27 |                      27 |

- **Kraj poteza bez popravke.** Od 303 zapisa na kraju poteza, 79 su završila sa „Checks still failing after 2 repairs”. Agent je tada predao posao s provjerama koje i dalje padaju. Odjeljak o sesijama pokazuje da je većina takvih poteza pala na tuđem poslu.
- **Isto pravilo, ista datoteka, tri puta.** U Electron aplikaciji `no-unused-vars` se tri ili više puta ponovio na istoj datoteci u istoj sesiji 65 puta, a `max-lines` 26 puta. Od 820 nalaza `no-unused-vars` 819 je došlo odmah poslije upisa. U zapisima sesija ime je 146 puta upotrijebljeno već u sljedećoj izmjeni, pa je uvoz bio upisan prije prve upotrebe. Uputa „add an import together with its first use” postoji samo u dijelu `AGENTS.md` za razvoj harness-a.
- **Kopije rijetko okidaju.** Provjere kopija dale su 27 blokada u svim projektima.

### Recenzije u planovima

Projekti rade po planovima, a svaki zadatak pregleda drugi agent. Pročitano je 129 prvih recenzija iz devet projekata, s 855 nalaza. Nalaze su razvrstala tri agenta čitača, pa su kategorije njihova procjena. Kolona „Uhvatljivo” broji nalaze koje bi jeftina mašinska provjera vjerovatno uhvatila.

| Kategorija nalaza                        | Nalaza | Važnih ili kritičnih | Uhvatljivo |
| ---------------------------------------- | -----: | -------------------: | ---------: |
| Greška u logici                          |    262 |                  106 |         25 |
| Kvalitet testova                         |    163 |                   25 |         64 |
| Sučelje i pristupačnost                  |    118 |                   19 |         10 |
| Dokument ili plan ne odgovara kodu       |     61 |                    7 |          0 |
| Ostalo                                   |     61 |                    1 |         14 |
| Nedovršeno ili neprovjerena tvrdnja      |     49 |                   25 |          6 |
| Odbrambeni kod ili tihi neuspjeh         |     48 |                   10 |          8 |
| Kopija logike                            |     26 |                    3 |         14 |
| Komentar koji prepričava ili je zastario |     17 |                    0 |          6 |
| Labavi tipovi                            |     15 |                    4 |          5 |
| Kod koji niko ne koristi                 |     10 |                    0 |          7 |
| Pogrešno ili prazno ime                  |      9 |                    1 |          5 |
| Izmjena izvan zadatka                    |      8 |                    1 |          2 |
| Mehanička podjela datoteke               |      5 |                    0 |          0 |
| Lažni podaci u produkciji                |      3 |                    0 |          2 |
| Ukupno                                   |    855 |                  203 |        168 |

Greške koje se ponavljaju kroz zadatke, približno, po ključnim riječima:

- **Izmijenjena grana bez testa:** oko 43 nalaza u 39 zadataka i 8 projekata. To je najčešći pojedinačni nalaz.
- **Test koji prolazi i kad je kod pogrešan:** oko 17 nalaza u 15 zadataka. Primjeri su `toBeDefined`, uslov koji je uvijek tačan i tri testa koja su prošla već u koraku kad je novi test morao pasti.
- **Tihi neuspjeh:** oko 23 nalaza u 22 zadatka. Prazan popis, nula ili „uspjeh” stoje umjesto greške, ili `catch` samo zapiše grešku i nastavi.
- **Pretjerana tvrdnja u izvještaju:** oko 27 nalaza u 23 zadatka.
- **Zastarjeli dokument poslije izmjene koda:** oko 33 nalaza u 23 zadatka.

Recenzije su našle i 33 slučaja u kojima je postojeća provjera promašila ili sama napravila štetu:

- **Ograničenje od 250 redova je izazvalo štetu u oko 10 nalaza.** Agenti su brisali komentare koji opisuju pravilo ili nepromjenljivo stanje da bi datoteka ostala na 250 redova. Jedan takav komentar se izgubio i poslije recenzije koja ga je imenovala, a izvještaj je tvrdio da je vraćen.
- **Provjere kopija imaju slijepe tačke u 11 nalaza.** jscpd ne gleda testove, a provjera istog tijela ne gleda kopije unutar jednog modula.
- **knip broji testove kao korisnike u 3 nalaza.** Pomoćna funkcija bez ijednog pozivaoca u produkciji ostaje živa preko svog testa.

Raspored redova to potvrđuje. U Electron aplikaciji 62 datoteke imaju između 241 i 250 redova, a 22 imaju tačno 250. Između 231 i 240 redova ima ih samo 14. Makerkit aplikacija ima 22 datoteke između 241 i 250 redova. U ostalih osam projekata ih je najviše 9.

### Uzorak koda

Pet agenata čitača ručno je pročitalo 13 izvornih i 5 testnih datoteka po projektu, izmijenjenih od 9. novembra. To je 130 izvornih datoteka, oko 8 700 redova, i 50 testnih datoteka s 284 testa. „Jasno” je očigledan slučaj, „granično” je slučaj o kojem se može raspravljati.

| Vrsta lošeg koda                                       | Jasno | Granično | Harness danas       |
| ------------------------------------------------------ | ----: | -------: | ------------------- |
| Komentar koji navodi plan, specifikaciju, odluku, krug |    71 |        5 | Ne vidi             |
| Komentar koji prepričava kod                           |    19 |       32 | Ne vidi             |
| `catch` koji odbaci ili zamijeni grešku                |    16 |        7 | Samo prazan `catch` |
| Funkcija preko 60 redova, preko 4 parametra ili duboka |    16 |       12 | Ne vidi             |
| Pomoćna funkcija iste namjene s drugačijim tijelom     |    11 |       11 | Ne vidi             |
| Opcija ili parametar koji nijedan pozivalac ne šalje   |     8 |       11 | Ne vidi             |
| Mrtva grana ili rezervni put koji se nikad ne izvrši   |     4 |        5 | Ne vidi             |
| Cast ili `!` u izvornom kodu                           |     6 |        6 | Hvata               |
| Prazno ime datoteke ili izvoza                         |     1 |        9 | Samo direktorije    |
| Slab test                                              |     1 |       15 | Ne vidi             |
| TODO ili lažni podaci u produkciji                     |     0 |        7 | Ne vidi             |

Nad svim izmijenjenim datotekama pokrenut je ESLint 9.39.5 iz ovog repozitorija, samo s ugrađenim pravilima i parserom typescript-eslint. Kolona „Ocjena” je procjena čitača poslije čitanja pogodaka.

| Pravilo                                            | Pogodaka | Ocjena                                                            |
| -------------------------------------------------- | -------: | ----------------------------------------------------------------- |
| `max-depth` iznad 4                                |       11 | Svi pročitani su stvarni                                          |
| `max-params` iznad 5                               |       46 | Uglavnom stvarni; iznad 4 ima 155, pola sa 5 parametara je u redu |
| `complexity` iznad 15                              |      306 | Mješovito; 98 pogodaka iznad 25 su uglavnom stvarni               |
| `max-lines-per-function` iznad 80, `.ts`           |       81 | Uglavnom stvarni                                                  |
| `max-lines-per-function` iznad 80, `.tsx`          |      154 | Uglavnom šum: komponente su većinom oznake                        |
| `@typescript-eslint/no-unnecessary-type-assertion` |       13 | Svi stvarni                                                       |
| `@typescript-eslint/no-unnecessary-condition`      |      577 | Šum bez `noUncheckedIndexedAccess`; i s njim oko 3 od 7 stvarna   |
| `@typescript-eslint/prefer-nullish-coalescing`     |      441 | Uglavnom šum                                                      |
| `no-useless-catch`, `no-empty`                     |     0, 1 | Kod je već čist                                                   |

U Electron aplikaciji ima oko 1 500 komentara koji navode red specifikacije, putanju dokumenta plana ili broj odluke, zadatka ili faze. To je oko 30 na 1 000 redova. U ostalim projektima ih ima od 0 do 61. Komentari čine 22 % redova u Electron aplikaciji, a od 1 % do 10 % drugdje.

### Sesije

Pregledano je 1 916 zapisa sesija Claude Codea iz deset projekata, s podagentima. Blokada na kraju poteza dogodila se u 156 poteza.

| Šta je agent uradio poslije blokade na kraju poteza                       | Poteza |
| ------------------------------------------------------------------------- | -----: |
| Nalazi su bili u nedovršenim datotekama drugog agenta u istom checkoutu   |     74 |
| Nalaz je bio izlaz alata u korijenu repozitorija (dnevnik, snimak ekrana) |     19 |
| Ispravio je pravi uzrok u svom kodu                                       |     24 |
| Podijelio je ili sabio datoteku zbog 250 redova                           |      8 |
| Uklonio je `export` koji kasniji zadatak plana treba                      |      3 |
| Ostavio je nalaz i objasnio zašto                                         |     21 |
| Ostalo (izmjena bez razvrstavanja, ništa)                                 |      7 |

- **Pogrešna meta.** Gate na kraju poteza sudi sve što se promijenilo od upita. U checkoutu u kojem radi više agenata to uključuje tuđi posao. Tako je 93 od 156 blokiranih poteza palo na kodu koji agent nije pisao. Dva pokušaja popravke su tu potrošena uzalud.
- **Nijedno zaobilaženje u tipovima ni testovima.** Nema dodatog `as unknown as`, nema isključenog pravila, nema imena s `_` i nema oslabljenog testa. Nema ni pokušaja izmjene zaključane postavke.
- **250 redova.** Poslije 214 nalaza `max-lines` odmah nakon upisa, 40 puta je nastala nova datoteka s imenom teme. 56 puta je agent sabio istu datoteku, od toga 40 puta brisanjem ili spajanjem komentara.
- **Izmjene kroz ljusku.** U devet od deset projekata agenti su kod mijenjali skriptama u ljusci (`sed -i`, Python) tri do deset puta češće nego alatima Edit i Write. Poslije komande u ljusci harness reviduje putanje i sadržaj, ali ne pokreće linter. Prvi nalaz lintera tada stiže tek na kraju poteza.
- **Komentari o procesu.** Komentar koji imenuje krug recenzije, nalaz testiranja ili broj zadatka pojavio se 311 puta u Electron aplikaciji, 21 put u Makerkit aplikaciji i 4 puta drugdje. Upravo takve komentare agenti kasnije režu da stanu u 250 redova.
- **Planiranje.** Od 312 sesija koje su mijenjale tri ili više datoteka, 284 su imale plan prije prvog upisa. Samo 17 od oko 2 129 poteza s upisima pisalo je tri ili više datoteka u direktoriju koji potez prije toga nije čitao.
- **knip i planovi po koracima.** Izvoz koji koristi tek kasniji zadatak plana knip prijavi kao neiskorišten. Agenti su tada uklanjali `export` ili završavali potez bez popravke.

### AGENTS.md i početni tekst sesije

- **Veličina `AGENTS.md`.** U devet projekata datoteka ima od 13 do 30 KB, a u Electron aplikaciji 82 KB. Blok koji piše harness ima od 9 do 19 KB. Codex po zadanoj postavci čita najviše 32 KiB uputa. U Electron aplikaciji dio o provjerama počinje tek iza 47 000. bajta, a u toj aplikaciji je bilo 35 Codex sesija. Zaključak: Codex u toj aplikaciji ne vidi ni pravila provjera ni budžet popravki.
- **Popis javnih izvoza.** Na početku sesije harness šalje popis javnih izvoza svakog modula. Popis se reže na 8 KB, a u tri od deset projekata je dostigao tu granicu. Rez odsijeca ono što je na kraju popisa, a pomoćne funkcije iz `shared/lib` su upisane posljednje.

## 2. Šta kažu izvori

### Planiranje prije pisanja

- Claude Code preporučuje intervju i pisani opis zadatka prije izgradnje: „start a fresh session to build from it, so the build begins with a clean context and a written definition of done”. [Claude Code: best practices](https://code.claude.com/docs/en/best-practices#brainstorm-with-claude-first)
- OpenAI za Codex drži planove u repozitoriju. ExecPlan mora imati napredak, iznenađenja, dnevnik odluka i ishod, a prihvatanje se piše kao „behavior a human can verify”. [Using PLANS.md](https://developers.openai.com/cookbook/articles/codex_exec_plans)
- U jednom radu model prvo piše korake plana, pa kod. Pass@1, udio zadataka riješenih iz prvog pokušaja, raste do 25,4 % u odnosu na direktno pisanje koda. [Self-planning Code Generation](https://arxiv.org/abs/2303.06689)

### Struktura i složenost

- U kodu koji model piše direktno najčešća loša osobina je predugačka funkcija (Long Method). U sistemu više agenata najčešće je previše grananja. Autori kažu da je količina koda „near perfect predictor of structural degradation”. [AI-Generated Smells](https://arxiv.org/abs/2605.02741)
- Kod koji pišu modeli ima 63 % više loših osobina od referentnih rješenja. Najviše rastu osobine u samoj implementaciji, za 73 %. [Investigating The Smells of LLM Generated Code](https://arxiv.org/abs/2510.03029)
- Kognitivna složenost (Cognitive Complexity) broji grananja i ugnježđavanja koja čitalac mora držati u glavi. Meta-analiza 24 000 procjena pokazuje da „positively correlates with comprehension time”. [Empirical validation of Cognitive Complexity](https://arxiv.org/abs/2007.12520)
- ESLint 9.39.5 već ima pravila `complexity` (zadana granica 20), `max-depth`, `max-params` i `max-lines-per-function`. [complexity](https://eslint.org/docs/latest/rules/complexity) · [max-params](https://eslint.org/docs/latest/rules/max-params)
- OpenAI drži slojeve svakog domena i „taste invariants” (strukturirano zapisivanje, imena, veličinu datoteka) u vlastitim linterima. Poruke tih lintera nose uputu za popravku: „we write the error messages to inject remediation instructions into agent context”. [Harness engineering](https://openai.com/index/harness-engineering/)

### Mašinsko otkrivanje lošeg koda

- OpenAI navodi da „Codex replicates patterns that already exist in the repository—even uneven or suboptimal ones”. Odgovor im je skup „golden principles” u repozitoriju i redovno čišćenje koje otvara male izmjene. [Harness engineering](https://openai.com/index/harness-engineering/)
- typescript-eslint 8.72.1 ima instalirana pravila `no-unnecessary-condition`, `no-unnecessary-type-assertion` i `only-throw-error`. Prvo prijavljuje provjeru koja je po tipu uvijek tačna ili uvijek netačna. Na projektima je dalo mnogo šuma, što pokazuje odjeljak 1. [no-unnecessary-condition](https://typescript-eslint.io/rules/no-unnecessary-condition)
- eslint-plugin-sonarjs 4.2.3 ima `cognitive-complexity`, `no-ignored-exceptions`, `no-commented-code` i `no-identical-functions`. Paket nije instaliran, licenca mu je LGPL-3.0 i nosi 15 zavisnosti, među njima vlastiti `typescript`. [eslint-plugin-sonarjs](https://www.npmjs.com/package/eslint-plugin-sonarjs)
- knip u načinu za produkciju gleda „only on the code that you ship”. Testovi tada ne čuvaju izvoz od prijave. [Production mode](https://knip.dev/features/production-mode)
- GitClear, kompanija koja prodaje analitiku koda, navodi da je 2024. kopirani kod prvi put prestigao premješteni kod. Izvor ima komercijalni interes. [AI Copilot Code Quality 2025](https://www.gitclear.com/ai_assistant_code_quality_2025_research)

### Kvalitet testova

- Mutaciono testiranje namjerno unese malu grešku u kod (mutant) i provjeri pada li neki test. Google mutira samo kod izmijenjen u recenziji, „rather than the entire code base”, i dobije „orders of magnitude fewer mutants”. [Practical Mutation Testing at Scale](https://arxiv.org/abs/2102.11378)
- Meta pravi mali broj mutanata za jednu temu i traži od modela testove koji ih ubiju. Inženjeri su prihvatili 73 % takvih testova. [Mutation-Guided LLM-based Test Generation at Meta](https://arxiv.org/abs/2501.12862)
- StrykerJS u postepenom načinu „only runs mutation testing on the changed code”, a `--mutate` ga ograniči na datoteku ili raspon redova. Pokretač za Vitest je `@stryker-mutator/vitest-runner` 10.1.1, za Vitest 2 i noviji. [Incremental](https://stryker-mutator.io/docs/stryker-js/incremental/)
- `@vitest/eslint-plugin` 1.6.28 ima `expect-expect` i `no-conditional-expect`. Paket nije instaliran. [@vitest/eslint-plugin](https://www.npmjs.com/package/@vitest/eslint-plugin)

### Nezavisni pregled

- Model bez vanjske povratne informacije slabo ispravlja sam sebe, a ponekad „performance even degrades after self-correction”. [LLMs Cannot Self-Correct Reasoning Yet](https://arxiv.org/abs/2310.01798)
- Model obučen za kritiku nađe više grešaka od plaćenih ljudskih recenzenata, ali izmišlja greške. Tim čovjeka i modela izmišlja manje. [LLM Critics Help Catch LLM Bugs](https://arxiv.org/abs/2407.00215)
- U jednoj firmi recenzent zasnovan na modelu dobio je 73,8 % prihvaćenih komentara, a prosječno zatvaranje zahtjeva produžilo se s 5 h 52 min na 8 h 20 min. [Automated Code Review In Practice](https://arxiv.org/abs/2412.18531)
- Claude Code upozorava: „A reviewer that's asked to find problems will always find _something_”, pa preporučuje recenziju prema opisu zadatka uz „skip style”. Hookovi tipa `prompt` i `agent` pitaju drugi model, pa „it isn't deterministic either”. [Claude Code: best practices](https://code.claude.com/docs/en/best-practices#review-against-your-spec)
- Anthropic preporučuje „the simplest solution possible”, a petlju ocjenjivača i izvršioca samo „when we have clear evaluation criteria”. [Building effective agents](https://www.anthropic.com/engineering/building-effective-agents)

### Kontekst i AGENTS.md

- Datoteke s uputama uglavnom ne podižu uspjeh agenata, a trošak raste za više od 20 %. Agenti upute dobro slijede. Pregled repozitorija u uputama nije pomogao, a korisne su upute o nestandardnim pravilima projekta. [Evaluating AGENTS.md](https://arxiv.org/abs/2602.11988)
- Claude Code kaže da svaki red u `CLAUDE.md` uzima pažnju na svakom zadatku. Opis arhitekture i rasporeda tamo ne treba jer „Claude reads the repo itself”. Pravilo bez izuzetka ide u hook, a skup takvih pravila treba ostati mali. [Claude Code: best practices](https://code.claude.com/docs/en/best-practices#keep-claude-md-short)
- OpenAI drži `AGENTS.md` na oko 100 redova, kao sadržaj s pokazivačima: „A giant instruction file crowds out the task, the code, and the relevant docs.” [Harness engineering](https://openai.com/index/harness-engineering/)
- Codex spaja `AGENTS.md` od korijena do radnog direktorija i staje na `project_doc_max_bytes`, „32 KiB by default”. [AGENTS.md za Codex](https://learn.chatgpt.com/docs/agent-configuration/agents-md)
- Anthropic preporučuje „smallest possible set of high-signal tokens” i nekoliko kanonskih primjera umjesto dugog popisa rubnih slučajeva. [Effective context engineering](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)
- Claude Code reže tekst koji hook vrati na 10 000 znakova i ostavi putanju do datoteke s pregledom prvih 2 000. [Hooks](https://code.claude.com/docs/en/hooks)

## 3. Prijedlozi po redu

Oznaka „iz sesija” znači da je problem viđen u stvarnim projektima. Oznaka „iz izvora” znači da ga podržavaju samo izvori iz odjeljka 2. Trošak je vrijeme koje prijedlog dodaje i lažne prijave koje može dati.

1. **Gate sudi samo izmjene svoje sesije.** Iz sesija. Problem: 93 od 156 blokiranih poteza palo je na tuđem poslu ili na izlazu alata. Isti uzrok daje i većinu poteza završenih bez popravke. Agent koji uči da blokada nije njegova lakše prestane čitati blokade. Šta izgraditi: zadatak u stanju sesije pamti putanje koje je sesija sama mijenjala, one iz Edit, Write i `apply_patch` i one koje je promijenila njena komanda u ljusci. Done gate blokira samo na njima i na datotekama koje ih uvoze, a ostale izmjene navede bez blokade. Datoteke: `core/hooks/handle.ts`, `core/gates/repair-budget.ts`, `core/gates/done-gate.ts`. Trošak: bez dodatnog vremena. Rizik je izmjena koju hookovi ne vide, a nju i dalje hvataju pre-push i CI. Dokaz: test prihvatanja s dvije sesije u jednom checkoutu, pa manje poteza „Checks still failing” u zapisniku.
2. **Linter i poslije izmjene kroz ljusku.** Iz sesija. Problem: u devet od deset projekata većina izmjena koda ide kroz `sed`, `perl` ili Python, a tada ne radi linter, nego samo revizija. Šta izgraditi: grana za Bash u `core/hooks/handle.ts` pokreće `fastGate` nad izvornim datotekama koje je komanda promijenila, kao poslije Edit. U `guides/common.md` jedan red: kod se mijenja alatima za izmjenu, a ne skriptom u ljusci. Trošak: oko 1,6 s po komandi koja promijeni izvornu datoteku, izmjereno na praznom predlošku. Dokaz: udio nalaza koji prvi put stižu na kraju poteza pada.
3. **250 redova bez brisanja komentara.** Iz sesija. Problem: 40 brisanja komentara poslije `max-lines`, 22 datoteke na tačno 250 redova u jednoj aplikaciji i oko 10 nalaza recenzije o izgubljenim pravilima. Poruka za `oxc` čak kaže „blank lines and comments count”, a poruka ESLinta nema uputu. Šta izgraditi: `max-lines` sa `skipComments: true` u `presets/eslint-rules.ts` i u `tools/oxc.ts`, uz poruku koja kaže da se dijeli po odgovornosti. Granica i dalje broji prazne redove. Red o veličini u `guides/common.md` se mijenja u istom commitu. Trošak: nula. Datoteke s mnogo komentara mogu narasti. Dokaz: u Electron aplikaciji raspored redova više ne raste prema 250, a recenzije ne prijavljuju izbrisane komentare.
4. **Pravilo protiv komentara o procesu.** Iz sesija. Problem: oko 1 500 komentara u jednoj aplikaciji i 71 jasan slučaj u uzorku navode red specifikacije, putanju plana, krug recenzije ili broj zadatka umjesto razloga. Takav komentar opisuje istoriju rada i zastari čim plan završi. Upravo takve komentare agenti kasnije režu. Šta izgraditi: pravilo sadržaja `process-comment` u `core/audit/content-rules.ts`. Ono gleda komentare s putanjom `docs/superpowers/`, `docs/plans/` ili sličnom, s „spec” i brojem reda, i s „ruling”, „task”, „phase” ili „review round” uz broj. Testovi i dokumenti su izuzeti. Poruka kaže da istorija ide u commit ili plan, a komentar kaže zašto kod radi tako. Trošak: jedan regularni izraz po upisu. Lažne prijave su moguće u kodu koji se bavi samim zadacima ili recenzijama. Dokaz: proba na deset projekata, pa pad broja u novim izmjenama.
5. **Veličina `AGENTS.md` za Codex.** Iz sesija. Problem: u jednom projektu `AGENTS.md` ima 82 KB, a pravila harness-a počinju iza 47 000. bajta. Codex tamo ne vidi provjere. Šta izgraditi: pravilo revizije uz `agents-block` u `core/init/agents/agents-rule.ts`. Ono prijavi `AGENTS.md` veći od 32 KiB i blok harness-a koji ne počinje na vrhu datoteke. Trošak: čitanje jedne datoteke. Dokaz: jedinični test, pa prijava u tom projektu.
6. **Četiri ugrađena pravila složenosti.** Iz sesija. Problem: 16 jasnih i 12 graničnih predugačkih ili dubokih funkcija u uzorku. Predugačka funkcija je i najčešća loša osobina koda iz modela. Šta izgraditi: u `presets/eslint-rules.ts` `max-depth` 4, `max-params` 5, `complexity` 20 i `max-lines-per-function` 80 samo za `.ts`, bez testova. Granice idu u `shapes/limits.ts` uz 250 redova. Sva četiri su u ESLintu 9.39.5, bez nove zavisnosti. Trošak: zanemarljiv u lintu. Stara datoteka koju agent dotakne počne blokirati, pa mala izmjena može postati podjela funkcije. Shema postavki oxlinta 1.87.0 imenuje sva četiri pravila, pa ih i oblik s `oxc` može dobiti. Dokaz: broj pogodaka na deset projekata ostaje blizu tabele iz odjeljka 1, a pročitani pogoci su stvarni.
7. **Testovi koji ne mogu pasti.** Iz sesija i iz izvora. Problem: 163 nalaza o testovima, 43 izmijenjene grane bez testa i 17 testova koji prolaze i s pogrešnim kodom. Šta izgraditi: StrykerJS u postepenom načinu nad izmijenjenim datotekama u `domain/`, kao korak u `check ci`, a ne na kraju poteza. Preživjeli mutant postaje nalaz s datotekom i redom. To je nova zavisnost (`@stryker-mutator/core` i `@stryker-mutator/vitest-runner` 10.1.1), pa traži odluku korisnika. Trošak: minute po pokretanju u CI-ju, zavisno od broja mutanata. Mutant koji ne mijenja ponašanje daje lažnu prijavu. Dokaz: pokretanje na tri zadatka iz recenzija s testom koji prolazi i s pogrešnim kodom.
8. **`catch` koji odbaci grešku mora reći zašto.** Iz sesija. Problem: 48 nalaza recenzija o odbrambenom kodu, od toga 23 o praznom rezultatu umjesto greške, i 16 jasnih slučajeva u uzorku. Oko pola takvih `catch` blokova u uzorku ima komentar s razlogom, na primjer rezervni put pri parsiranju. Šta izgraditi: pravilo sadržaja u `core/audit/content-rules.ts` za `catch` koji ne koristi grešku, ne zapiše je i ne baci dalje, a nema komentar u svom tijelu. Komentar je tu jedini dozvoljeni izuzetak, jer isključivanje pravila nije dozvoljeno. Uz to `@typescript-eslint/no-unnecessary-type-assertion`, koje je dalo 13 pogodaka, svi stvarni. Trošak: zanemarljiv. Dokaz: proba na deset projekata i čitanje svih prijava.
9. **knip bez testova kao korisnika.** Iz sesija. Problem: tri pomoćne funkcije bez pozivaoca u produkciji preživjele su preko testova. Šta izgraditi: drugi prolaz `knip --production` u gate-u, uz oznaku `!` na ulazima u `presets/knip.ts`. U `guides/common.md` red: zadatak koji doda izvoz doda i njegov prvi poziv. Trošak: još jedan prolaz knip-a. Dokaz: tri poznata slučaja daju prijavu.
10. **Popis izvoza bez gubitka pri rezu.** Iz sesija, slab dokaz. Problem: tri od deset popisa dostižu 8 KB, a rez odsiječe kraj. U uzorku je 11 pomoćnih funkcija iste namjene s drugačijim tijelom, koje ni jscpd ni provjera istog tijela ne vide. Šta izgraditi: u `shapes/next-modules.ts` `shared/lib` ide prvi, a kad popis ne stane, za ostatak modula ostaju samo imena modula i javnih datoteka. Trošak: nula. Dokaz: jedinični test popisa većeg od 8 KB.
11. **Uvoz zajedno s prvom upotrebom.** Iz sesija. Problem: 819 nalaza `no-unused-vars` odmah poslije upisa u jednom projektu, od kojih je najmanje 146 bio uvoz upisan prije upotrebe. Šta izgraditi: red iz dijela za razvoj harness-a prelazi u `guides/common.md`. Trošak: jedan red. Dokaz: manje takvih nalaza po sesiji.

## 4. Šta ne raditi

- **Model kao sudija na kraju poteza.** Hook tipa `prompt` ili `agent` nije deterministički i ima zadano ograničenje od 30 ili 60 sekundi. Recenzent koji traži probleme uvijek nešto nađe, a kritičar izmišlja greške. Projekti već imaju 852 prve recenzije u planovima, pa bi gate ponovio njihov posao. Korisnije je ono što OpenAI radi: nalaz koji se ponavlja kroz recenzije postaje pravilo. Prijedlozi 3, 7 i 8 su nastali upravo tako.
- **Hook koji traži plan prije pisanja.** Gotovo sve sesije s izmjenama u više datoteka već imaju plan prije prvog upisa. Šest nalaza recenzija su greške koje je propisao sam plan, pa plan ne jamči kvalitet. Takav hook bi dodao samo trenje.
- **Pravilo za udio komentara ili za prepričavanje koda.** Recenzije broje 17 takvih nalaza od 855. Sesije pokazuju suprotan problem: agenti brišu korisne komentare. Pravilo protiv komentara bi pojačalo brisanje. Prijedlog 4 gađa samo komentare o procesu, koje je lako prepoznati.
- **Duži `AGENTS.md`.** Upute uglavnom ne podižu uspjeh, a trošak raste za više od 20 %. Blok harness-a već ima od 9 do 19 KB, a `common.md` 44 od dozvoljenih 45 redova. Svaki novi red u vodiču traži da se drugi skrati. Pravilo bez izuzetka ide u kod, a ne u vodič.
- **Cijeli preporučeni skup eslint-plugin-sonarjs.** Paket donosi vlastiti TypeScript, 15 zavisnosti i licencu LGPL-3.0. Većina njegovih pravila nije viđena kao problem u projektima. Zaključak: ugrađeni `complexity` i `max-depth` zajedno pokrivaju grananje i ugnježđavanje, glavno što mjeri `cognitive-complexity`.
- **`no-unnecessary-condition` i `prefer-nullish-coalescing`.** Izgledaju kao lijek za odbrambeni kod. Na deset projekata dala su 577 i 441 pogodak, uglavnom šum. Prvo prijavljuje ispravan `?? ""` kad TypeScript ne zna da element niza može nedostajati.
- **Mutaciono testiranje na kraju svakog poteza.** Po procjeni traje minute, a gate na kraju poteza ima 300 sekundi za sve korake. Mjesto mu je u CI-ju, nad izmijenjenim datotekama.
- **Zabrana praznih imena za identifikatore.** Recenzije broje 9 nalaza o imenima. Popis zabranjenih imena za varijable dao bi mnogo lažnih prijava, a izuzetak u kodu nije dozvoljen.
- **Novo pravilo bez probe.** U zapisnicima svih projekata korisnik je samo jednom označio blokadu kao lažnu, pa zapisnik ne mjeri lažne prijave. Prije uključivanja novo pravilo treba pokrenuti na deset projekata i pročitati uzorak prijava.

## Šta nije provjereno

- Kategorije recenzija razvrstali su agenti čitači. Isti nalaz se može brojati dva puta kad se recenzija zadatka i završna recenzija preklapaju.
- Odgovori agenata poslije blokade su razvrstani pravilima i ručnim čitanjem 61 poteza. Drugi čitalac bi mogao pomjeriti nekoliko slučajeva.
- U prvobitnom uzorku za Codex je poznat samo broj sesija u jednom projektu. Kasnije je pregledan zapis nove sesije za podjelu punog foldera.
- Još nije izmjereno koliko provjera poslije komande u ljusci usporava rad na velikom projektu. Vrijeme je mjereno samo na praznom predlošku.
- Nije izmjereno koliko su se na duži rok promijenili broj blokada zbog tuđih izmjena i učestalost brisanja komentara.

[Provjere od 11. decembra 2026.](../../what-was-run.md#code-quality-rules) obuhvatile su izmjene kroz ljusku, rad u istom projektu i podjelu punog foldera. Pokazale su i zašto još nema pouzdane procjene trajanja mutacionog testiranja u CI-ju.

| Proba                                               | Ishod i granica provjere                                                                                                                                                                                                        |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Po 2 istovremene sesije u 2 svježa Next.js projekta | U oba projekta greška je blokirala samo sesiju koja ju je napisala. Provjera je obuhvatila i rad podagenta. Druga sesija nije pisala dok je trajala komanda u ljusci.                                                           |
| Po 2 zadatka za Claude Code i Codex                 | Oba su podijelila foldere po temi prije upisa 11. datoteke. Nijedan nije dobio `folder-size`. Samo je Codex otvorio vodič, jednom. Oba alata su kasnije prikazala vještinu na spisku. Nije provjereno hoće li je sami otvoriti. |
| StrykerJS u 3 radna prostora istog projekta         | Ni u jednom nije uspio učitati postavke za Vitest. Poslije popravke proba na tom projektu nije ponovljena.                                                                                                                      |
| Selidba glavnog procesa Electron aplikacije         | StrykerJS je prvo prekoračio vremensko ograničenje na 27 premještenih datoteka. Poslije popravke nije ostala nijedna za provjeru.                                                                                               |
