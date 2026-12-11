---
title: A Node command and service
nav_order: 8
parent: Adopt it
---

# A Node command and service

One package can ship two programs that Node 24 runs from their TypeScript source, with no build step: a
command for the user's computer and a service for a server. Such a package has its own shape,
`node-client-server`. `src/` is delivered as it is, without `node_modules`, so the command's side never holds
the service's code, and neither side loads a package at run time. Each side is laid out as an Electron process
is: its entries, `app/`, `modules/<module>/` and `lib/`, with `src/shared/` as the contract between the two.
The layout is closed: code sits only in `src/` and `test/`. The config file is required, and it names the
package script that runs the tests:

```ts
import { defineHarness } from "./tooling/harness/config.ts";

export default defineHarness({
  workspaces: [{ path: ".", shape: "node-client-server", test: "test" }],
});
```

Without `test`, the config is refused:

```text
harness.config.ts: workspaces.0.test must name the package script that runs node --test: the node-client-server shape's tests are not Vitest tests
```

## The layout

```text
package.json          "type": "module"; its test script runs node --test; bin names the entries
tsconfig.json         the options Node runs TypeScript with; locked, like every tsconfig*.json
src/
  client/
    <program>.ts      the command's entry, one file per program, and nothing else at this level
    app/              reads the arguments and calls each module's commands; one optional area subfolder
    modules/<module>/
      index.ts        the public entry
      commands.ts     the module's commands
      types.ts, schemas.ts
      domain/         pure .ts; one optional area subfolder
      data/           I/O: ssh, files, processes, the network; one optional area subfolder
    lib/              helpers every module uses, log.ts and env.ts among them; one optional area subfolder
  server/
    <program>.ts      each program's entry (the service, its own CLI), and nothing else at this level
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

An entry starts its program: it imports its own side and `src/shared/`, never the other side and no other entry.
An entry that `package.json` `bin` names starts with the line `#!/usr/bin/env node`; without it, the installed
command hands the TypeScript to the shell, which fails. Each side reads `process.env` in its `lib/env.ts` and
prints in its `lib/log.ts`, and nowhere else. Code outside a module uses it through the module's `index.ts`. A
message between the two programs is a type and its parser in `src/shared/`, which imports neither side and of
Node's built-ins only five listed ones. Every rule, with the line the harness prints for it, is in
[the rules](node-client-server-rules.md).

The run below used this tree: a to-do command `src/client/todo.ts` and a service `src/server/todod.ts` that
listens on a Unix socket. The command's `app/cli.ts` reads the arguments and calls the `todo` module's
`commands.ts`, which formats in `domain/format.ts` and sends in `data/send.ts`. The service's `app/service.ts`
listens and registers the `todo` module's `handlers.ts`, whose list rules are in `domain/todo-list.ts`. Each side
reads the socket path in its `lib/env.ts` and prints through its `lib/log.ts`. `src/shared/` held `todo.ts` and
`protocol.ts`. The tests in `test/` import only the server's `todo` module, through its `index.ts`.

## Adopt it, step by step

Run on 2026-12-11 with Node 24.22.2 and pnpm 12.4.2 on one package at the root of its git repository: the
to-do tool above, with no dependencies, `typescript` and `@types/node` as its only dev packages, and
`"test": "node --test test/*.test.ts"`. It reached a passing check in eight steps, without a legacy list.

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
  "include": ["src", "test"]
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
3. `node tooling/harness/cli.ts init`. It stops:

   ```text
   created pnpm-workspace.yaml: packages tooling/harness
   The harness's own dependencies (zod) are not installed. Next steps:
     1. pnpm install
     2. node tooling/harness/cli.ts init
   ```

4. `pnpm install`, then `node tooling/harness/cli.ts init` again. It writes the hooks, `AGENTS.md`,
   `CLAUDE.md`, the package scripts, `eslint.config.ts`, `prettier.config.ts`, `knip.config.ts` and
   `.dependency-cruiser.json`, and no Vitest config:

   ```text
   unchanged package.json: the gates run its "test" script; no Vitest config is written
   updated tsconfig.json: exclude tooling/harness, eslint.config.ts, prettier.config.ts, knip.config.ts
   updated .gitignore: *.tsbuildinfo, reports/mutation/, .stryker-tmp/
   created .prettierignore: pnpm-lock.yaml, tooling/harness, harness.config.ts
   ```

   The `depcruise` script it writes is `depcruise src test --config .dependency-cruiser.json`. It then
   prints the CI steps and four numbered steps, which are steps 5 to 8 here.

5. Run the printed `pnpm add -D` line. Copy it from your terminal; it names exact versions. With
   TypeScript 7 installed, it also installs TypeScript 6 under the name `typescript` and keeps TypeScript 7
   as `typescript-native`, whose `tsc` stays the project's own.
6. Format once in the preset's style, as printed: `pnpm exec prettier --write .`
7. `git add -A && git commit -m "Add the harness"`
8. `pnpm run check`. Ten steps end in `passed`: prettier, eslint, eslint-preset, tsc, audit, depcruise,
   knip, jscpd, knip-production and test. `branch-coverage` says `skipped (own test script)`. There is no
   build step.

Init prints more steps for a package that is not set up this way. It asks to move a package listed in
`dependencies`, `optionalDependencies` or `peerDependencies` to `devDependencies`, and to set each
missing compiler option. It does not make these changes itself. The run's package
needed neither, so these steps were not run.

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

## Moving an older client-server project

A project laid out before 2026-12-10 has its entries in `bin/` and its code in area folders of `src/client/` and
`src/server/`. The hook denies each old path with the place it belongs in (`src-shape`), and a `git mv` into
`modules/` is not blocked on the way. Each file goes to its place:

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
- A test in `test/` imports a module through its `index.ts`, not a file inside the module.
- A type both sides use stays in `src/shared/`.
- `git mv` leaves `bin/` behind empty; remove it with `rmdir bin`. In `package.json`, take `bin` out of the
  `depcruise` script. The older init wrote `depcruise src bin test --config .dependency-cruiser.json`, and init
  keeps a script that exists. Without `bin/`, as after `rmdir bin` or on a fresh clone, that script printed
  `ERROR: Can't open 'bin' for reading. Does it exist?` and exited with 1. The script becomes
  `depcruise src test --config .dependency-cruiser.json`.

Update the imports as each file moves: `tsc` names each path that no longer resolves. The `node-import` rule
reports only a relative import written without its `.ts` extension.

## Limits

- ESLint does not report a path that goes up and back down (`../client/../server/store/todo-list.ts`), a
  path that starts with `./../` (`./../server/store/todo-list.ts`) or a literal `import()` of the other
  side. dependency-cruiser reports all three as `client-not-server`.
- The `depcruise` script init writes names `test` only when it exists when init runs. The gates work out the
  list on every run.
- Every `.ts` file at the top of a side is an entry. A feature file left there is reported once a file in `src/`
  imports it (`entry-side`, `src-not-entry`); one that only tests import, or nothing, passes as one more program.
- Nothing judges `package.json` `imports` itself.
- An unawaited subtest, `t.test()` inside a test, is not reported: the preset marks the `node:test` calls
  as safe by name, and the subtest carries the same name.
- Not run: an agent session, a `.int.test.ts` file, this shape as one workspace of a monorepo, and a delivery
  of `src/` to another machine. The move of an older project was run on 2026-12-10 on the harness's own notes tool,
  not on a real project, and before its directions for `lib/env.ts`, `lib/log.ts` and the tests were written;
  those three directions were not run.

More in [Known limitations](limitations.md) and [What was run](what-was-run.md).
