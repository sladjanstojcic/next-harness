---
title: Guards and gates
nav_order: 6
parent: Reference
---

# Guards and gates

The checks run at five moments; [A working day](working-day.md) walks through them on one task. This
page holds the details an agent or a maintainer needs when one of them refuses.

## Before a write or a command

The PreToolUse hook blocks disallowed paths, direct edits of secrets, the lockfile and vendored files,
committed migrations, and named destructive or deploying shell operations. Each denial explains where
the code belongs instead.

The shell guards hold in every project. A force push is denied. So are `prisma migrate reset`,
`prisma migrate dev`, `prisma db execute`, `prisma db pull` and a `prisma db push` with
`--force-reset` or `--accept-data-loss`; `prisma generate` and a plain `prisma db push` pass. The
database commands are listed with their shapes: [Supabase](configuration.md#shapes-without-a-page-of-their-own),
[PocketBase](pocketbase-rules.md#the-lock-denied-commands-and-tests) and [Drizzle](drizzle.md).

## After a write or a command

- After a file write, PostToolUse runs the fast gate: Prettier writes, syntax lint, and the path and
  content audit of that file.
- Typed ESLint rules and duplicate-export detection run in Done and CI, not here.
- Unused names (`no-unused-vars`) and file size (`max-lines`) are linted here but not reported; Done and
  CI report them. An edit in several steps passes through a state with an import before its use, and a
  file grows past the limit before the agent can see how to split it. Under oxlint the rule is matched by
  its name without the plugin, so a project's own plugin rule named `max-lines` waits for Done too.
- After a shell command, the same fast gate runs on the files changed since the snapshot taken before
  the command. A file the command left equal to HEAD, as after a checkout, pull or merge, is skipped,
  and so is a locked file, which the lock finding covers. With no file left, no tool runs. Its tools
  share 60 s, under the hook's 90 s. In Claude Code a command that fails, is interrupted or times out
  reaches the same hook through PostToolUseFailure; Codex runs PostToolUse for it. A failed Edit or
  Write reaches that hook too, so its file is formatted and recorded as touched, although the edit
  changed nothing.

## Rules the overview leaves out

[What this one checks](what-it-checks.md) shows one rule of each family. These are reported too:

- `env-access`: `process.env` is read in `src/shared/lib/env.ts` alone. `instrumentation.ts` may read
  `process.env.NEXT_RUNTIME`, which Next's own guide checks there.
- `error-text`: `error.message`, `error.stack` or `String(error)` in `src/app/` or a `components/`
  folder. Show a message written for the user with `UserError`, and keep the details in the log.
- `duplicate-file-name`: two modules of one workspace hold a file of the same name. Move what they
  share to `src/shared/`, or give each a name of its module.
- `test-determinism`: `new Date()`, `Date.now()`, `Math.random()` or `fetch()` in a unit test without a
  fixed clock or seed.
- ESLint also refuses `export *`, an `import()` whose path is not a literal, `require()`, `eval`,
  `new Function`, `console` outside the log helper, a promise left unawaited and a `switch` over a union
  that misses a case.

## When the agent says it is done

Stop runs the Done gate on the changes since the user's prompt: Next type generation, types, lint, the
preset check, the audit, imports, unused code, duplicates and related tests.

- It judges only the files this session recorded as touched. A file another agent changes in the same
  checkout is left to that agent. What is recorded, and its limits, is under
  [parallel agents](reference.md#parallel-agents).
- Those files and the files that import them block. A `one-file-folder` or `folder-suffix-sibling` finding also
  blocks when this turn added, deleted or moved a source file in the folder it names, so deleting a neighbour blocks
  the file it leaves alone. An edit to a test, type test or fixture there does not count. Added, deleted and moved
  are read against the tree saved when the prompt arrived, so a deletion committed before the turn ends still counts;
  without a saved tree for the session, against HEAD.
- In each workspace this session changed, Done also blocks on any [unit test Vitest leaves
  out](#tests-that-run-nowhere).
- Other findings outside that scope are reported separately and do not block. With more than five
  such findings, Done shows a count and one example per rule. Projects with a legacy list keep their
  separate summary of harness and tool findings. Run `node tooling/harness/cli.ts audit` for all
  harness findings and each tool for its own. The summary never shortens the list of blocking paths.
- Scope alone does not prove when a finding was introduced.
- Task and shell snapshots are kept per agent session. The Done gate takes a lock under
  `.git/harness/`, so parallel agents in one checkout run it one at a time; see
  [parallel agents](reference.md#parallel-agents).

## Tests that run nowhere

In each workspace where the gate runs Vitest, it asks Vitest for the full list of test files with
`vitest list --filesOnly`. Each `*.test.ts` or `*.test.tsx` missing from that list gets a `test-not-run`
finding, even on the legacy list. This fails the `vitest` step in CI and blocks Done even when the
related tests pass. Move the test beside its source or correct the workspace's Vitest config.

The check leaves out the harness's own tests, separate Playwright workspaces and the `*.int.test.ts`
files that Node services, client-server projects and Vite apps run separately. It leaves out browser
tests in `e2e/` only where the shape has that folder. It skips workspaces where the gate runs the
project's own test script.

In a `makerkit-feature` package with `"test:db": "vitest run --mode db"`, the gates check
`*.db.test.ts` against `vitest list --filesOnly --mode db`. A missing database test still fails the gate.
All other unit tests must appear in the default list. Listing files does not run the database suite.
Run `pnpm run test:db` separately in the package with its test database available.

## Before a push and in CI

`pnpm check` runs the CI gate: format check, Next type generation, full typed lint, preset check,
types, audit, depcruise, knip, jscpd, knip without the tests, all unit tests, mutation testing of changed
domain files, branch coverage of changed files, the production build and the browser smoke test.
Every step runs, and all failures are reported. Knip runs a second time, as the step `knip-production`,
with `--production --include exports,files`: it leaves out the tests, so an export or a file that only
tests or scripts import is a `knip-production` finding. A task that adds an export adds its first
production caller. A fixture, `<name>.fixture.ts`, is test code: the knip presets list fixtures as entries
that are not production entries, so this step reports neither the file nor its exports, and an export that
only a fixture imports is a finding. In a package, an import by another workspace's test or fixture, or by
any file of an e2e workspace such as a Playwright spec, is no production caller either, except of
[an entry that is itself a fixture](packages.md#a-stand-in-other-workspaces-test-with). The Next preset lists the files in `scripts/` as entries that are not production
entries, so this run leaves them out. As entries, they are not reported by default knip either:
neither a script that nothing runs nor an unused export in one. The Done gate runs knip once, with the
tests, so a caller that a later task adds does not block a turn, and `legacy init` does not record
this step.

After the unit tests, the step `stryker` runs mutation testing on the changed domain files and the step
`branch-coverage` measures how many branches of each changed file its tests run. Both need the merge base with the
remote default branch, so a shallow CI checkout skips them, and the Done gate runs neither.
[Mutation testing and branch coverage](mutation-and-coverage.md) has what each takes, its skips and its limits.

While it runs, the gate writes a line to stderr as each step ends, such as `eslint: passed (14 s)`,
and each minute a long step runs, such as `playwright: running, 6 min`. The full report follows on
stdout at the end. Next type generation prints as `typegen`, or as `next` in the Done gate and on oxc; on
oxc a second lint pass with the harness's own rules prints as `oxlint-owned`. The CI gate takes the same
lock as the Done gate, so two pushes from one checkout run one after the other instead of sharing `.next`
and the browser test port, unless the first has held the lock for more than an hour. The browser tests
start the app on port 3210; set `SMOKE_PORT` to use another.

With `e2eDatabase` in the config, CI starts a Supabase stack for each Next app with browser tests,
before its build. The stack is a copy of the supabase folder with its migrations and seed, its own
project id ending in `-e2e`, ports from the system's free range and no external URL. Only Postgres,
Kong, PostgREST and Auth run, since without Auth `supabase status` gives no keys. The build and the
browser tests get its values under the names the field maps, and the stack is removed with its data
when they end. A stack that does not start is the finding `e2e-database-failed`, and the app's build
and browser tests do not run.

After a run of the browser tests in which every test ran and some failed, the next `check ci` in
the same checkout runs the failed files alone, with every other check in full, and says so in a
line such as `playwright: repeating only what failed in the last run (e2e/sign-in.test.ts); E2E_ONLY=
runs the whole suite`. Once they pass, the run after that takes the whole suite again. A run that was
cut short, a run on another branch, a record more than a day old and failed files that are all gone
mean the whole suite; when only some are gone, the rest run alone. The gate reads which files failed from `test-results/report.json`, which the Playwright
preset writes under the gate, and keeps its record beside it in `test-results/e2e-failed.json`.
So a fix can break a browser test that is not repeated, and the next run of the whole suite
reports it; where that matters, `E2E_ONLY= pnpm check` runs the whole suite now. `E2E_ONLY` also
takes a comma-separated list of test files, such as
`E2E_ONLY=e2e/sign-in.test.ts,e2e/smoke.test.ts`, and runs those alone; with it set, the record is
not read.

On a fresh CI machine there is no last run. The template's `.github/workflows/check.yml` therefore
keeps the record as an artifact named `browser-tests` and, before the gate, fetches the one from
the run of the commit before, which needs `actions: read`. A project with its own
`playwright.config.ts` keeps all of this when it builds on `harnessPlaywright()` and sets no
`testMatch` or `reporter` of its own. The CI steps init prints for an adopting project do not carry the
record between runs: copy the two `browser-tests` steps and `actions: read` from the template's
`check.yml` for that.

A format or lint finding on a file git ignores never counts, in the gates or in `legacy init`; a
tracked file always counts. A type error always counts, since Next reports a route's in the ignored
`.next/types/`. A tool in a nested workspace reads no ignore file above it. So when git ignores
something in a nested workspace's folder, CI runs its format check and lint as per-file reports and
drops the ignored files. The root workspace keeps its usual checks.

A format or lint finding on an applied migration never blocks, since the migration lock forbids
editing it. The Done gate counts a migration as applied when the lock does. CI and `legacy init`
count the remote branches, so a migration not yet pushed is judged in full. Without a remote
they count HEAD, as the lock does. With a remote whose branches the checkout lacks, they forgive
nothing and say so; fetch them with `fetch-depth: 0` in actions/checkout. CI lists the
forgiven findings under "Pre-existing in applied migrations (not blocking)", and `legacy init`
leaves those files off the list. A workspace holding applied migrations runs its format check and
lint in CI as per-file reports.

Pre-push and GitHub Actions call the same gate directly, as `node tooling/harness/cli.ts check ci`, so
a changed package script cannot weaken it. Run `pnpm run prepare` after an install to enable
`.githooks/`; do not rely on an install rerun invoking lifecycle scripts.

## A fresh clone

On a fresh clone without `node_modules`, the hooks deny every tool call except the dependency install,
and say so. Run `pnpm install --frozen-lockfile` first.

- Only a lone `pnpm` or `npm` `install`, `i` or `ci` passes, optionally after `cd <dir> &&` or
  `corepack`, with a short list of flags such as `--frozen-lockfile`.
- Package names, chained commands, pipes, redirects and substitutions are denied.
- When the missing module is one of the harness's own files, the denial names that file instead. An
  install does not bring it back, so the user restores or creates it.
- During a harness change, create a new file before any file imports it.

## The repair budget

Each user prompt permits two repair attempts at the Done gate. An identical repeated failure ends
repairs at once, and each new prompt starts a new budget. In the verified Codex CLI 0.166.0 flow, Stop
continuations do not emit UserPromptSubmit, the prompt event, and keep the current budget.

## The root and names

`tooling/harness/core/root-layout.ts` defines what may sit at the repository root.

- Root config may include `.mcp.json`, `.npmrc`, `.nvmrc`, `.node-version`, `.editorconfig`,
  `.gitattributes`, `.env.example`, `LICENSE`, `CHANGELOG.md` and `mamachine.yaml`, the file from
  which mamachine prepares a project machine. `DESIGN_RULES.md`, which init writes when the project
  has no design rules, may sit there too.
- Deployment files such as `vercel.json`, `Dockerfile` and `.vscode/` need a deliberate addition to
  `core/root-layout.ts`, or to `root.entries` in `harness.config.ts`, before use.
- One narrow path inside an otherwise unknown folder, such as one package's new locale files, goes
  in `root.allow` in `harness.config.ts` instead of opening the whole folder; see
  [the configuration](configuration.md#the-other-fields).
- TypeScript is used everywhere. A tool unable to read a TypeScript config needs an entry in
  `JS_EXCEPTIONS` in `core/root-layout.ts`, or in `root.jsExceptions` in `harness.config.ts`.
- File and folder names are kebab-case in `src/`, `tooling/`, `scripts/` and `e2e/`. Next route
  segments are the exception. Names in docs, public assets and tool config folders follow their tools'
  conventions, such as `SKILL.md` and `CODEOWNERS`.

## Hooks in Claude Code and Codex

Claude Code project hooks require accepting workspace trust. In Codex, trust the project's `.codex/`
configuration and review the hooks in `/hooks`; edited hook definitions require renewed trust. See the
official [Claude Code hooks](https://code.claude.com/docs/en/hooks) and
[Codex hooks](https://developers.openai.com/codex/hooks) documentation.

With Codex CLI 0.166.0, project hooks in a linked worktree were absent from `/hooks`, while the same
configuration in a trusted standalone clone loaded all seven hooks. Codex also loads user-level hooks
from `~/.codex/hooks.json`, in untrusted projects too. So `pnpm codex:hooks` installs the same hooks
there, with a command that runs only when `.git` is a file, as in a linked worktree, and steps aside
everywhere else. Review them once in `/hooks`.
