---
title: "A Node command and service: the rules"
nav_order: 8
parent: Adopt it
---

# A Node command and service: the rules

The rules of the [`node-client-server` shape](node-client-server.md), with the lines the harness printed. The
shape's own messages end with "(client-server layout)"; ESLint's built-in rules and dependency-cruiser's summary
lines do not. The lines below were printed by the to-do tool of
[the adoption steps](node-client-server.md#adopt-it-step-by-step), with each rule broken once, on 2026-12-10 and
2026-12-11; `tsconfig-node` is from the shape's first run, and its message has not changed since.

## Paths

The hook denies the write before the file exists, and the audit reports a file that is already there. The hook's
lines, for `bin/todo.ts`, `src/main.ts`, `src/server/store/todo-list.ts`, `src/client/setup/args.ts`,
`src/server/modules/todo/store.ts`, `src/client/modules/todo/handlers.ts`,
`src/server/modules/todo/data/disk/file/x.ts`, `src/client/lib/utils/text.ts`, `test/todo-list.test.ts`,
`src/server/modules/todo/domain/rank.int.test.ts`, `src/client/a.mjs`, `src/client/view.tsx`, `src/shared/todo.json`
and `src/server/modules/todo/domain/rank.mts`:

```text
src-shape: bin/ is gone: each program's entry belongs at the top of its side, src/client/<program>.ts or src/server/<program>.ts, and package.json bin names it there (client-server layout)
src-shape: src/ takes client/, server/ and shared/ only: each program's entry belongs at the top of its side, the command's code in src/client/, the service's code in src/server/, the contract both use in src/shared/, and each test beside its source (client-server layout)
src-shape: src/server/ takes its entries, app/, modules/<module>/ and lib/: a feature and its request handlers belong in src/server/modules/<module>/ (handlers.ts, domain/, data/), the listeners and the registration of handlers in src/server/app/, and helpers every module uses in src/server/lib/ (client-server layout)
src-shape: src/client/ takes its entries, app/, modules/<module>/ and lib/: a feature and its commands belong in src/client/modules/<module>/ (commands.ts, domain/, data/), the reading of arguments in src/client/app/, and helpers every module uses in src/client/lib/ (client-server layout)
module-shape: Place module code in domain/ or data/; expose it through index.ts, beside handlers.ts, types.ts and schemas.ts (client-server layout)
module-shape: A command module has no handlers.ts: the service's handlers belong in src/server/modules/<module>/handlers.ts (client-server layout)
nesting: domain/ and data/ permit one area subfolder. Split a new src/server/modules/<module>/ for more depth (client-server layout)
generic-folder: Name the src/client/lib/ subfolder after its area (e.g. setup/, listeners/); code used across areas belongs in src/client/lib/ itself (client-server layout)
test-place: Put the test beside its source as <name>.test.ts, and a stand-in tests share beside the code it stands in for as <name>.fixture.ts (client-server layout)
test-place: Put a test that starts a program or opens a socket beside the data/ or app/ file it tests, or beside the program's entry at the top of its side, as <name>.int.test.ts (client-server layout)
js-file: Use TypeScript (.ts); only a tool config that cannot be TypeScript may be JavaScript (client-server layout)
file-name: Neither program renders UI: use .ts files; each program's entry belongs at the top of its side, the command's code in src/client/, the service's code in src/server/, the contract both use in src/shared/, and each test beside its source (client-server layout)
file-name: Keep src/shared/ for pure TypeScript (.ts); a data file belongs in a module's data/ (client-server layout)
file-name: Keep domain/ for pure TypeScript (.ts); a data file belongs in a module's data/ (client-server layout)
```

A server module has no `commands.ts`, with the mirror of the second `module-shape` line. `test/support/plants.ts`
got the same `test-place` line as `test/todo-list.test.ts`. A test, a type test and a fixture are judged as the
source beside them, so `src/client/format.test.ts`, `src/server/todod.int.test.ts`,
`src/server/modules/todo/data/store.int.test.ts` and `src/server/lib/clock.fixture.ts` passed. Any `.ts` file at
the top of a side that is not test code is taken as an entry; the path rules cannot tell a feature file there from
a program.

The audit alone counts files. It reported an eleventh file in a module's `domain/` once for each file there:

```text
src/server/modules/todo/domain/rule-1.ts:1 folder-size — src/server/modules/todo/domain/ has 11 source files (maximum 10). Use one area subfolder, or split a new src/server/modules/<module>/; code several modules of one side use goes to src/server/lib/, and the contract both sides use to src/shared/ (client-server layout). Split by topic, not by count: move the files of one topic into a folder named after it, never a folder that repeats this one's name with a suffix (printer-routes/ beside printer/). Code that several modules use gets a module of its own or goes where this layout keeps shared code. Read tooling/harness/guides/full-folder.md before you move files.
```

An eleventh file in an area of `data/` gets the advice to start a second area beside it. This line is from the run
of [the move of an older project](node-client-server.md#moving-an-older-client-server-project) on the notes tool:

```text
src/server/modules/notebook/data/files/file-0.ts:1 folder-size — src/server/modules/notebook/data/files/ has 11 source files (maximum 10). An area permits no subfolder: move part of it into a second area beside it in data/, or split a new src/server/modules/<module>/; code several modules of one side use goes to src/server/lib/, and the contract both sides use to src/shared/ (client-server layout). Split by topic, not by count: move the files of one topic into a folder named after it, never a folder that repeats this one's name with a suffix (printer-routes/ beside printer/). Code that several modules use gets a module of its own or goes where this layout keeps shared code. Read tooling/harness/guides/full-folder.md before you move files.
```

## Boundaries

ESLint and dependency-cruiser hold the import boundaries. ESLint reports a boundary it knows as
`no-restricted-imports` with the shape's sentence; dependency-cruiser names its own rule:

```text
src/client/app/both.ts
  1:1  error  '../../server/app/service.ts' import is restricted from being used by a pattern. The command's code in src/client/ runs on the user's computer, which gets no file of the service; code both sides use belongs in src/shared/ (client-server layout)  no-restricted-imports
src/server/app/entry.ts
  1:1  error  '../todod.ts' import is restricted from being used by a pattern. Code in src/ imports no entry: an entry at the top of src/client/ or src/server/ starts its program and imports the rest (client-server layout)  no-restricted-imports
  error src-not-entry: src/server/app/entry.ts → src/server/todod.ts
  error client-not-server: src/client/app/both.ts → src/server/app/service.ts
```

A test may import the entry it runs: `src/server/todod.int.test.ts`, which imports `./todod.ts`, got neither line.

A shared file that imports `node:fs`, production code that imports a fixture, a test in `app/` that imports a
module's private file and a module's `domain/` that imports `node:fs` or its `data/`, from the same run:

```text
src/shared/clock.ts
  1:1  error  'node:fs' import is restricted from being used by a pattern. Code in src/shared/ is the contract both sides use: it imports neither side, and of Node's built-ins only node:crypto, node:util, node:buffer, node:path and node:url; code that needs a side or another built-in belongs in that side's folder (client-server layout)  no-restricted-imports
  error shared-alone: src/shared/clock.ts → fs
  error not-to-test: src/server/app/plants.ts → src/server/modules/todo/handlers.fixture.ts
  error module-public-api: src/client/app/send.test.ts → src/client/modules/todo/domain/format.ts
  error domain-pure: src/server/modules/todo/domain/stored.ts → src/server/modules/todo/data/store.ts
  error domain-no-node: src/server/modules/todo/domain/disk.ts → fs
```

| Import                                        | ESLint                  | dependency-cruiser  |
| --------------------------------------------- | ----------------------- | ------------------- |
| `src/client/` imports `src/server/`           | `no-restricted-imports` | `client-not-server` |
| `src/server/` imports `src/client/`           | `no-restricted-imports` | `server-not-client` |
| `src/shared/` imports `node:fs`               | `no-restricted-imports` | `shared-alone`      |
| `src/` imports an entry of its own side       | `no-restricted-imports` | `src-not-entry`     |
| an entry imports another entry                | `no-restricted-imports` | `src-not-entry`     |
| `app/` imports a module's `data/store.ts`     | passes                  | `module-public-api` |
| a module imports another module's `domain/`   | passes                  | `module-public-api` |
| a test in `app/` imports a module's `domain/` | passes                  | `module-public-api` |
| a test imports another module's fixture       | passes                  | passes              |
| a file that is no test imports a fixture      | passes                  | `not-to-test`       |
| a test imports the entry it runs              | passes                  | passes              |
| `src/server/lib/` imports a module            | passes                  | `lib-not-modules`   |
| a module's `domain/` imports `node:fs`        | passes                  | `domain-no-node`    |
| a module's `domain/` imports its `data/`      | passes                  | `domain-pure`       |
| two server files import each other's types    | passes                  | `no-circular`       |

`src/shared/` is the contract: it imports neither side, and of Node's built-ins only `node:crypto`, `node:util`,
`node:buffer`, `node:path` and `node:url`. The rule is a list of allowed imports and does not judge what a call
does: `debuglog` from `node:util` writes to standard error when `NODE_DEBUG` names its section. A side's code and
its tests reach another module through its `index.ts`, and a test also through its `.fixture.ts` files; inside a
module, any import is free. Only tests and fixtures import a fixture. A side's `lib/` imports no module
and nothing from that side's `app/`. A module's `domain/` imports no Node built-in (`domain-no-node`) and nothing
from a module's `data/` folder (`domain-pure`); a JSON file such as `package.json` passes. A cycle counts even when
both of its imports are `import type`, and it closes through any file an entry reaches: two modules whose `index.ts`
files import each other form one. ESLint holds the side and entry boundaries for a file up to five folders below
`src/`, the depth of a module's area folder; dependency-cruiser alone holds the module rules.

## Entries and packages

The audit reports these, in `check ci` and in `audit`:

```text
src/client/todo-all.ts:1 entry-side — An entry runs one program: import src/client/ and src/shared/, not src/server/; move what both sides use into src/shared/ (client-server layout)
src/client/todo-script.ts:1 entry-side — An entry imports only src/client/ and src/shared/, the folders delivered with it: move the code it needs into src/client/app/ (client-server layout)
src/server/todod-dev.ts:1 entry-side — An entry imports no other entry: move the start-up code they share into src/server/app/ (client-server layout)
src/client/app/alias.ts:1 node-import — Import src/ code by its relative path with the .ts extension: this layout maps no #/ or @/ alias (client-server layout)
src/client/app/alias.ts:2 node-import — Name the file with its .ts extension (./cli.ts): Node runs the TypeScript source and resolves the path exactly as written (client-server layout)
```

The second `entry-side` line is for an import of `../../scripts/title.ts`. The programs load their packages at run
time, so a module's `schemas.ts` that imports `zod` passed the audit and ESLint.

## Content

Each side reads `process.env` in `src/<side>/lib/env.ts` alone and prints in `src/<side>/lib/log.ts` alone;
`src/shared/` does neither, and no file holds `"use client"`. A file of more than 250 lines is reported by ESLint:

```text
src/client/app/env.ts:3 env-access — Read process.env in your side's src/client/lib/env.ts or src/server/lib/env.ts and import the value from there; src/shared/ imports neither side, so its function takes the value as an argument from the side that calls it (client-server layout)
src/shared/socket.ts:1 env-access — Read process.env in your side's src/client/lib/env.ts or src/server/lib/env.ts and import the value from there; src/shared/ imports neither side, so its function takes the value as an argument from the side that calls it (client-server layout)
src/client/app/env.ts  5:1  error  'console.log' is restricted from being used. Log through src/client/lib/log.ts or src/server/lib/log.ts, its side's one place console is allowed (client-server layout)  no-restricted-properties
src/shared/todo/parse.ts  2:3  error  'console.error' is restricted from being used. Do not log here: return or throw the error so its caller can log it; console is allowed only in src/client/lib/log.ts and src/server/lib/log.ts (client-server layout)  no-restricted-properties
src/client/modules/todo/domain/view.ts:1 use-client-placement — Remove "use client": it is a Next.js directive, and neither program has a client bundle or Server Actions (client-server layout)
src/server/modules/todo/domain/todo-list-long.ts  251:1  error  File has too many lines (252). Maximum allowed is 250  max-lines
```

A file in a module's `domain/` has its test beside it, and a test is deterministic. `rank.ts` without
`rank.test.ts`, and `Date.now()` in `src/shared/protocol.test.ts`, are reported:

```text
src/server/modules/todo/domain/rank.ts:1 domain-test — Put the domain rule's test beside it at src/server/modules/todo/domain/rank.test.ts (client-server layout)
src/shared/protocol.test.ts:5 test-determinism — Date.now() needs a fixed clock or seed; a test that starts a program or opens a socket is <name>.int.test.ts, beside the data/ or app/ file it tests or beside the program's entry (client-server layout)
```

A type test `rank.test-d.ts` beside `rank.ts` does not stand in for `rank.test.ts`, as in the other shapes.

## tsconfig, tests and casts

`tsconfig-node` holds `tsconfig.json`, with what it extends, to `"module": "nodenext"` or `"node20"`, `"noEmit"`,
`"allowImportingTsExtensions"`, `"erasableSyntaxOnly"`, `"verbatimModuleSyntax"` and no `paths`. Without
`erasableSyntaxOnly`:

```text
tsconfig.json:1 tsconfig-node — compilerOptions.erasableSyntaxOnly is not as Node runs TypeScript in the options in force for this tsconfig.json: set "erasableSyntaxOnly": true, since tsc then reports enums and the other syntax Node cannot strip (client-server layout)
```

The gates run Vitest on the tests beside their source and leave out `<name>.int.test.ts`. A test without an
assertion is reported, as in the other shapes:

```text
src/shared/empty.test.ts
  4:1  error  Test has no assertions  harness-vitest/expect-expect
```

No folder allows a cast. In `src/`, `consistent-type-assertions` reports `{} as T`, the double-cast ban reports
`x as unknown as T`, and `no-unsafe-type-assertion` reports both; the message says to narrow the value with a type
guard or a parser. In a test or a fixture an unchecked cast passes, and the first two rules still report those
two forms.
