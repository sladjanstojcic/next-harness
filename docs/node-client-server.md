---
title: A Node command and service
nav_order: 8
parent: Adopt it
---

# A Node command and service

One package can ship two programs that Node 24 runs from their TypeScript source, with no build step: a
command for the user's computer and a service for a server. Such a package has its own shape,
`node-client-server`. Each program is delivered with `src/` and the packages it imports, as any Node program is.
Each side is laid out as an Electron process is: its entries, `app/`, `modules/<module>/` and `lib/`, with
`src/shared/` as the contract between the two. The layout is closed: code and its tests sit only in `src/`. The
config file is required:

```ts
import { defineHarness } from "./tooling/harness/config.ts";

export default defineHarness({
  workspaces: [{ path: ".", shape: "node-client-server" }],
});
```

An older config that still names `test` for this shape loads, and the key is ignored: the tests run on Vitest.

## The layout

```text
package.json          "type": "module"; its test script runs Vitest; bin names the entries
tsconfig.json         the options Node runs TypeScript with; locked, like every tsconfig*.json
vitest.config.ts      the harness's Vitest preset, without the integration tests
src/
  client/
    <program>.ts      the command's entry, one file per program; beside it only that program's tests, type tests and fixtures
    app/              reads the arguments and calls each module's commands; one optional area subfolder
    modules/<module>/
      index.ts        the public entry
      commands.ts     the module's commands
      types.ts, schemas.ts
      domain/         pure .ts, a test beside each file; one optional area subfolder
      data/           I/O: ssh, files, processes, the network; one optional area subfolder
    lib/              helpers every module uses, log.ts and env.ts among them; one optional area subfolder
  server/
    <program>.ts      each program's entry (the service, its own CLI); beside it only that program's tests, type tests and fixtures
    app/              the listeners and the one place that registers each module's handlers; one optional area subfolder
    modules/<module>/
      index.ts, handlers.ts, types.ts, schemas.ts
      domain/, data/  as on the client
    lib/              as on the client
  shared/             the contract between the two: pure .ts, one optional area folder
```

A test sits beside its source as `<name>.test.ts` and runs on Vitest. A test that starts a program or opens a
socket is `<name>.int.test.ts`, beside the `data/` or `app/` file it tests or beside the program's entry: the
gates leave it out, and the project runs it with a config of its own, such as `vitest.int.config.ts`. A stand-in
several tests share is `<name>.fixture.ts`, beside the code it stands in for, and only tests import it.

An entry starts its program: it imports its own side and `src/shared/`, never the other side and no other entry.
An entry that `package.json` `bin` names starts with the line `#!/usr/bin/env node`; without it, the installed
command hands the TypeScript to the shell, which fails. Each side reads `process.env` in its `lib/env.ts` and
prints in its `lib/log.ts`, and nowhere else. Code outside a module uses it through the module's `index.ts`. A
message between the two programs is a type and its Zod schema in `src/shared/`, which imports neither side and of
Node's built-ins only five listed ones. Every rule, with the line the harness prints for it, is in
[the rules](node-client-server-rules.md).

The run below used this tree: a to-do command `src/client/todo.ts` and a service `src/server/todod.ts` that
listens on a Unix socket. The command's `app/cli.ts` reads the arguments and calls the `todo` module's
`commands.ts`, which formats in `domain/format.ts` and sends in `data/send.ts`. The service's `app/service.ts`
listens and registers the `todo` module's `handlers.ts`, whose list rules are in `domain/todo-list.ts`. Each side
reads the socket path in its `lib/env.ts` and prints through its `lib/log.ts`. `src/shared/` held `todo.ts` and
`protocol.ts`. The server's `lib/env.ts` checks the socket path with Zod, the tool's one package. Each test sits
beside its source: `domain/todo-list.test.ts`, `handlers.test.ts` with the stand-in `handlers.fixture.ts`, the
client's `domain/format.test.ts` and `src/shared/protocol.test.ts`.

## Adopt it, step by step

Run on 2026-12-11 with Node 24.22.2 and pnpm 12.4.2 on one package at the root of its git repository: the
to-do tool above, with `zod` as its one package, `typescript` and `@types/node` as its only dev packages, and no
test script. It reached a passing check in seven steps, without a legacy list.

**Before you start.** `package.json` has `"type": "module"`, and `tsconfig.json` these options:

