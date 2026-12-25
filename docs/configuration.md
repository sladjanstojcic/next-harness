---
title: harness.config.ts
nav_order: 5
parent: Reference
---

# harness.config.ts

Without a `harness.config.ts` at the repository root, the whole repository is one workspace: the
`next-modules` shape, the `eslint-prettier` tools and Next type generation. The file says where each
shape applies, for a repository with several apps or with kit code. It is locked like the rest of the
harness.

```ts
import { defineHarness } from "./tooling/harness/config.ts";

export default defineHarness({
  workspaces: [{ path: ".", shape: "next-modules", next: true }],
  owned: ["src/modules/billing/"],
  legacy: "tooling/harness-legacy.json",
  locked: ["vercel.json"],
  root: { entries: ["supabase", "vercel.json"] },
});
```

## Workspaces

- A workspace path is relative to the root. `./` and a trailing `/` are dropped, and a final `/*` means
  every non-hidden folder under it.
- A file belongs to the workspace with the longest matching path, and its shape sees the path inside
  that workspace. A file in no workspace gets only the root layout rules.
- In a configured workspace `next` defaults to false. `tools` follows the shape: `eslint-prettier` for
  next-modules, package, electron-vite, vite-spa, node-service, node-client-server, pocketbase and scripts, `oxc`
  for the Makerkit shapes, `none` for supabase. An e2e workspace follows the repository: `oxc` when
  another workspace uses oxc, as the Makerkit shapes do, and `eslint-prettier` otherwise. The pocketbase
  shape refuses `none`, which would drop its lint and type check.
- A file that starts a new folder under a `/*` workspace is checked against that workspace's shape
  before the folder exists.
- Upstream files count neither towards a folder's size nor as a duplicate file name. Duplicate exports
  are compared inside one workspace: two apps are two programs.
- A config that fails to load denies every agent tool call with the loader's error. One that fails
  validation names the field. Other hook events allow the call and print the error.

## Owned, upstream and legacy files

