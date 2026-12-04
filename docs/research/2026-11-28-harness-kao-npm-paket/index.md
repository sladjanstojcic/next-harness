---
title: Distribucija harness-a kroz npm
parent: Reference
nav_order: 8
---

# Distribucija harness-a kroz npm

Za projekte koji pojedinačno usvajaju i ažuriraju harness ima smisla izdati postojeći CLI kao verzionisan razvojni paket. Projekat bi birao tačnu verziju i pregledao izmjene svojih uputa i konfiguracije pri nadogradnji.

## Kako projekat danas dobije harness

CLI već ima naredbe za postavljanje projekta, provjeru arhitekture i pokretanje svih provjera. Njegov paket je označen sa `"private": true`, bez verzije i bez polja `bin` za izvršnu naredbu. Danas se izvorni kod dodaje kroz Git subtree. Između dva poziva naredbe `init` instaliraju se zavisnosti. Pri nadogradnji projekat preuzima novu kopiju preko Gita i ponovo pokreće `init`. [CLI](https://github.com/sladjanstojcic/next-harness/blob/958d936/tooling/harness/cli.ts#L109-L175) · [Manifest](https://github.com/sladjanstojcic/next-harness/blob/958d936/tooling/harness/package.json) · [Sadašnji postupak](https://github.com/sladjanstojcic/next-harness/blob/958d936/README.md#add-it-to-an-existing-project)

## Šta se mora sačuvati

- **Izvršavanje.** Ista privremena TypeScript datoteka s deklaracijom tipa pokrenuta je dvaput na Node.js 24.19.0. Iz direktorija `tooling/demo` ispisala je `ok`. Iz direktorija `node_modules/demo` prijavila je `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`. Node dokumentuje “refuses to handle TypeScript files under folders within a `node_modules` path”. Objavljeni paket zato treba da isporuči izvršni kod kao JavaScript, kao i postavke alata, vodiče i početne datoteke koje koristi pri radu. [Node.js dokumentacija](https://nodejs.org/docs/latest-v24.x/api/typescript.html#type-stripping-in-dependencies)
- **Svjež klon.** Danas je ulaz za provjere dostupan u Gitu prije instalacije zavisnosti. Ako nedostaju zavisnosti, provjera prije rada može uputiti agenta na instalaciju. Pri prelasku na npm zadržati mali ulaz u Gitu koji čuva to ponašanje i zatim poziva verziju instaliranu u projektu. Provjeriti i rad u izdvojenoj radnoj kopiji. [Sadašnji ulaz](https://github.com/sladjanstojcic/next-harness/blob/958d936/tooling/harness/cli.ts#L6-L32) · [Naredbe koje se upisuju u projekat](https://github.com/sladjanstojcic/next-harness/blob/958d936/tooling/harness/core/init/wiring.ts)
- **Novi zajednički paket.** Harness već opisuje raspored `packages/<ime>`. Naredba koja pravi takav paket treba da koristi ta postojeća pravila. Izdavanje samog harness-a preko npm-a i automatizovanje nastanka novog paketa mogu se uvesti zasebno. [Raspored zajedničkog paketa](../../packages.md)

## Kako donijeti odluku

Prije objave spakovati lokalnu arhivu i instalirati baš tu arhivu u probni projekat. Provjeriti prvo postavljanje, svjež klon prije i poslije instalacije, zaustavljanje namjerno pogrešnog uvoza i prelazak na sljedeću verziju uz očuvanje postavki projekta. Ovdje je izvršena samo navedena proba pokretanja TypeScript datoteke. Npm paket i postupak migracije su prijedlog.