```json
{
  "compilerOptions": {
    "strict": true,
    "target": "esnext",
    "module": "nodenext",
    "noEmit": true,
    "allowImportingTsExtensions": true,
    "erasableSyntaxOnly": true,
    "verbatimModuleSyntax": true,
    "types": ["node"]
  },
  "include": ["src"]
}
```

Commit, so the tree is clean.

1. Add the harness folder:

   ```sh
   git subtree add --prefix=tooling/harness https://github.com/sladjanstojcic/next-harness.git harness --squash
   ```

   The run added a local `git subtree split` of this repository's `tooling/harness/` instead. It printed
   `Added dir 'tooling/harness'` and made two commits.

2. Write `harness.config.ts` at the root, as above.
3. `node tooling/harness/cli.ts init`. It writes the hooks, `AGENTS.md`, `CLAUDE.md`, the package scripts,
   `eslint.config.ts`, `prettier.config.ts`, `vitest.config.ts`, `knip.config.ts` and `.dependency-cruiser.json`:

   ```text
   updated package.json: scripts prepare, lint, typecheck, test, depcruise, knip, jscpd, format, audit, check, harness:blocks, harness:lock, harness:unlock
   created vitest.config.ts: harness preset
   updated tsconfig.json: exclude tooling/harness, eslint.config.ts, prettier.config.ts, vitest.config.ts, knip.config.ts
   updated .gitignore: *.tsbuildinfo, reports/mutation/, .stryker-tmp/, .playwright-mcp/
   created .prettierignore: pnpm-lock.yaml, tooling/harness, harness.config.ts
   ```

   The `.gitignore` line also names `tooling/harness/node_modules/` when no rule of the package's `.gitignore`
   covers that folder yet. The `test` script it writes is `vitest run`, the `depcruise` script `depcruise src --config
.dependency-cruiser.json`, and `vitest.config.ts` exports `harnessVitest({ integration: false })`. It then
   prints the CI steps and four numbered steps, which are steps 4 to 7 here.

   Before that, init stops once. The harness loads the nearest copy of its own TypeScript 6 and Zod, and this
   package's TypeScript 7 at the root is not the pinned version. Run `pnpm install`, then init again:

   ```text
   created pnpm-workspace.yaml: packages tooling/harness
   The harness's own dependencies (typescript) are not installed. Next steps:
     1. pnpm install
     2. node tooling/harness/cli.ts init
   ```

4. Run the printed `pnpm add -D` line. Copy it from your terminal; it names exact versions, Vitest,
   `@vitest/coverage-v8` and the Stryker packages among them. With TypeScript 7 installed, it also installs
   TypeScript 6 under the name `typescript` and keeps TypeScript 7 as `typescript-native`, whose `tsc` stays the
   project's own.
5. Format once in the preset's style, as printed: `pnpm exec prettier --write .`
6. `git add -A && git commit -m "Add the harness"`
7. `pnpm run check`. Ten steps end in `passed`: prettier, eslint, eslint-preset, tsc, audit, depcruise,
   knip, jscpd, knip-production and vitest. `stryker` and `branch-coverage` say `skipped (no merge base)`: the
   repository has no remote. There is no build step.

Init prints one more step for a package that is not set up this way: it asks to set each missing compiler
option and to drop `paths`. It sets only `allowImportingTsExtensions` itself, in a workspace on ESLint and Prettier. The run's package needed none, so that step was not run.

## The command and the service

After the check passed, the service ran under Node and the command talked to it over the socket:

```text
$ TODO_SOCKET=/tmp/todod.sock node src/server/todod.ts &
todod listens on /tmp/todod.sock
$ TODO_SOCKET=/tmp/todod.sock node src/client/todo.ts add water the plants
1. [ ] water the plants
$ TODO_SOCKET=/tmp/todod.sock node src/client/todo.ts done 1
1. [x] water the plants
```

`src/server/todod.ts` takes the socket path from `src/server/lib/env.ts` and passes it down, and
`app/service.ts` prints its line through `src/server/lib/log.ts`. The entry closes the server on `SIGTERM`, and
the process exited with 0.

## Delivering the programs

The programs run from their source and load the packages they import, so each place they run needs those
packages. Install them from the lockfile, without the dev packages. The run cloned the repository into a second
folder and ran there:

```text
$ pnpm install --prod --frozen-lockfile
```

