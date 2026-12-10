---
title: A Node command and service
nav_order: 8
parent: Adopt it
---

# A Node command and service

One package can ship two programs that Node 24 runs from their TypeScript source, with no build step: a
command for the user's computer and a service for a server. Such a package has its own shape,
`node-client-server`. `bin/` and `src/` are delivered as they are, without `node_modules`, so the
command's side never holds the service's code, and neither side loads a package at run time. The layout
is closed: code sits only in `bin/`, `src/` and `test/`. The config file is required, and it names the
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
package.json          "type": "module"; its test script runs node --test
tsconfig.json         the options Node runs TypeScript with; locked, like every tsconfig*.json
bin/
  <name>.ts           one entry per program; it starts one side
src/
  client/             the command's code; one optional area subfolder
  server/             the service's code; one optional area subfolder
  shared/             flat: plain code both sides use
test/
  <name>.test.ts      a deterministic test
  <name>.int.test.ts  starts a program or opens a socket
  support/            flat: stand-ins and fixtures the tests share
```

The run below used this tree: a to-do command `bin/todo.ts` and a service `bin/todod.ts` that listens on
a Unix socket. `src/client/` held `args.ts`, `cli.ts`, `format.ts` and `send.ts`, `src/server/` held
`service.ts` and the area subfolder `store/`, and `src/shared/` held `todo.ts` and `protocol.ts`.

## The rules and who reports them

The shape's own messages end with "(client-server layout)"; ESLint's built-in rules and dependency-cruiser's
summary lines do not. Each rule here was broken once on the run's project, and the harness reported it as shown.

**Paths.** The hook denies the write before the file exists, and the audit reports a file that is
already there. The hook's lines, for `src/main.ts`, `src/client/format.test.ts`, `src/server/store/disk/file.ts`,
`src/client/utils/text.ts`, `bin/a.mjs` and `src/client/view.tsx`:

```text
src-shape: src/ takes client/, server/ and shared/ only: each program's entry belongs in bin/, the command's code in src/client/, the service's code in src/server/, pure code both use in src/shared/ and tests in test/ (client-server layout)
test-place: Put the test in test/ as <name>.test.ts: bin/ and src/ are delivered as they are, so they hold no tests (client-server layout)
nesting: src/server/ permits one area subfolder; keep the code of an area together there (client-server layout)
generic-folder: Name the src/client/ subfolder after its area (e.g. setup/, listeners/); code both sides use belongs in src/shared/ (client-server layout)
js-file: Use TypeScript (.ts); only a tool config that cannot be TypeScript may be JavaScript (client-server layout)
file-name: Neither program renders UI: use .ts files; each program's entry belongs in bin/, the command's code in src/client/, the service's code in src/server/, pure code both use in src/shared/ and tests in test/ (client-server layout)
```

The audit alone counts files. It reported an eleventh file in `src/server/` once for each file there:

```text
src/server/service.ts:1 folder-size — src/server/ has 11 source files (maximum 10). Use one area subfolder in src/client/ or src/server/; code both sides use goes to src/shared/; keep bin/, src/shared/ and test/support/ flat (client-server layout). Split by topic, not by count: move the files of one topic into a folder named after it, never a folder that repeats this one's name with a suffix (printer-routes/ beside printer/). Code that several modules use gets a module of its own or goes where this layout keeps shared code. Read tooling/harness/guides/full-folder.md before you move files.
```

**Boundaries.** ESLint and dependency-cruiser hold the import boundaries. ESLint reports a boundary it knows as
`no-restricted-imports` with the shape's sentence; dependency-cruiser names its own rule:

```text
src/client/cli.ts
  1:1  error  '../server/store/todo-list.ts' import is restricted from being used by a pattern. The command's code in src/client/ runs on the user's computer, which gets no file of the service; code both sides use belongs in src/shared/ (client-server layout)  no-restricted-imports
  error client-not-server: src/client/cli.ts → src/server/store/todo-list.ts
```

| Import                                     | ESLint                  | dependency-cruiser         |
| ------------------------------------------ | ----------------------- | -------------------------- |
| `src/client/` imports `src/server/`        | `no-restricted-imports` | `client-not-server`        |
| `src/server/` imports `src/client/`        | `no-restricted-imports` | `server-not-client`        |
| `src/shared/` imports `node:fs`            | `no-restricted-imports` | `shared-alone`             |
| `src/` imports `test/support/`             | `no-restricted-imports` | `src-not-entry`            |
| `bin/` imports `test/support/`             | passes                  | `src-not-entry`            |
| a `src/shared/` file only the client uses  | passes                  | `shared-both-sides-server` |
| a `src/shared/` file only the server uses  | passes                  | `shared-both-sides-client` |
| `test/support/` imports a test file        | passes                  | `not-to-test`              |
| two server files import each other's types | passes                  | `no-circular`              |

`src/shared/` may import `src/shared/` and `node:crypto` only. A cycle counts even when both of its imports
are `import type`.

**Entries and packages.** The audit reports these, in `check ci` and in `audit`:

```text
bin/todo-all.ts:2 entry-side — An entry in bin/ runs one program: import src/client/ or src/server/, not both, and move what both use into src/shared/ (client-server layout)
bin/todod-dev.ts:2 entry-side — An entry in bin/ imports no other entry: move the start-up code they share into src/client/ or src/server/ (client-server layout)
src/server/store/schema.ts:1 runtime-package — Import only relative .ts files and node: built-ins here: bin/ and src/ are delivered without node_modules; a package's types may come in with import type (client-server layout)
src/client/cli.ts:1 node-import — Name the file with its .ts extension (./args.ts): Node runs the TypeScript source and resolves the path exactly as written (client-server layout)
```

The second `entry-side` line was reported both for `import "./todod.ts"` and for
`await import("./todod.ts")`. An entry that imports `test/` is reported as `entry-side` too: `test/` is not delivered. `runtime-package` was reported for `import { z } from "zod"` and for
`import { type ZodType } from "zod"`, with zod in `devDependencies`. `import type { ZodType } from "zod"`
passed. A `#server/*` entry in `package.json` `imports`, used from `src/client/`, was reported as
`runtime-package`, and dependency-cruiser reported it as `client-not-server`.

