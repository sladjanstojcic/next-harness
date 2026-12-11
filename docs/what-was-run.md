---
title: What was run
nav_order: 2
parent: Reference
---

# What was run

The harness was run on real projects and fresh scaffolds of each kind. Each entry says what ran, what
passed and what was not run. The limits of the rules themselves are in [Known limitations](limitations.md).

- It was tried on real projects of each kind: `create-next-app` with and without `src/`, a fresh
  `create-turbo` project, an older Turborepo with 710 legacy files, a Makerkit app and two Electron apps. In the agent
  sessions there, 61 denials or blocks were recorded and 4 were false; those four rules were fixed. That
  is a first measurement, not a track record; keep reading the block log, and say so rather than work
  around a wrong block. Every one of those sessions was Claude Code. The Codex hooks are covered by unit
  tests only.
- The `electron-vite` shape was also run on two real projects, an app already laid out this way and the
  official electron-vite scaffold: init's six printed steps, then all ten gate steps passed, with the real
  `electron-vite build`. The first needed no legacy list, the scaffold one of 11 files; both runs predate
  `preload-bundle` and `ui-stack`, which add the scaffold's `electron.vite.config.ts` and `package.json` as
  a twelfth and thirteenth. In an agent session there, nine forbidden attempts were all stopped and none
  was false. Nothing was opened in a window on
  Windows or macOS, and packaging was not run. In this repository's own tests the build is a stub, since
  Electron is not installed here.
- The `vite-spa` shape was run on a fresh create-vite 9.3.4 project: init's fourteen printed steps, the
  template's `App.tsx` replaced by routes, then all ten gate steps passed, with the real `vite build`.
  It was run again with shadcn, a PocketBase client in `src/backend/` and a module with `data/`; the
  types file was written by hand, and no PocketBase server ran. No agent session has worked there yet.
  A third run added a `vitest.int.config.ts` and two `*.int.test.ts` files: `vitest run` left them
  out, the `test:int` script ran both, and all ten gate steps passed. In a `node-service` the same
  config file is covered by this repository's lint test only, not by a run.
- The `pocketbase` shape was run twice on a fresh create-next-app 16 project: an entry, the module it
  requires and a migration, built with `tsc` and served until the route answered, then the full check
  passed. The first run, on Linux x86-64 with the `oxc` tool set, failed three steps on its first pass:
  oxfmt and oxlint judged the vendored declarations, and the root knip reported the folder. The second,
  on macOS arm64 with ESLint and Prettier, failed one: the folder's ESLint judged the gitignored
  `dist/` and `pb_data/`. Each was fixed before the next pass. After these two runs, six things were
  not run: tests with a `test` script, `shared/`, an agent session, PocketBase on Windows, ESLint and
  Prettier on Linux, and the `oxc` tool set again since the default changed. The folder's format step now names
  `../node_modules/.bin/prettier`, since pnpm 10 runs `pnpm exec` in the root for a folder without
  `package.json`; that line was tested on fixtures, not rerun there. A third run, on Linux x86-64 with
  ESLint and Prettier on a clone of this template, covered ESLint and Prettier on Linux. It built and
  served the module layout with a test beside `domain/`. Its first pass failed the folder's ESLint, which
  could not find a test `tsconfig.json` excluded; `tsconfig.build.json` now leaves the tests out. In the
  second pass four folder steps passed: Prettier, ESLint, the ESLint preset check and `tsc`. Two were
  skipped: the tests, since the folder has no `test` script, and Stryker, since the clone had no merge
  base. The other five items above are still not run.
  The template's own test of its `AGENTS.md` length failed, since init added the PocketBase guide there.
- The `node-service` shape was run on a pnpm monorepo: a Hono service in `apps/api` beside a package
  whose `exports` point at its `.ts` source. Init's five printed steps, then all seventeen gate steps
  passed; the service answered `/health` under Node 24.19.0 and in a Docker image built from the
  repository root. No Supabase, AI SDK or Fabric code ran, no agent session has worked there, and
  `turbo prune` and Coolify were not tried. In a container, the root `prepare` script init adds
  (`git config core.hooksPath .githooks`) fails without git, so the image installs with
  `--ignore-scripts`.