It exited with 0 and installed `zod` alone. The service and the command then ran from that folder as above. The
shape takes `pnpm-lock.yaml` at the top and no other lockfile, as the `node-service` shape takes none: the programs'
packages are installed with pnpm.

## Moving an older client-server project

A project laid out before 2026-12-10 has its entries in `bin/`, its code in area folders of `src/client/` and
`src/server/`, and its tests in `test/` on `node:test`. The hook denies each old path with the place it belongs in
(`src-shape`, `test-place`), and a `git mv` into `modules/` or beside a source is not blocked on the way. Each file
goes to its place:

- Each `bin/` entry goes to the top of its side, `src/client/<program>.ts` or `src/server/<program>.ts`, and
  `package.json` `bin` follows it.
- An area that holds a feature becomes `src/<side>/modules/<area>/`, with an `index.ts` that exports what the rest
  of the side uses.
- The calls that answer a request go to the module's `handlers.ts`, and the code of a command to its `commands.ts`.
- A pure rule goes to the module's `domain/`. Code that touches files, processes, a device or the network goes to
  its `data/`.
- Listeners, the server's own CLI and the registration of handlers go to `src/server/app/`; the reading of the
  command's arguments goes to `src/client/app/`.
- A helper every module of a side uses goes to that side's `lib/`.
- A read of `process.env` goes to the side's `lib/env.ts`, and a `console` call to its `lib/log.ts`; the entries and
  `app/` import them from there. Code in `src/shared/` takes such a value as an argument.
- A unit test left in `test/` is outside the Vitest preset. It [fails both gates](gates.md#tests-that-run-nowhere)
  with `test-not-run` even on the legacy list.
- Each `test/<name>.test.ts` goes beside the source it tests and calls `test` and `expect` from Vitest in place of
  `node:test` and `node:assert`. A test that starts a program or opens a socket becomes `<name>.int.test.ts`, beside
  the `data/` or `app/` file it tests or beside the program's entry.
- Each stand-in in `test/support/` goes beside the code it stands in for, as `<name>.fixture.ts`.
- The `test` script becomes `vitest run`; init writes `vitest.config.ts` but keeps a script that exists. The `test`
  key in `harness.config.ts` is ignored and can go.
- Where the programs run, their packages are installed with `pnpm install --prod --frozen-lockfile`.
- A type both sides use stays in `src/shared/`.
- `git mv` leaves `bin/` and `test/` behind empty; remove them with `rmdir`. In `package.json`, take `bin` and
  `test` out of the `depcruise` script. The older init wrote `depcruise src bin test --config
.dependency-cruiser.json`, and init keeps a script that exists. Without `bin/`, as after `rmdir bin` or on a
  fresh clone, that script printed `ERROR: Can't open 'bin' for reading. Does it exist?` and exited with 1. The
  script becomes `depcruise src --config .dependency-cruiser.json`.

Update the imports as each file moves: `tsc` names each path that no longer resolves. The `node-import` rule
reports a relative import written without its `.ts` extension, and a `#/` or `@/` import that Node loads; an
`import type` of an alias, and a `package.json` `imports` name such as `#contract`, pass.

## Limits

- ESLint does not report a path that goes up and back down (`../client/../server/store/todo-list.ts`), a
  path that starts with `./../` (`./../server/store/todo-list.ts`) or a literal `import()` of the other
  side. dependency-cruiser reports all three as `client-not-server`.
- Every `.ts` file at the top of a side is an entry, except a test, a type test or a fixture: a test of a whole
  program sits there, beside its entry. A feature file left there is reported once a file in `src/`
  imports it (`entry-side`, `src-not-entry`); one that only tests import, or nothing, passes as one more program.
- Nothing judges `package.json` `imports` itself.
- Not run: an agent session, a `.int.test.ts` file under a Vitest config of its own, this shape as one workspace
  of a monorepo, and a delivery to another machine; the delivery above went to a second folder on the same one.
  The move of an older project was run on 2026-12-10 on the harness's own notes tool, not on a real project, and
  before its directions for `lib/env.ts`, `lib/log.ts` and the tests were written; those directions were not run
  there. The harness's own tests move a test and a stand-in out of `test/` with `git mv`; the switch from
  `node:test` to Vitest was not run on a project.

More in [Known limitations](limitations.md) and [What was run](what-was-run.md).
