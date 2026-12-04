---
title: Granice poslovnih modula
nav_order: 7
parent: Reference
---

# Granice poslovnih modula

U Next.js projektu jedna poslovna cjelina ima svoj direktorij u `src/modules/`. Drugi moduli koriste imenovane izvoze kroz javne ulaze. Vodič za taj raspored izričito traži “Modules import each other without cycles.” [Vodič u pregledanoj verziji](https://github.com/sladjanstojcic/next-harness/blob/958d936/tooling/harness/guides/next-modules.md#L27-L36)

Na početku sesije agent dobije popis javnih izvoza s uputom “Reuse these public APIs before adding code.” U ovoj sesiji je dostupna i lična vještina `codebase-design` za oblikovanje odgovornosti i javnog sučelja modula. Projekat agentima prenosi pravila preko vodiča i popisa izvoza. [Izvor popisa](https://github.com/sladjanstojcic/next-harness/blob/958d936/tooling/harness/core/code-index.ts#L42)

## Šta provjera prepoznaje

Pokrenut je instalirani dependency-cruiser s pravilima za Next.js nad privremenim primjerom. Dva poslovna modula imaju nezavisne javne ulaze. Komponenta za narudžbe koristi javni izvoz naplate, a komponenta za naplatu koristi javni izvoz narudžbi. Oba uvoza su razriješena. Nijedna pojedinačna datoteka posredno ne uvozi samu sebe.

| Primjer                                                     | Rezultat provjere zavisnosti |
| ----------------------------------------------------------- | ---------------------------- |
| Oba modula koriste javne ulaze onog drugog                  | Bez nalaza                   |
| Komponenta naplate direktno uvozi internu datoteku narudžbi | Prijava `module-public-api`  |

Pravilo `no-circular` traži `"to": { "circular": true }` u grafu datoteka. Probom je provjerena samo provjera zavisnosti. [Pravila za Next.js](https://github.com/sladjanstojcic/next-harness/blob/958d936/tooling/harness/presets/dependency-cruiser.json#L3-L21)

U jednoj postojećoj Next.js aplikaciji grupisani su razriješeni uvozi po poslovnom modulu. Izostavljeni su uvozi iz testova. Među 11 modula i 18 različitih usmjerenih veza nije pronađen ciklus bilo koje dužine. Uzorak obuhvata jednu aplikaciju.

## Prijedlog

Za Next.js provjeriti i graf poslovnih modula. Svaki razriješeni uvoz između dva različita modula daje vezu. Ako veze zatvore krug, agent treba dobiti cijeli lanac i datoteke koje ga stvaraju. Postojeće pravilo za datoteke ostaje korisno i unutar jednog modula. Prije uvođenja odrediti kako tretirati uvoze koji služe samo za tipove.

U vodič za agente dodati pitanje kojem modulu pripada poslovno pravilo i koji postojeći javni izvoz već služi pozivaocu. Opravdanost nove granice prosuđuje se prema poslovnom zahtjevu. Ta odluka traži pregled i kad su svi uvozi dozvoljeni.