- The `node-client-server` shape was run on one package at a repository root: a to-do command and a service
  in `bin/` that talk over a Unix socket, under Node 24.22.2. Init's four printed steps, then all nine gate steps
  passed; that run wrote each `test()` of `node:test` as `void test(...)`, which the preset no longer asks for.
  Twenty-nine rule breaks, one at a time, were each reported by the hook, the audit, ESLint or
  dependency-cruiser, and `import type` of a package passed. Not run: init's `package.json` and `tsconfig.json`
  steps, a `.int.test.ts` file, the shape in a monorepo, a delivery to another machine and an agent session.
  ESLint misses an import that goes up and back down (`../client/../server/b.ts`), a path that starts with
  `./../` (`./../server/b.ts`) and a literal `import()`; dependency-cruiser reports all three. Nothing judges `package.json` `imports` itself.
- On 2026-12-10 the `node-client-server` shape was run again after its sides took Electron's layout: a to-do
  command and service with their entries at the top of `src/client/` and `src/server/`, one `todo` module on each
  side and the contract in `src/shared/`, under Node 24.22.2. The eight steps of
  [the adoption](node-client-server.md#adopt-it-step-by-step) ran as written, and ten gate steps passed. The
  service and the command talked over the socket. Each rule the move touched was broken once, and the lines on
  [the rules page](node-client-server-rules.md) are copied from that run. The same day
  [the move of an older project](node-client-server.md#moving-an-older-client-server-project) was run on the
  harness's notes tool: adopted with the harness before the change, its three entries in `bin/` and seven other files
  moved with `git mv`, and its imports updated. The old `depcruise` script failed once `bin/` was gone, passed
  without `bin`, and ten gate steps passed. Not run: the move of a real older project, and an agent session.
- On 2026-12-11 the adoption was run again after the module rules came: the to-do tool of the 2026-12-10 run read
  `process.env` and printed in its entries and service, and its test imported files inside the modules, which the new
  rules report. In the tool that was run, each side reads the socket path in its `lib/env.ts` and prints through its
  `lib/log.ts`, and the test reaches the server's module through its `index.ts`. The eight steps ran as written and
  ten gate steps passed under Node 24.22.2; the command and the service talked over the socket, and the service
  exited with 0 on `SIGTERM`. A first attempt failed `knip-production`: the client module exported a formatter that
  only the test used. The new lines on [the rules page](node-client-server-rules.md) are copied from the passing
  run. The move of an older project was not run again after its directions gained the steps for `lib/env.ts`,
  `lib/log.ts` and the tests.
- Later on 2026-12-11 the adoption was run again after the tests moved beside their source on Vitest and the
  programs began to load packages: the same to-do tool, with its tests beside their source, a stand-in as
  `handlers.fixture.ts` and Zod checking the socket path in the server's `lib/env.ts`. Init wrote
  `vitest.config.ts` and the `vitest run` script, the seven steps ran as written, and ten gate steps passed under
  Node 24.22.2. The command and the service talked over the socket. `pnpm install --prod --frozen-lockfile` in a
  second clone installed `zod` alone, and both programs ran from there; `npm ci --omit=dev` stopped there for want
  of a `package-lock.json`. A first attempt failed five gate steps on the macOS `._` files packed into the tool's
  archive, not on the harness. Each changed rule was broken once, and the changed lines on
  [the rules page](node-client-server-rules.md) are copied from that run. Not run: a `.int.test.ts` file under a
  config of its own, a delivery to another machine, the move of a real project from `node:test` to Vitest, and an
  agent session.
- The `node-client-server` shape was also run on a real project, measured on 2026-12-07: one package with
  three entries in `bin/`, 66 files in `src/client/`, `src/server/` and `src/shared/`, and 46 tests and 6
  stand-ins in `test/`. It has no run-time dependency and runs its tests on Node's own runner. It needed
  three `root.entries`. Before a legacy list, the gate failed on every tool except `tsc` and the preset
  check. `legacy init` then listed 892 files. Afterwards every step passed except the test script: the list
  holds files, and a failing test script has no file, so the list cannot cover it. One test failed before
  the adoption, and the project's own architecture test rejects the tool packages that init asks to
  install. That clone had no remote. The project's own repository has one, and there the list tolerated
  only the files unchanged since the merge base with the default branch. The branch had rewritten every
  source file, so 125 files blocked until the default branch was taken to hold that rewrite. The adoption
  itself changed two listed files, and both had to be brought up to the rules. With the default branch
  simulated at the branch's head before the adoption, all nine steps passed. Not run there: CI on a remote,
  the Done gate and the hooks in an agent session, and `legacy prune`. What the tools reported before the
  list:
  - The audit: `folder-size` 32, `test-determinism` 26 and `js-file` 1.
  - ESLint, on its first run: 780 findings in 67 files. 460 of them were bare top-level `test()` calls of
    `node:test`, reported by `no-floating-promises`; the preset now leaves those calls alone. Measured again
    after that change: 308 findings in 50 files, led by the double-cast ban with 92, the five `no-unsafe-*`
    rules with 146, `max-lines` with 26 and `consistent-type-assertions` with 20. `no-floating-promises`
    reported 3, all real. These counts were measured while `src/client/` and `src/server/` still allowed
    adapter casts.
  - Prettier: 892 files, 764 of them Markdown notes.
  - dependency-cruiser: 17 cycles, all through one file whose types eight other files import.
  - knip: 7 unused exports and types.
  - jscpd: 1 clone, 8 lines of imports.
- Init's printed shadcn steps were run as printed on create-next-app with and without `src/`, the
  electron-vite scaffold, create-vite, and a create-vite app at `apps/web` of a pnpm workspace. The
  Tailwind steps for a Next.js app without Tailwind were run as printed on create-next-app made with
  `--no-tailwind` and on create-turbo's two apps; both then passed the full check. On create-next-app
  that needed one more change, not printed: the template's `src/app/page.module.css` fails the layout
  with or without Tailwind, and the run replaced the page. Init prints these steps only before the
  commit that adds the harness, or for a workspace folder no commit has held yet. Not run: Next.js
  with a Prettier config of its own, and a nested Electron workspace. The steps pick Base UI; with
  Radix, knip reports `radix-ui` as unused until app code imports a component, since the knip preset
  knows only `@base-ui/react`.
- By reading the step, not from a run: the Electron shadcn step leaves its empty `vite.config.ts`
  behind when `shadcn init` fails, and replaces a `vite.config.ts` that already exists.
- The `AGENTS.md` block was run on create-vite projects, and written on create-next-app and
  create-turbo: a fresh one, one with its own 30-line `AGENTS.md` and a `CLAUDE.md` without the import,
  a changed guide, a file past 32 KiB and a stray marker. No agent session has read the block on a real
  project yet. Init checks only the root `CLAUDE.md`; a `.claude/CLAUDE.md` is not looked at.
- The `e2e` shape on ESLint and Prettier was not run on a real project or in an agent session. It ran
  in a scratch monorepo: a copy of the harness and an `apps/e2e` folder with a Playwright scaffold's
  config and spec, then the real `init` and `check ci`.
  - Without a `tsconfig.json`, the scaffold's own state, ESLint failed on each spec: "was not found by
    the project service".
  - With a `tsconfig.json` that has no `include`, `tsc` failed with TS5097 in `eslint.config.ts`,
    `tooling/harness/config.ts` and the presets, because the compiler follows the config's import
    into the harness.
  - With `"include": ["tests", "playwright.config.ts"]`, lint, format and the preset check passed.
  - Init now prints a step for the first two cases. That step was tested on fixtures, not rerun there.
- The numbered steps in the guides were run by agents on one Linux server, each on a fresh scaffold. The
  Electron app's window was never opened there, and the browser for the smoke test was already
  downloaded. The Makerkit guide has not been run this way.
- The main-process modules of the `electron-vite` shape were run on 2026-12-10 on a fresh electron-vite
  scaffold on the same server: the thirteen adoption steps with the harness of that commit, then the
  seven steps of [the first feature](electron-feature.md), whose handler sits in
  `src/main/modules/notes/handlers.ts` and is registered in `src/main/app/`. The check passed after the
  adoption and after the feature, and `legacy prune` took two of eleven files off the list. Not run on
  a real project: moving an older main process into modules, which only the hook tests cover.