Each file has a class; [the reference](reference.md#four-classes-of-file) has the table.

- **Owned.** A file that matches an `owned` prefix, or every file when `owned` is absent.
- **Upstream.** `upstream: "tooling/harness-upstream.json"` turns that around for a kit project. The
  file lists the kit's files, and every file not on it is owned, so a new folder is judged without
  being named anywhere. An `owned` prefix still claims a listed path.
  `node tooling/harness/cli.ts upstream sync <git ref>` writes the list from the tracked files that
  exist in that ref, such as the kit's `upstream/main`; repeat it after a kit update. Without a ref it
  lists every tracked file, once. The list is locked, and a missing or invalid list means every file is
  judged. [The Makerkit page](makerkit.md) has the steps, and the `kit` setting for the kit's own code.
- **Legacy.** The files on the list that `legacy` names.
- Harness rules (paths, names, sizes, content) judge owned files only. On legacy files Done, CI and
  `pnpm run audit` report them as pre-existing without failing. Tool findings (types, lint, tests) on
  upstream and legacy files block in Done when the file is changed or affected.
- In a workspace on ESLint and Prettier, neither tool reads the kit's files. The ESLint preset ignores
  the workspace's files on the upstream list, and init adds them to the workspace's `.prettierignore`,
  so `prettier --write .` leaves them as the kit ships them. Run init again after `upstream sync`; an
  entry for a file the kit has since removed stays until you delete it. oxlint and oxfmt still check
  the kit's files.
- A lock breach, a growing or invalid legacy list, and a crashed tool always block.

## The legacy list

The legacy list is a ratchet: old code is tolerated, new and touched code is held to the rules.

- In CI a tool finding (format, lint, types, depcruise, knip, jscpd) on a legacy file passes only while
  that file equals its version at the merge base with the remote default branch. Without a remote the
  base is HEAD. On any other file, and without a list, the finding fails.
- A checkout with a remote but without that base commit, such as a shallow CI checkout, fails with
  `legacy-base-failed`. Fetch the default branch (`fetch-depth: 0`).
- The old debt is printed once, as a count per step.
- `node tooling/harness/cli.ts legacy init` writes the list once, from the files that have a harness
  finding or a tool finding today. It runs the tools, so install them first. Commit it; from then on
  it may only shrink.
- Two kinds of file never go on the list. A format or lint finding on a file git ignores, such as
  build output a nested workspace's tool read, is dropped. A format or lint finding on an applied
  migration is reported as pre-existing and never blocks, since the migration lock forbids fixing it.
  A migration not yet pushed is judged in full. [Guards and gates](gates.md#before-a-push-and-in-ci) has the rules.
- `node tooling/harness/cli.ts legacy prune` shortens it to the files that still have a finding. It
  writes nothing while a tool cannot run. Both commands are the user's.
- The list may sit at the root or under an approved folder such as `tooling/`.

[The monorepo page](monorepo.md#the-legacy-list) shows the list on a real project.

## The other fields

- **`locked`** adds paths to the lock, such as a kit's own lint config. A locked folder (a path ending
  in `/`) denies new files as well as edits. Do not list a migrations folder: the `supabase`,
  `pocketbase` and `drizzle` shapes already lock applied migrations, and the entry would deny every
  new one. The denial then names the entry to remove.
- **`root.entries`** names what may sit at the repository root besides the defaults;
  **`root.jsExceptions`** names root files that may stay JavaScript. Both are described under
  [the root](gates.md#the-root-and-names).
- **`root.allow`** lists globs of narrow paths that lie outside every root entry and workspace, such
  as new locale files in a kit package that is not a workspace:
  `root: { allow: ["packages/email-templates/src/locales/bs/*.json"] }`. An owned file that a glob
  matches is no longer refused as `unknown-root`; the content, size and name rules still apply to it,
  and a sibling path in the same package is still refused. A glob does not reach into a workspace,
  whose own layout decides. Each glob must start with two literal folders, so `packages`,
  `packages/**` and `**/locales/*.json` are refused: opening a whole top-level folder is what
  `root.entries` does, and a wide glob would lift the layout check from every package below it. `.`,
  `..` and absolute paths are refused too.
- **`env: "local"`** denies only `.env*.local` and allows the committed `.env`, `.env.development`,
  `.env.production` and `.env.test`. Without it every `.env*` but `.env.example` is denied.
- **`localDatabaseReset: "user"`** says that only the user resets the local database, for a project
  whose local data cannot be rebuilt quickly. The `supabase-local-reset` guard then denies an agent
  `supabase db reset` and `supabase stop --no-backup`, which deletes the stack's data volumes; a plain
  stop, a start, a local `supabase migration up` and `supabase test db` still pass. The Supabase guide
  in AGENTS.md says the same after `init`. Without the field an agent may reset the local database.
- **`analysis`** lists which of `depcruise`, `knip` and `jscpd` run in Done and CI, in each
  next-modules, package, electron-vite, vite-spa, node-service and node-client-server workspace's
  folder. All three run unless the field lists some; none runs in the Makerkit, supabase, e2e,
  pocketbase and scripts shapes.
- **`backendPackages`** adds package names to the list the `backend-package` rule knows; see
  [the reference](reference.md#shapes-and-backend-packages).
- **`remoteCommands`** lists command prefixes whose command runs on another machine, such as
  `remoteCommands: ["mm exec", "mm run"]`. The guard `rm-outside-repo` denies a removal by `rm` or
  `find … -delete` outside the checkout or in `.git`, and a temp folder (`/tmp`, or the folder `os.tmpdir()`
  names) or a folder that holds one, even inside the checkout. It allows a target strictly inside the temp
  folder unless it holds the checkout, and judges a removal inside an unquoted `$(…)` or backticks. It
  follows a `cd` the shell must have run first: one joined to the removal by `&&`, or one that starts its
  command before `;` or a new line; a line that ends with `&&`, `||` or `|` goes on to the next, as in the
  shell. After a `cd` the shell may skip or run in a subshell (behind `&&` or `||`, in a pipe,
  or before `||`, `|` or `&`), or one it cannot read, such as `cd "$DIR"`, `cd "notes"`, `cd a\ b`,
  `cd -`, `pushd` or `popd`, a relative target is denied with "The harness cannot tell which folder this
  command is in after that `cd`; remove by absolute path." until a `cd` to an absolute path. When a `cd`
  argument holds `$(` or a backtick, quoted or not, a relative removal inside it is denied the same way. The guard does not
  judge a command with one of these prefixes: not its arguments, not a quoted script and not its
  heredoc body. A prefix matches whole words at the start of a command, so `mm exec` takes
  `mm exec vm -- rm -rf ~/x` but not `mm execute`. A remote command that holds `$(`, a backtick, `<(`
  or `>(` is judged, because bash runs those on this machine first. A command after it on the same
  line or the next is local and judged, and the force-push, Prisma and Supabase guards still read the remote command's text. A
  heredoc body is skipped only when the remote command ends its line, redirections such as `2>&1`
  aside; after `| tail -20` the body is judged. List
  only commands to disposable machines: a command to a server that matters, such as `ssh`, stays out
  of the list and keeps the guard.
- **`tools`** picks the tool set: `eslint-prettier` (ESLint, Prettier, tsc and Vitest, as without a
  config), `oxc` (`oxlint -f json`, `oxfmt --list-different`, the project's `tsc`, Vitest) or `none`.
  The whole-workspace oxfmt and oxlint steps leave out the vendored files a shape names by pattern,
  such as a pocketbase workspace's `types/pocketbase*.d.ts`.
- **`test: "<package script>"`** runs that script through the project's package manager instead of
  Vitest, in CI and in Done. Done runs the whole script, not only related tests. A pocketbase
  workspace without it runs no tests: the step is skipped, not run with Vitest. A `node-client-server`
  workspace runs Vitest and ignores the key, which an older config of that shape still names.
- **`next: true`** adds Next type generation, and `next build` and the browser tests where the
  workspace is at the root or has the `next-modules` shape.
- **`e2eDatabase`** gives the browser tests a fresh Supabase stack of their own, for a project whose
  development database holds data the tests cannot predict. `supabase` names the workspace with the
  `supabase` shape, and `env` maps each name the app reads to a key of `supabase status --output json`.
  Without the field the build and the browser tests read the app's own `.env` files, as before.

  ```ts
  e2eDatabase: {
    supabase: "supabase",
    env: { SUPABASE_URL: "API_URL", SUPABASE_ANON_KEY: "ANON_KEY", DATABASE_URL: "DB_URL" },
  },
  ```

- **`e2eMinutes`** is how long the gate gives one run of the browser tests, from 1 to 30 minutes.
  Without it a run has five minutes, after which the gate stops it and the step fails. Set it for a
  suite that needs longer, such as `e2eMinutes: 25`.

## How a workspace's tools run

- Each workspace's tools run in its own folder, once per gate, and findings name git-root paths.
- A binary is looked up from the workspace folder up to the root. A missing type checker, linter or
  formatter is `<tool>-failed` on the workspace's `package.json`, with the install to run. A missing
  `vitest` skips the test step.
- The CI step `stryker` runs `@stryker-mutator/core` with its Vitest runner in the workspace's folder,
  on the workspace's changed domain files. Init's install line names both packages wherever it names
  Vitest. Without them the step is `stryker-failed`; see [the gates](gates.md#before-a-push-and-in-ci).
- The CI step `branch-coverage` runs Vitest with `@vitest/coverage-v8` in the workspace's folder. That
  package declares one exact Vitest version as its peer, so init's install line names it at the version
  of the Vitest the workspace resolves, and at the template's version where the workspace has no Vitest
  yet. Without it the step is `branch-coverage-failed`, with the install at that version.
- The lint preset's rules for Vitest tests come from `@vitest/eslint-plugin`, which init's install line
  names wherever it names Vitest. Until the workspace has installed it, the preset lints without those
  two rules.
- `next build` and the browser tests in `e2e/` run for a Next workspace at the root and for every
  `next-modules` workspace with `next: true`, each in its own folder. A Makerkit app keeps its own build.
- A failing `test` script is `test-failed` with the end of its output. A failing Vitest run is
  `vitest-failed`, also with the end of its output, where the failed tests are named. A run cut off by
  the time limit starts with "Tool timed out". At the limit the tool gets SIGINT, as from Ctrl-C, and
  15 seconds later SIGKILL, so Playwright stops the web server it started before it ends.
- depcruise and jscpd read `src/`. In a next-modules workspace without `src/` they read `app/`,
  `modules/`, `shared/`, `backend/`, `proxy.ts` and `instrumentation*.ts`. With a config file, a
  workspace that has neither `src/` nor `app/` yet skips them (`skipped (no src/)`).
- The tool runner passes on the shell and CI values named in `.env.example`, every `NEXT_PUBLIC_*`
  variable, and its base allowlist in `tooling/harness/core/gates/run-tool.ts`. Extend `.env.example`
  for product variables.
- Every check runs at niceness 10, so lint, types and tests leave the editor and a dev server
  responsive. ESLint runs with `NODE_OPTIONS=--max-old-space-size=3072`: a run that needs more than
  3 GB of heap fails with "heap out of memory" instead of filling the machine's swap.

## Shapes without a page of their own

**`supabase`.** The database folder: `migrations/` named `<14 digits>_<name>.sql`, `schemas/NN-name.sql`,
seeds, tests and templates. An applied migration under its `migrations/` cannot be edited, deleted or
moved, by tool or by shell; add a new one with `supabase migration new <name>`. It holds SQL and no
feature code, so it has no modules.

- Applied means the branch's upstream or the remote default branch held it when the prompt arrived.
  Those commits are pinned, so a push during the task changes nothing. Without either, it means the
  tree the task started from.
- Restoring a migration is not an edit, and the agent's own unpushed migrations stay editable.
- In a repository without a remote, a migration committed in one prompt counts as applied from the next
  prompt on, though no database ran it.
- Applying schema changes to a linked project is the user's step. `supabase db push`, `supabase link`,
  `supabase migration up --linked` and a package runner starting the `supabase:deploy` script are
  denied in every project.
- A `pocketbase` workspace's `pb_migrations/` and a `drizzle` workspace's SQL files are locked the
  same way; see [A PocketBase backend](pocketbase.md) and [Postgres with Drizzle](drizzle.md).

**`e2e`.** A folder of Playwright tests beside the apps, such as `apps/e2e`: browser tests and tests
through the real API. It holds test suites and no feature code, so it has no modules.

- Its top takes `package.json`, `playwright.config.ts`, `tsconfig.json`, `.gitignore`, the `.env`
  files, `README*.md`, `AGENTS.md`, `CLAUDE.md`, its own ESLint and Prettier configs, `.prettierignore`
  and one folder, `tests/`.
- Directly in `tests/` sit only `<name>.spec.ts` and `<name>.setup.ts`. Everything else goes in a suite
  folder (`tests/checkout/`), which may hold two levels of area folders
  (`tests/access-api/matrix/calls/`).
- Names are kebab-case with one optional role before the extension (`account.po.ts`). `utils/`,
  `helpers/` and the like are denied. Files and folders keep the size limits, and a spec file counts
  towards its folder.
- The tool set is `oxc` when another workspace uses oxc and `eslint-prettier` otherwise; a `tools` of its own
  wins, and `oxc`, `eslint-prettier` and `none` are accepted. With `none` the line
  limit, a lint rule, is not checked. The tests run in the gates only with `test: "<package script>"`.
- With `eslint-prettier`, init writes the folder's `eslint.config.ts` with the preset's `e2e` layout,
  its `prettier.config.ts` and a `.prettierignore`. ESLint and Prettier leave `playwright-report/`,
  `test-results/` and `blob-report/` alone.
- ESLint and the type check both read the folder's own `tsconfig.json`. Its `include` names `tests`
  and `playwright.config.ts`, not the two written configs, which import the harness. Init writes no
  `tsconfig.json` there and prints a step while the file or its `include` is missing.
- Its `*.spec.ts` and `*.setup.ts` files may use non-null assertions and unchecked casts, as
  `*.test.ts` files may; page objects and helpers may not. The layout has no React hook rules, and
  console is denied in every file. Application tests do not belong in `tooling/`, where no shape
  judges them.

## Entries and the code index per shape

Knip starts from these entries, and the session-start code index lists these files' exports.

| Shape                | Knip entries                                                                                                                   | Code index                                                                                    |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| `electron-vite`      | `electron.vite.config.ts`, `src/main/index.ts`, `src/preload/index.ts`, `src/renderer/index.html`, `src/renderer/src/main.tsx` | `src/shared/`, the renderer's `shared/lib/`, each renderer module's `index.ts`                |
| `vite-spa`           | `index.html`, `src/main.tsx`, `vite.config.ts`                                                                                 | `src/backend/`, `shared/lib/`, each module's `index.ts`                                       |
| `node-service`       | `src/main.ts`, `src/worker.ts`                                                                                                 | `src/backend/`, `shared/lib/`, each module's `index.ts`                                       |
| `node-client-server` | `src/client/*.ts`, `src/server/*.ts`                                                                                           | `src/shared/` and its area folders, the entries at the top of `src/client/` and `src/server/` |
