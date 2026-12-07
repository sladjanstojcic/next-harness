## Architecture and why

One package holds two Node programs that run their TypeScript source directly, with no build step: a command for the
user's computer and a service for a server. `bin/` and `src/` are delivered as they are, without `node_modules`, so
the command's side, `bin/` with `src/client/` and `src/shared/`, never holds or reaches the service's code. The
layout is closed: these are the only folders code may sit in. A denied path, and a finding of the import rules below,
ends with "(client-server layout)".

```text
package.json          its test script runs the tests
tsconfig.json         nodenext, noEmit, no paths; locked
bin/
  <name>.ts           one entry per program; it starts one side
src/
  client/             the command's code; one optional area subfolder
  server/             the service's code; one optional area subfolder
  shared/             flat: pure code both sides use
test/
  <name>.test.ts      a deterministic test
  <name>.int.test.ts  starts a program or opens a socket
  support/            flat: stand-ins and fixtures the tests share
```

- `src/` takes `client/`, `server/` and `shared/` only, with no file at its top (`src-shape`). `bin/`, `src/shared/`
  and `test/support/` stay flat; `src/client/` and `src/server/` take one area subfolder (`nesting`).
- Area subfolders are named after their area (`setup/`, `listeners/`). `utils`, `helpers`, `common`, `misc`, `shared`,
  `lib`, `core`, `base`, `stuff`, `other` and `general` are denied as area names.
- Tests live at the top of `test/` only: a `.test.ts` file in `bin/`, `src/` or `test/support/` is denied
  (`test-place`), and the top of `test/` takes only `<name>.test.ts` and `<name>.test-d.ts` files.
- No `.tsx` and no JavaScript source: neither program renders UI. Names are kebab-case in `bin/`, `src/` and `test/`.
- `tsconfig.json` and every `tsconfig*.json` are locked with the harness. Its options in force are those Node runs
  TypeScript with: `"module": "nodenext"`, `"noEmit"`, `"allowImportingTsExtensions"`, `"erasableSyntaxOnly"`,
  `"verbatimModuleSyntax"` and no `paths` (`tsconfig-node`).
- An entry in `bin/` imports `src/client/` or `src/server/`, never both, no other entry and nothing in `test/`
  (`entry-side`). Code both entries of one side need belongs in that side's folder.
- `src/client/` does not import `src/server/`, and `src/server/` does not import `src/client/`. Code both sides use
  belongs in `src/shared/`.
- `src/shared/` imports only `src/shared/` and `node:crypto` (`shared-alone`). Every file there is reached from
  `src/client/` and from `src/server/` (`shared-both-sides-client`, `shared-both-sides-server`); a file one side alone
  uses moves into that side's folder.
- `src/` imports nothing from `bin/` or `test/`, and no file but a test imports a test file. No cycles, type-only ones included.
- In `bin/` and `src/`, an import is a relative `.ts` or `.json` file or a `node:` built-in (`runtime-package`). A package's types
  come in only with `import type` or `export type ... from`; `import { type X }` loads the package and is reported.
  Write a built-in as `node:fs`, not `fs`.
- A relative import names its file with `.ts` or `.json` (`node-import`): Node resolves the path as written. Tsconfig
  `paths` are reported (`tsconfig-node`), and in `bin/` and `src/` a `#/` or `@/` import that is not `import type` is
  reported as a package.
- "use client", "use server" and "server-only" are reported: they belong to Next.js.

## Where code goes

- Need a program → add its entry as `bin/<name>.ts`. It reads `process.env` and the arguments and passes the values
  down; `src/client/` and `src/shared/` do not read `process.env` (`env-access`).
- Need the command's code → put it in `src/client/`. Need the service's code → put it in `src/server/`.
- Need code both sides use → put it in `src/shared/`, as plain TypeScript with no Node built-in but `node:crypto`.
- Need console output → write it in `bin/`, `src/server/` or `test/`. `src/client/` and `src/shared/` have no
  console (`no-console`).
- Need a package → `bin/` and `src/` import none at run time. A package whose types the code needs goes in
  `devDependencies`; init asks to move one listed in `dependencies`, `optionalDependencies` or `peerDependencies`.
- Need to read unknown data → narrow it with a type guard or a parser. No folder allows a cast: in `bin/` and `src/`,
  `{...} as T`, `x as unknown as T` and an unchecked cast are reported.
- Need a test → write `test/<name>.test.ts`. `test-determinism` reports `new Date()`, `Date.now()`, `Math.random()`
  and `fetch()` there; a file with a seed or a frozen clock (`seed(`, `mock.timers`, `useFakeTimers`, `setSystemTime`)
  passes. The rule skips `test/<name>.int.test.ts`, the name for a test that starts a program or opens a socket.
  Stand-ins and fixtures the tests share go in `test/support/`.
- A test file calls `test()`, `it()`, `describe()`, `suite()` and their `skip`, `todo` and `only` of `node:test`
  without `await`. The same names let an unawaited subtest `t.test()` pass; any other unawaited promise is reported
  (`no-floating-promises`). In all of `test/`, unchecked casts and `!` assertions are allowed.
- The gates run the package script that `harness.config.ts` names in `test`, such as `"test": "node --test test/"`,
  and never Vitest. `harness.config.ts` refuses a workspace of this shape without `test`.
