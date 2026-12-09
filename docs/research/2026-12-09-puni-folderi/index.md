---
title: Puni folderi i dubina rasporeda
nav_order: 13
parent: Reference
---

# Puni folderi i dubina rasporeda

Vrijedi uraditi dvije stvari. Prva: nalaz `folder-size` treba da kaže kako se folder dijeli, a ne samo gdje je podjela dozvoljena. Druga: glavni proces Electron aplikacije treba da primi drugi nivo foldera. Moduli u ostalim oblicima imaju dovoljno dubine. Skill koji bi nosio pravila rasporeda ne vrijedi praviti. Korisnik je odlučio dvije stvari drugačije od ove preporuke: glavni proces dobija module umjesto drugog nivoa foldera, a `shared/lib/` dobija jedan podfolder oblasti.

Pitanje je bilo da li harness-u treba skill s uputstvima za raspored foldera i arhitekturu, i da li oblicima treba više nivoa foldera.

Činjenice su provjerene 9. decembra 2026 na kodu harness-a, commit `bb7e0ec`. Projekti su prebrojani skriptom [scan.py.txt](scan.py.txt), koja samo čita. Ona broji izvorne datoteke bez testova, bez `tooling/` i bez generisanog shadcn koda. Rečenica koja počinje sa „Zaključak:” je tumačenje ovog istraživanja.

## Šta je pokazao jedan Electron projekat

Agent je 8. decembra 2026 ocijenio raspored foldera jednog Electron projekta pod harness-om. Glavni proces tog projekta ima 159 datoteka u 25 foldera oblasti. Nalazi:

- Kod jedne oblasti, alata za probe, stoji u četiri foldera jedan pored drugog. Tri nose isto ime s različitim nastavkom.
- Migracije baze su folder s jednom datotekom, pored foldera baze.
- Jedanaest parova foldera glavnog procesa uvozi kod jedan iz drugog.
- Dva modula ekrana služe kao zajednička biblioteka. Jednu konstantu iz jednog od njih drugi moduli uvoze na deset mjesta.
- Devetnaest foldera je tačno na granici od 10 datoteka.

## Šta agent danas dobije