**Content.** In `src/client/`, `process.env`, console output and `"use client"` were reported, and a file of
251 lines in `src/server/`; `check ci` now prints the split advice after ESLint's report:

```text
src/client/cli.ts:5 env-access — Read process.env in the entry in bin/ and pass the values down as arguments (client-server layout)
src/client/cli.ts  6:3  error  Unexpected console statement  no-console
src/client/format.ts:1 use-client-placement — Remove "use client": it is a Next.js directive, and neither program has a client bundle or Server Actions (client-server layout)
src/server/store/todo-list.ts  251:1  error  File has too many lines (251). Maximum allowed is 250  max-lines
```

A test in `test/` is deterministic. `Date.now()` in `test/protocol.test.ts` is reported:

```text
test/protocol.test.ts:7 test-determinism — Date.now() needs a fixed clock or seed; a test that starts a program or opens a socket is test/<name>.int.test.ts (client-server layout)
```

**tsconfig.** `tsconfig-node` holds `tsconfig.json`, with what it extends, to `"module": "nodenext"` or
`"node20"`, `"noEmit"`, `"allowImportingTsExtensions"`, `"erasableSyntaxOnly"`, `"verbatimModuleSyntax"`
and no `paths`. Without `erasableSyntaxOnly`:

```text
tsconfig.json:1 tsconfig-node — compilerOptions.erasableSyntaxOnly is not as Node runs TypeScript in the options in force for this tsconfig.json: set "erasableSyntaxOnly": true, since tsc then reports enums and the other syntax Node cannot strip (client-server layout)
```

**Tests.** The gates run the script that `test` names, never Vitest. `test()` from `node:test` returns a
promise the runner awaits, so a test file calls `test()`, `it()`, `describe()` and `suite()` bare at its
top. The preset's `@typescript-eslint/no-floating-promises` reports any other unawaited promise, in a test
too.

**Casts.** No folder allows a cast. In `bin/` and `src/`, `consistent-type-assertions` reports `{} as T`,
the double-cast ban reports `x as unknown as T`, and `no-unsafe-type-assertion` reports both; the message
says to narrow the value with a type guard or a parser. In `test/` an unchecked cast passes, and the first
two rules still report those two forms.

## Adopt it, step by step

Run with Node 24.22.2 and pnpm 12.4.2 on one package at the root of its git repository: the to-do tool
above, with no dependencies, `typescript` and `@types/node` as its only dev packages, and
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
  "include": ["bin", "src", "test"]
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

   The `depcruise` script it writes is `depcruise src bin test --config .dependency-cruiser.json`. It then
   prints the CI steps and four numbered steps, which are steps 5 to 8 here.

5. Run the printed `pnpm add -D` line. Copy it from your terminal; it names exact versions. With
   TypeScript 7 installed, it also installs TypeScript 6 under the name `typescript` and keeps TypeScript 7
   as `typescript-native`, whose `tsc` stays the project's own.
6. Format once in the preset's style, as printed: `pnpm exec prettier --write .`
7. `git add -A && git commit -m "Add the harness"`
8. `pnpm run check`. Nine steps, each ending in `passed`: prettier, eslint, eslint-preset, tsc, audit,
   depcruise, knip, jscpd and test. There is no build step.

Init prints more steps for a package that is not set up this way. It asks to move a package listed in
`dependencies`, `optionalDependencies` or `peerDependencies` to `devDependencies`, and to set each
missing compiler option. It does not make these changes itself. The run's package
needed neither, so these steps were not run.

## The command and the service

After the check passed, the service ran under Node and the command talked to it over the socket:

```text
$ TODO_SOCKET=/tmp/todod.sock node bin/todod.ts &
todod listens on /tmp/todod.sock
$ node bin/todo.ts add water the plants
1. [ ] water the plants
$ node bin/todo.ts done 1
1. [x] water the plants
```

`bin/todod.ts` reads `process.env` and passes the socket path down; it closes the server on `SIGTERM`,
and the process exited with 0.

## Limits

- ESLint does not report a path that goes up and back down (`../client/../server/store/todo-list.ts`), a
  path that starts with `./../` (`./../server/store/todo-list.ts`) or a literal `import()` of the other
  side. dependency-cruiser reports all three as `client-not-server`.
- The `depcruise` script init writes names `bin` and `test` only when they exist when init runs. The
  gates work out the list on every run.
- Nothing judges `package.json` `imports` itself.
- An unawaited subtest, `t.test()` inside a test, is not reported: the preset marks the `node:test` calls
  as safe by name, and the subtest carries the same name.
- Not run: an agent session, a `.int.test.ts` file, this shape as one workspace of a monorepo, and a
  delivery of `bin/` and `src/` to another machine.

More in [Known limitations](limitations.md) and [What was run](what-was-run.md).
