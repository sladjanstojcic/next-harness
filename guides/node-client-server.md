## Architecture and why

One package holds two Node programs that run their TypeScript source directly, with no build step: a command for the
user's computer and a service for a server. `src/` is delivered as it is, without `node_modules`. Each program's side
is laid out as an Electron process: its entries, `app/`, `modules/<module>/` and `lib/`; `src/shared/` is the contract
between the two. The layout is closed: these are the only folders code may sit in. A denied path, and a finding of the
import rules below, ends with "(client-server layout)".

```text
package.json          its test script runs the tests; bin names the entries in src/
tsconfig.json         nodenext, noEmit, no paths; locked
src/
  client/
    <name>.ts         the command's entry, one file per program, and nothing else at this level
    app/              reads the arguments and calls each module's commands; one optional area subfolder
    modules/<module>/
      index.ts        the public entry
      commands.ts     the module's commands
      types.ts, schemas.ts
      domain/         pure .ts; one optional area subfolder
      data/           I/O: ssh, files, processes, the network; one optional area subfolder
    lib/              helpers every module uses, log.ts and env.ts among them; one optional area subfolder
  server/
    <name>.ts         each program's entry (the service, its own CLI), and nothing else at this level
    app/              the listeners and the one place that registers each module's handlers; one optional area subfolder
    modules/<module>/
      index.ts, handlers.ts, types.ts, schemas.ts
      domain/, data/  as on the client
    lib/              as on the client
  shared/             the contract between the two: pure .ts, flat, one optional area folder
test/
  <name>.test.ts      a deterministic test
  <name>.int.test.ts  starts a program or opens a socket
  <name>.fixture.ts   a stand-in several tests share, for now beside them
  support/            flat: the other code the tests share
```

- `src/` takes `client/`, `server/` and `shared/` only, with no file at its top (`src-shape`). Any other folder of a
  side, `bin/` included, is `src-shape`. A client module has no `handlers.ts` and a server module no `commands.ts`
  (`module-shape`). Deeper than one area subfolder is `nesting`.
- Area subfolders are named after their area (`setup/`, `listeners/`). `utils`, `helpers`, `common`, `misc`, `shared`,
  `lib`, `core`, `base`, `stuff`, `other` and `general` are denied as area names.
- Tests and fixtures live at the top of `test/` only: a `.test.ts` or `.fixture.ts` file in `src/` or `test/support/`
  is denied (`test-place`), and the top of `test/` takes only `.test.ts`, `.test-d.ts` and `.fixture.ts` files.
- No `.tsx` and no JavaScript source: neither program renders UI. Names are kebab-case in `src/` and `test/`.
- `tsconfig.json` and every `tsconfig*.json` are locked with the harness. Its options in force are those Node runs
  TypeScript with: `"module": "nodenext"`, `"noEmit"`, `"allowImportingTsExtensions"`, `"erasableSyntaxOnly"`,
  `"verbatimModuleSyntax"` and no `paths` (`tsconfig-node`).
- An entry imports its own side and `src/shared/` only: never the other side, no other entry and nothing outside
  `src/`, `test/` included (`entry-side`). Code both entries of one side need belongs in that side's `app/`.
- `src/client/` does not import `src/server/`, and `src/server/` does not import `src/client/`. Code both sides use
  belongs in `src/shared/`.
- `src/shared/` imports neither side, and of Node's built-ins only `node:crypto`, `node:util`, `node:buffer`,
  `node:path` and `node:url` (`shared-alone`). The rule lists imports; it does not judge what a call does.
- Code outside a module, `test/` included, imports it through its `index.ts` (`module-public-api`). `src/<side>/lib/`
  imports no module and nothing from that side's `app/` (`lib-not-modules`). A module's `domain/` imports no Node
  built-in (`domain-no-node`) and nothing from a module's `data/` folder (`domain-pure`).
- `src/` imports no entry and nothing from `test/`, and no file but a test imports a test file. No cycles, type-only ones included.
- In `src/`, an import is a relative `.ts` or `.json` file or a `node:` built-in (`runtime-package`). A package's types
  come in only with `import type` or `export type ... from`; `import { type X }` loads the package and is reported.
  Write a built-in as `node:fs`, not `fs`.
- A relative import names its file with `.ts` or `.json` (`node-import`): Node resolves the path as written. Tsconfig
  `paths` are reported (`tsconfig-node`), and in `src/` a `#/` or `@/` import that is not `import type` is
  reported as a package.
- "use client", "use server" and "server-only" are reported: they belong to Next.js.

## Where code goes

- Need a program → add its entry at the top of its side, `src/client/<program>.ts` or `src/server/<program>.ts`, and
  name it in `package.json` `bin`.
- Need a feature → `src/<side>/modules/<module>/`: a command in `commands.ts`, a request's handler in `handlers.ts`,
  a pure rule in `domain/`, files, processes or the network in `data/`, and its public entry in `index.ts`.
- Need the reading of arguments, a listener or the registration of handlers → `src/<side>/app/`. Need a helper every
  module of a side uses → `src/<side>/lib/`.
- Need a message between the two programs → its type and its parser in `src/shared/`; the side that receives it parses
  it there.
- Need console output or `process.env` → each side's `src/<side>/lib/log.ts` and `src/<side>/lib/env.ts`, the only
  files that use them (`no-restricted-properties`, `env-access`); `src/shared/` throws and takes values as arguments.
- Need a package → `src/` imports none at run time. A package whose types the code needs goes in
  `devDependencies`; init asks to move one listed in `dependencies`, `optionalDependencies` or `peerDependencies`.
- Need to read unknown data → narrow it with a type guard or a parser. No folder allows a cast: in `src/`,
  `{...} as T`, `x as unknown as T` and an unchecked cast are reported.
- Need a test → write `test/<name>.test.ts`. `test-determinism` reports `new Date()`, `Date.now()`, `Math.random()`
  and `fetch()` there; a file with a seed or a frozen clock (`seed(`, `mock.timers`, `useFakeTimers`, `setSystemTime`)
  passes. The rule skips `test/<name>.int.test.ts`, the name for a test that starts a program or opens a socket.
- A test file calls `test()`, `it()`, `describe()`, `suite()` and their `skip`, `todo` and `only` of `node:test`
  without `await`. The same names let an unawaited subtest `t.test()` pass; any other unawaited promise is reported
  (`no-floating-promises`). In all of `test/`, unchecked casts and `!` assertions are allowed.
- The gates run the package script that `harness.config.ts` names in `test`, such as `"test": "node --test test/"`,
  and never Vitest. `harness.config.ts` refuses a workspace of this shape without `test`.
