---
title: Tri provjere za TypeScript
parent: Reference
nav_order: 6
---

# Tri provjere za TypeScript

Prvo uključiti ESLint pravilo koje otkriva kada funkcija vrati `Promise` pozivaocu koji ga neće čekati. Provjeru pristupa nizu po indeksu uključiti u novim projektima, a u postojećim prvo izmjeriti koliko izmjena traži. Zabrana izričitog isključivanja provjere parametara funkcije ima najniži prioritet.

Mjerenja su obavljena 28. novembra 2026. Predložak koristi TypeScript 6.0.3, ESLint 9.39.5 i typescript-eslint 8.72.1. [Verzije u predlošku](https://github.com/sladjanstojcic/next-harness/blob/958d936/package.json)

## Kada pozivalac zanemari rezultat asinhrone funkcije

Postojeće pravilo `no-floating-promises` prihvatilo je oba primjera u probi. Dodatno pravilo `@typescript-eslint/no-misused-promises` prijavilo je oba. [ESLint pravila predloška](https://github.com/sladjanstojcic/next-harness/blob/958d936/tooling/harness/presets/eslint-rules.ts#L169-L182)

- **Filtriranje.** U izrazu `ids.filter(enabled)`, funkcija `enabled` vraća `Promise<boolean>`. Metoda `filter` odmah vidi objekat koji smatra istinitim. U probi je zadržala oba elementa iako je rezultat obje provjere bio `false`.
- **Čuvanje.** U izrazu `ids.forEach(save)`, funkcija `save` vraća `Promise<void>`. Metoda `forEach` zanemaruje taj rezultat. Završetak petlje zato ne garantuje da je čuvanje završilo.

| Gdje je pravilo pokrenuto                                              | Pregledane datoteke | Nalazi                                |
| ---------------------------------------------------------------------- | ------------------: | ------------------------------------- |
| Predložak, u direktorijima `src`, `tooling/harness`, `scripts` i `e2e` |                 290 | 0                                     |
| Direktorij `src` jedne Next.js aplikacije                              |                 199 | 1, bez grešaka koje prekidaju analizu |

U aplikaciji dugme poziva asinhronu funkciju kroz JSX atribut koji očekuje funkciju s povratnim tipom `void`. Rezervna grana te funkcije čeka upis u međuspremnik i lokalno ne obrađuje odbijeni `Promise`. Greška u pregledaču nije reprodukovana. Preporuka se odnosi na ESLint. U projektima s alatom `oxc` harness pokreće oxlint bez podataka o tipovima. [Ograničenja alata](../../limitations.md)

Autori ovako opisuju pravilo. “Disallow Promises in places not designed to handle them.” [Dokumentacija za no-misused-promises](https://typescript-eslint.io/rules/no-misused-promises/)

## Kada niz nema traženi element

Sa samom postavkom `strict`, TypeScript je prihvatio `rows[0].trim()` za niz tekstualnih vrijednosti koji može biti prazan. Nakon uključivanja `noUncheckedIndexedAccess` prijavio je da prvi element može biti `undefined` (TS2532). Predložak već uključuje ovu opciju, ali provjera konfiguracije koju harness primjenjuje pri usvajanju ne traži je. [Postavka predloška](https://github.com/sladjanstojcic/next-harness/blob/958d936/tsconfig.json#L24) i [provjera konfiguracije](https://github.com/sladjanstojcic/next-harness/blob/958d936/tooling/harness/core/audit/tsconfig/tsconfig-rules.ts#L17-L29)

U osam lokalnih primjeraka projekata pregledane su postavke koje stvarno važe nakon nasljeđivanja. Od jedanaest konfiguracija koje provjeravaju izvorne datoteke, šest nije imalo uključenu provjeru indeksa. Probno uključivanje u jednoj postojećoj Next.js aplikaciji pokazalo je zašto je važno prvo izmjeriti posljedice.

| Provjera iste aplikacije |                         Broj prijava prevodioca |
| ------------------------ | ----------------------------------------------: |
| Prije uključivanja       |                     8 postojećih prijava TS2304 |
| Nakon uključivanja       |                                              51 |
| Dodatne prijave          | 43 (6 TS2345, 5 TS2322, 15 TS2532 i 17 TS18048) |

Proba nije mijenjala aplikaciju. Broj prijava pokazuje koliko mjesta treba pregledati u toj aplikaciji.

Dokumentacija navodi ovaj učinak. “Turning on `noUncheckedIndexedAccess` will add `undefined` to any un-declared field in the type.” [Dokumentacija za noUncheckedIndexedAccess](https://www.typescriptlang.org/tsconfig/noUncheckedIndexedAccess.html)

## Kada funkcija prihvata uži tip nego što joj pozivalac može predati

Postavka `strict` već uključuje `strictFunctionTypes`. Harness je u probi prihvatio konfiguraciju koja je izričito isključuje. Tada je prevodilac prihvatio funkciju koja zahtijeva izvedeni tip `Child`, iako joj pozivalac smije predati bilo koju vrijednost osnovnog tipa `Base`. Nakon ponovnog uključivanja provjere odbio je isti poziv (TS2345). Ova provjera ima izuzetak za funkcije deklarisane kao metode. [Provjera konfiguracije](https://github.com/sladjanstojcic/next-harness/blob/958d936/tooling/harness/core/audit/tsconfig/tsconfig-rules.ts#L17-L26)

Svih jedanaest pregledanih konfiguracija već je imalo uključenu provjeru parametara. Zabrana vrijednosti `strictFunctionTypes: false` spriječila bi buduće slabljenje te zaštite.

Dokumentacija izdvaja ograničenje. “the setting only applies to functions written in function syntax, not to those in method syntax”. [Dokumentacija za strictFunctionTypes](https://www.typescriptlang.org/tsconfig/strictFunctionTypes.html)