Nalaz `folder-size` nastaje u [path-rules.ts](https://github.com/sladjanstojcic/next-harness/blob/main/tooling/harness/core/audit/path-rules.ts). Poruka je broj datoteka i jedna rečenica oblika, `folderGuidance`. Za Electron ta rečenica glasi: „Use one area subfolder (in src/main/, src/shared/, or a module's components/ or domain/), or split a new modules/<module>/”.

Rečenica ne zavisi od foldera koji je pun. Kad je pun `src/main/db/`, agent pročita da napravi podfolder oblasti. Raspored to odbija pravilom `nesting`, jer `src/main/` prima jedan nivo. Agentu ostaje novi folder pored punog, pa nastaje `db-migrations/` pored `db/`.

Poruka nigdje ne kaže po čemu se dijeli. Plan „Code quality rules” već dodaje takav savjet za predugačku datoteku. Za pun folder ga nema.

## Brojanje na devet projekata

| Projekat | Oblici                              | Izvornih datoteka | Foldera na granici | `shared/lib` na granici |
| -------- | ----------------------------------- | ----------------- | ------------------ | ----------------------- |
| A        | electron-vite                       | 561               | 19                 | da                      |
| B        | next-modules, pocketbase            | 633               | 10                 | ne, 9 datoteka          |
| C        | vite-spa, package                   | 518               | 14                 | da                      |
| D        | next-modules                        | 367               | 8                  | da                      |
| E        | next-modules, node-service, package | 287               | 3                  | ne                      |
| F        | vite-spa, node-service              | 270               | 2                  | ne                      |
| G        | next-modules, node-service, package | 243               | 3                  | ne                      |
| H        | next-modules                        | 154               | 4                  | da                      |
| I        | next-modules, node-service, package | 145               | 1                  | ne                      |

- **Folderi istog imena s nastavkom.** Unutar modula i unutar `shared/` ih nema ni u jednom projektu osim A. U projektu A su tri takve grupe u `src/main/` i dvije u `src/shared/`.
- **Puni podfolderi oblasti.** Sedam ih je, u pet projekata, na primjer `components/table/`. Nijedan nema folder s nastavkom pored sebe.
- **Ravan `shared/lib/`.** Na granici je u četiri od devet projekata. Samo u projektu A se vidi posljedica: zajednički kod u modulu ekrana.

Projekat s oblikom `node-client-server` ima 82 datoteke i listu zatečenog stanja, pa ne pokazuje ništa o dubini. Projekat na Makerkit-u nije poređen, jer su njegovi puni folderi kod samog kita.

## Zašto samo glavni proces Electrona

Modul u oblicima `next-modules`, `vite-spa` i `node-service` ima tri nivoa grupisanja: modul, dio modula kao što je `components/`, i podfolder oblasti. Glavni proces Electrona ima jedan: `src/main/<oblast>/`. On nema module, pa svaka nova cjelina postaje novi folder na istom nivou.

Zaključak: glavni proces dobija drugi nivo, `src/main/<oblast>/<dio>/`. Moduli u ostalim oblicima ostaju kakvi jesu, jer brojanje ne pokazuje podjelu po broju ni u jednom od njih.

## Odluka o modulima u glavnom procesu

Ovo istraživanje je preporučilo drugi nivo foldera, jer je mala izmjena. Korisnik je 9. decembra 2026 odlučio da glavni proces dobije module, kao što ih ima oblik `node-service`: `src/main/modules/<modul>/` s javnim ulazom `index.ts`, datotekom `handlers.ts` za kanale i folderima `domain/` i `data/`. Pored modula stoje `src/main/app/` za prozor i prijavu kanala i `src/main/lib/` za pomoćni kod. Moduli daju ono što drugi nivo foldera ne daje: jedan ulaz po cjelini i pravilo da se cjeline uvoze samo kroz njega. Cijena je da postojeći Electron projekat mora preseliti glavni proces.

## Odluka o `shared/lib/`

Ovo istraživanje je preporučilo da `shared/lib/` ostane ravan, jer se posljedica vidi u jednom projektu. Korisnik je 9. decembra 2026 odlučio drugačije: `shared/lib/` dobija jedan podfolder oblasti u četiri oblika koja ga imaju, uz poruku koja kaže kako se koristi. Razlog je da svaki projekat prije ili kasnije dođe do granice, a četiri su već na njoj. `shared/hooks/` i `src/lib/` u paketu ostaju ravni.

## Zašto ne skill

- **Blok u `AGENTS.md` je uvijek učitan.** Skill se učita samo kad agent procijeni da mu treba.
- **Nalaz stiže u pravom trenutku.** Agentu uputstvo treba kad je folder pun, a tada nalaz `folder-size` stiže uvijek.
- **Dugo uputstvo može biti datoteka.** Poruka nalaza imenuje `tooling/harness/guides/full-folder.md`. Tu datoteku čita svaki agent, stiže uz harness, zaključana je i ne traži korak u `init`.

Zaključak: skill bi bio druga kopija istog teksta, s korakom instalacije za svakog agenta posebno.

## Šta nije provjereno

- Nijedna izmjena nije isprobana. Nije izmjereno da li agent otvori datoteku koju poruka imenuje. Plan to mjeri na živoj sesiji.
- Nije provjereno da li je neki od jedanaest parova foldera i krug između datoteka, koji bi pravilo `no-circular` prijavilo.
- Ocjena projekta A je rad jednog agenta. Parove je tražio skriptom nad uvozima i nije čitao svaku datoteku.
- Nije provjereno da li neko pravilo u `presets/` hvata `shared/lib/` samo na jednom nivou. Plan to čita kao prvi korak zadatka.
- Nije izmjereno koliko rada traži selidba glavnog procesa u module na stvarnom projektu. Plan to mjeri na kopiji jednog projekta.

## Datoteke

- [scan.py.txt](scan.py.txt): skripta koja broji datoteke po folderu i traži foldere istog imena s nastavkom.
