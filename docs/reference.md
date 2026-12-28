---
title: Reference
nav_order: 6
---

# Reference

The fields of the config file are on [harness.config.ts](configuration.md), and what runs before and
after each edit on [Guards and gates](gates.md).

## Four classes of file

Not every file in an adopted project is yours to fix, so each file has a class:

| Class    | Which files                                                       | Harness rules (paths, names, sizes, content) | Tool findings (types, lint, tests) |
| -------- | ----------------------------------------------------------------- | -------------------------------------------- | ---------------------------------- |
| owned    | every file by default; with an upstream list, the files not on it | block                                        | block                              |
| legacy   | on the legacy list                                                | reported as pre-existing                     | block once the file is touched     |
| upstream | on the upstream list: kit code                                    | not applied                                  | block when the file is changed     |
| vendored | generated code, such as `src/shared/ui/`                          | not applied                                  | direct edits are denied            |

One exception applies to every class. A [unit test Vitest leaves out](gates.md#tests-that-run-nowhere)
blocks the gate even if nobody changed the file.

## The lock

An agent that can edit the harness can switch it off, so it cannot. Locked: `tooling/harness/`,
`.claude/settings.json`, `.codex/`, `.githooks/`, `.github/`, `tsconfig.json`, `next.config.ts`,
every ESLint, Prettier, Vitest, knip and Playwright config name (`eslint.config.ts`, `prettier.config.ts`
and the rest, the project's own included), `.prettierignore`, `.dependency-cruiser.json`, `.jscpd.json`
and `harness.config.ts` (creating it too), the same tool configs in each eslint-prettier workspace,
`vite.config.ts` and every `tsconfig*.json` in a vite-spa workspace, every `tsconfig*.json` in a
node-service or node-client-server one (`electron.vite.config.ts`, `electron-builder.yml`, `.yaml` or
`.json`, `dev-app-update.yml` and every `tsconfig*.json` in an electron-vite one), plus the legacy
list, the upstream list and `locked` paths that config names. Edits by tool are denied, edits by
shell are reported and block Done, and the unlock command is denied to agents.

After an update, a locked path removed or moved in the branch's history can stay absent. A local
deletion still blocks. The shell check also reports a deletion the command itself commits. When
several locked paths need the same remedy, the report lists each path and gives that remedy once.

A new workspace is the exception, so that an agent can add a package or an app without you. While no
commit has ever held a file in its folder, its own tool configs and `tsconfig.json` may be created and changed, also by
running `node tooling/harness/cli.ts init`. From the commit that adds the workspace they are locked like
the rest. Two checks keep such a workspace honest: the preset check for its ESLint config, and the audit
rule `tsconfig-strict`, which holds every next-modules, package, electron-vite, vite-spa, pocketbase,
node-service and node-client-server `tsconfig.json` to `strict: true` with `noImplicitAny` and
`strictNullChecks` left on and no `noCheck`, read with the files it extends.
A `tsconfig.json` that names no files to check (`"files": []` and no `include`) is reported too, since
the harness's `tsc` step reads that file.

```sh
pnpm harness:unlock   # you, in your own terminal: four hours to change the harness with the agent
pnpm harness:lock     # when the change is done
```

`package.json` stays open, because dependency edits belong there. Pre-push and CI call the harness
directly rather than through a package script, so changing a script cannot weaken the gate.

## Shapes and backend packages

A workspace's shape says which folders, names and content its files may have. The shapes are
`next-modules`, `package`, `electron-vite`, `vite-spa`, `node-service`, `node-client-server`,
`makerkit-app`, `makerkit-feature`, `e2e`, `supabase`, `drizzle`, `pocketbase` and `scripts`; [Adopt it](adopt.md) has a guide
for each kind of project.

The content rule `backend-package` keeps the connection to a backend in one folder. An import of a
backend package outside that folder is a finding that says where the client belongs. A type-only
import, a test file and code outside the workspace's source pass.

| Shape                                                                                                           | Where a backend package may be imported                |
| --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `vite-spa`, `node-service`                                                                                      | `src/backend/`                                         |
| `next-modules`                                                                                                  | `src/backend/`, or `backend/` in the layout without it |
| `electron-vite`                                                                                                 | `src/main/`                                            |
| `package`                                                                                                       | `src/server/`                                          |
| `makerkit-app`, `makerkit-feature`, `e2e`, `supabase`, `drizzle`, `pocketbase`, `node-client-server`, `scripts` | not judged                                             |

The built-in list is `@supabase/`, `pocketbase`, `appwrite`, `node-appwrite`, `convex`, `@prisma/`,
`drizzle-orm`, `pg`, `postgres`, `mysql2`, `mongodb`, `mongoose`, `better-sqlite3`, `@libsql/client`,
`@neondatabase/serverless`, `redis`, `ioredis` and `@upstash/`. `backendPackages` in
`harness.config.ts` adds to it: a package name, whose subpaths match too, or a scope ending in `/`.

```ts
export default defineHarness({
  workspaces: [{ path: ".", shape: "vite-spa" }],
  backendPackages: ["firebase"],
});
```

## Entries and the code index per shape

Knip starts from these entries, and the session-start code index lists these files' exports.

| Shape                | Knip entries                                                                                                                   | Code index                                                                                                                             |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| `electron-vite`      | `electron.vite.config.ts`, `src/main/index.ts`, `src/preload/index.ts`, `src/renderer/index.html`, `src/renderer/src/main.tsx` | `src/shared/`, the renderer's `shared/lib/`, each main and renderer module's `index.ts`                                                |
| `vite-spa`           | `index.html`, `src/main.tsx`, `vite.config.ts`                                                                                 | `src/backend/`, `shared/lib/`, each module's `index.ts`                                                                                |
| `node-service`       | `src/main.ts`, `src/worker.ts`                                                                                                 | `src/backend/`, `shared/lib/`, each module's `index.ts`                                                                                |
| `node-client-server` | `src/client/*.ts`, `src/server/*.ts`                                                                                           | `src/shared/` and its area folders, the entries at the top of `src/client/` and `src/server/`, each side's `modules/<module>/index.ts` |

## The rules in AGENTS.md

The agent reads the rules from a block in `AGENTS.md` that init writes, from the guides in
`tooling/harness/guides/`. The audit rule `agents-block` fails while the block is missing, broken,
below other text or differs from what init would write now, so the rules the agent reads match the
ones the guards hold.
[What init writes](init.md#agentsmd-and-claudemd) shows each case.

## Measuring the harness

A rule that blocks good code is worse than no rule, so every denial and block is appended to
`.git/harness/blocks.jsonl` with its rules, files, session and client.

```sh
pnpm harness:blocks                          # blocks per rule, false-block count, the last twenty
pnpm harness:blocks --false 1a2b3c "why"     # you, not the agent: mark a block that was wrong
```

After the first real project the table says which rules earn their place. Agents may list blocks;
marking one false is denied to them.

The log also records when a block clears: a later write of the same file passes in the same session, or
that session's Done gate passes. A shell command clears nothing, since its event names no files. The
table splits each rule's blocks after a write or at the Done gate three ways:

- `<1min`: a later write of the same file cleared it within 60 seconds. A rule mostly cleared there
  fell in the middle of an edit, and is a candidate to wait for the end of the turn.
- `later`: a later write or the Done gate cleared it.
- `open`: nothing cleared it.

A denial before a write is never cleared, since it stopped the call before anything was written, and
shows `-`. So do the blocks written before this version: they have no outcome.

## Parallel agents

Several agents in one checkout (worktrees, a reviewer beside an implementer) keep separate task and
shell snapshots per session. The Done gate and the CI gate take one lock, so only one agent runs type
generation, incremental `tsc`, the build and the browser tests at a time. A dead, corrupt or abandoned
lock is removed. A live Done gate's lock is awaited for up to five minutes; a live CI gate's lock is
awaited for up to an hour, so a Done gate never takes it over from a push that is still running.

Each session records the files it touches: the paths of its Edit, Write and `apply_patch` calls, and
the files that changed between a shell command's start and end, whether the command succeeded or
failed. The record starts empty at every prompt. The Done gate judges only the recorded files that
differ from the prompt's snapshot, so another agent's changes in the same checkout never block this
session, and a session that touched nothing passes without running a tool.

The record has three limits, because the hook sees only what changed between a command's start and end:

- A file another agent writes while this session's shell command runs counts as this session's.
- A file a background command (`run_in_background`) writes after the command returns is not recorded,
  so the Done gate does not judge it.
- Parallel subagents share their parent's session. When one subagent's shell command starts while
  another's is still running, the second start replaces the first's snapshot, and a file the first
  command changed before that is not recorded.

When a shell command destroys the task state, the Done gate falls back to the copy taken before that
command and judges every change since the prompt; with no state at all it judges everything that
differs from HEAD or its upstream.

A session started in one worktree may write into another worktree of the same repository. An Edit or
Write call there is judged by the worktree that holds the file: its paths, its lock and its config. In
a worktree without installed packages every call is denied except a lone `pnpm` or `npm` install, such
as `pnpm install --frozen-lockfile`; [Guards and gates](gates.md#a-fresh-clone) lists the forms.

## Inside `tooling/harness/`

```text
cli.ts              the entry the hooks, the package scripts and the pre-push hook run
cli-main.ts         its commands: hook <claude|codex> · check <fast|done|ci> · audit · blocks · legacy init · legacy prune · upstream sync · init · lock · unlock
config.ts           defineHarness, loading harness.config.ts, workspaces and the longest-path match
root-config.ts      the `root` field: entries, JavaScript exceptions and the allow globs
shape-names.ts      the shape names and the tool set each one defaults to
package.json        the harness's own pins (typescript for the compiler API, zod, and vitest for its own tests), so the folder works as a subtree
shapes/
  next-modules.ts   the next-modules shape: folders, names, content rules, vendored files
  package.ts        a shared package: one module's layout under src/, configuration at its top
  electron/         an electron-vite app: paths, the content profile and the rules only Electron has
  vite/             a Vite single-page app: paths, the content profile and the env-access rule
  node/             a Node service: paths, the content profile and its source rules
  client-server/    a Node command and service in one package: the two sides and what they share
  backend-folder.ts the backend/ folder and the backend-package message every application shape shares
  makerkit/         a Makerkit apps/web with its content rules, and a Makerkit feature package
  e2e.ts            a folder of Playwright tests beside the apps: tests/<suite>/ and its names
  scripts.ts        a monorepo's root scripts/: a flat folder of scripts and their tests
  database/         supabase.ts, a Supabase folder (migration, schema, seed and test names), and
                    drizzle.ts, the folder of SQL migrations drizzle-kit writes
  pocketbase/       a PocketBase backend: hook, module, migration and declaration paths, the entry rules,
                    the module boundaries and the import boundary with the app (pb-boundary)
  limits.ts         file, folder and page size limits
  shape.ts          the contract every shape implements
guides/             the AGENTS.md block: one guide per shape and common.md, each with a line limit
presets/            the rule sets the tool configs import: ESLint, with one layout each for app,
                    app-root, package, electron, spa, service, client-server, pocketbase, e2e and
                    scripts; Prettier, Vitest, Knip,
                    Playwright, depcruise, jscpd; starter/ holds the src/shared/lib/ helpers and the
                    two e2e tests, smoke and accessibility, as text for `init --starter`
tools/
  tool-set.ts       the contract every tool set implements, and binary lookup per workspace
  eslint-prettier.ts the eslint-prettier tool set: format, lint, type check and test steps
  oxc.ts            the oxc tool set: oxlint JSON findings, oxfmt --list-different
  typescript.ts     Next type generation, tsc steps and the compiler API
  vitest.ts         related and full test runs
  analysis.ts       depcruise, knip, jscpd, build and browser smoke steps
  analysis/         knip's findings, mutation testing (stryker.ts) and branch coverage (coverage.ts)
  eslint/           the preset presence check and the layout each workspace's config must name
core/
  package-usage.ts  what other workspaces import from a package, for knip's unused public exports
  root-layout.ts    what may sit at the repository root, and JS_EXCEPTIONS
  path-check.ts     one path check: the root layout, then the file's workspace shape
  classes.ts        owned, upstream, legacy and vendored files, and what each one blocks
  legacy.ts         the shrink-only legacy list, `legacy init` and `legacy prune`
  upstream.ts       the list of kit files and `upstream sync`
  kit/              the kit code that waits for the owner, its shell check and the register of kit changes
  lock.ts           what is locked, and the four-hour unlock
  telemetry.ts      the block log and the false-block marker
  code-index.ts     the public-export index handed over at session start
  parent-folder/    the hooks of a session started in the folder above the repositories
  init/             init's steps; agents/ writes the AGENTS.md block and holds the agents-block rule
  hooks/            event parsing for both clients, guards, responses, apply_patch paths
  audit/            path rules, content rules, duplicate exports, the tsconfig check
  gates/            fast, done and ci gates, the tool runner, the repair budget
  state/            tree snapshots, per-session state files and the gate lock under .git/harness/
testing/            disposable git repositories (template, Makerkit, dashboard, create-turbo, Electron and Vite fixtures), the
                    decision corpus, the acceptance tests on those miniatures, the lint-config and
                    server-only tests
```

Every file obeys the same rules as application code.

## What is pinned

Next 16.4.5 · React 19.3.1 · TypeScript 6.0.3 (`strict`, `noUncheckedIndexedAccess`,
`exactOptionalPropertyTypes`, `noImplicitOverride`, `verbatimModuleSyntax`, `erasableSyntaxOnly`) ·
Tailwind 4.3.4 · shadcn 4.23.0 · ESLint 10.16.0 with typescript-eslint 8.72.1 and eslint-plugin-react-hooks 7.1.1 · Prettier 3.9.10 ·
Vitest 5.1.0 · Playwright 1.64.1 with @axe-core/playwright 4.14.0 · knip 6.44.1 · dependency-cruiser 18.7.2 · jscpd 5.4.2 · zod 4.6.7.
Exact versions, no ranges; a config file is TypeScript wherever its tool reads one.

## Branches

- `base`: plain `create-next-app` plus `shadcn init`, the reference point.
- `main`: `base` plus the harness. No database, authentication or product code.
- `harness`: only the contents of `tooling/harness/`, made by `pnpm harness:split`. Other projects pull
  this branch with `git subtree`.
- `db/*` (planned, no plan written yet): one commit each on `main` for Supabase, Prisma + SQLite and
  PocketBase wiring with their guardrails.
