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

The mutation sandbox leaves out local scratch directories named `.superpowers` and local environment
files named `.env.local` or `.env.*.local`. It also leaves out packaged macOS apps under `dist/` because
their frameworks contain links to directories. Disk images, Windows installers and unpacked Windows
applications under `dist/` would otherwise be copied on each restart. The sandbox skips `*.dmg`,
`*-setup.exe`, `win-unpacked` and `win-*-unpacked` directly under `dist/`. Other files such as
`dist/library.js` and the example environment file remain available. The initial
instrumented Vitest run has ten minutes within the step's deadline of one hour. That deadline is longer than
the twenty minutes the tests get, because a changed tree starts a fresh run, so after each commit every mutant runs
again; on an Electron app of 9,500 mutants that took 49 minutes.

When the changed files hold more than 1000 mutants, the run leaves out the static ones: mutants in code that runs
only while its file loads, such as a constant or a table of prices. Stryker runs every related test again for
each of them. The report then says how many mutants there were and that these were not tested. They do not count towards the
80 %. A smaller change has them tested as before.

A run stopped at its deadline leaves its sandbox in the state folder. The next run removes it, and the
Playwright preset ignores `.git`, so the browser tests copied there never run.

On hosts with up to 16 GiB of RAM, Stryker uses at most three workers and never more than the
available CPUs. On larger hosts Stryker chooses the worker count.

Stryker keeps one incremental report per workspace in the local Git harness directory. A graceful
interrupt can save the results already collected. The interrupted check still fails. Run the same
check again to resume. The initial test run still runs every time, and only the completed run can
pass the 80 % threshold. A fresh checkout has no previous report.

Reuse requires the same Git working tree snapshot (including non-ignored untracked files), Node
version, tool environment and list of mutation targets. This also catches edits to imported test
helpers. Changes to ignored files are outside the snapshot. A changed fingerprint or a truncated
report starts a fresh run.

After the unit tests, the step `stryker` runs mutation testing with Stryker in each workspace. It takes
the domain files, the ones the `domain-test` rule asks a test for, that differ between HEAD and its
merge base with the remote default branch. The same rule applies to scripts edited in place and scripts
Git detects as moved, even across workspaces. The step ignores type-only imports, imports that bind
names and the module paths in side-effect imports and re-exports. It skips a script if nothing else
changed. For mutation testing only, it also skips ordinary comment or formatting edits when TypeScript
prints the same full program without comments. Changes to recognised tool directives still count.
Branch coverage keeps its original selection. Adding or removing a side-effect import such as `import "./setup.ts"` or
`import {} from "./setup.ts"` counts as a change. The step can miss a swap of two side-effect imports
or a change to the names an import binds. Stryker changes each file in small ways, such as `>` into
`>=`, and runs the related tests against each change, a mutant. Below 80 % of the mutants killed by a
failing test, each surviving mutant is a `stryker` finding with its file, line and kind. At 80 % or
more the step passes and the report lists the survivors. Its config, report and sandbox stay in the
harness's state folder inside `.git`. The pre-push gate has the full clone, so the step runs there. A
shallow CI checkout lacks the merge base, and the step says `stryker: skipped (no merge base)` instead
of failing; `fetch-depth: 0` in actions/checkout makes it run. A workspace with changed domain files
but without Stryker fails the step without running it: "Stryker is not installed, so the changed
domain files were not mutation tested. Install it: `pnpm add -D @stryker-mutator/core@10.1.1
@stryker-mutator/vitest-runner@10.1.1`. Its Vitest runner works with Vitest 2 and newer." A workspace
that runs its own test script says `skipped (own test script)`, one
without changed domain files `skipped (no changed domain files)`, and one whose changed domain files
have no mutants, such as files that hold only types, `skipped (no mutants in changed domain files)`. A
changed domain file with mutants that no test imports is one `stryker` finding, and failing unit tests
are one `stryker-failed` line that points at the vitest step. A changed fixture is test code and is not
mutated. The Done gate does not run it.

Next, the step `branch-coverage` runs the tests beside the changed files in one Vitest run and measures
how many branches of each changed file they run, so a branch that another changed file's test runs counts
too. It takes the workspace's `.ts` files, not `.tsx`, tests, fixtures or vendored files, that differ between HEAD and the
same merge base and have `<name>.test.ts` beside them. For both moved scripts and scripts edited in
place, it applies the same import and re-export rule as mutation testing. It judges a file only if the
workspace's Vitest config includes its test. It reuses the full list from the `vitest` step. If that list failed, the `vitest` step fails
and coverage skips. Without a full list, coverage asks Vitest about the changed files' tests with
`vitest list --filesOnly`. When that call fails, the step runs it once more and fails with Vitest's output under the line "Vitest could not
list the workspace's test files:". When only the second call succeeds, the step still fails, with the
first call's output under "Vitest listed the workspace's test files only on a second try, so no branch
coverage was measured. The first try:". It runs only the included tests, in one Vitest run under V8
coverage, with `@vitest/coverage-v8`. A file with branches of which those tests run less than 80 % is a
`branch-coverage` finding: "The changed files' tests run 50 % of this file's branches; at least 80 % is
required. Add a test for each branch without one; `vitest run --coverage` lists the lines." A file that
its test never imports counts at 0 %. A file without its own test is not judged here: the harness asks for a test
only in `domain/`, where the mutation step already fails on an untested branch. When a test of a changed
file fails and no file is below 80 %, the step is one `branch-coverage-failed` line: "A test of a changed
file failed; the test step lists it." Like the mutation step it runs in the pre-push gate and is skipped
in a shallow CI checkout (`skipped (no merge base)`). It also says `skipped (no changed files with a
test)`, `skipped (no changed files whose test Vitest includes)` and `skipped (own test script)`. A
workspace with changed files that have a test but without `@vitest/coverage-v8` fails the step without
running it: "@vitest/coverage-v8 is not installed, so the branch coverage of the changed files with a
test was not measured. It must have exactly the version of this workspace's Vitest; this command
installs that one: `pnpm add -D @vitest/coverage-v8@5.1.0`." The Done gate does not run it.

While it runs, the gate writes a line to stderr as each step ends, such as `eslint: passed (14 s)`,
and each minute a long step runs, such as `playwright: running, 6 min`. The full report follows on
stdout at the end. The CI gate takes the same lock as the Done gate, so two pushes from one checkout
run one after the other instead of sharing `.next` and the browser test port.

With `e2eDatabase` in the config, CI starts a Supabase stack for each Next app with browser tests,
before its build. The stack is a copy of the supabase folder with its migrations and seed, its own
project id ending in `-e2e`, ports from the system's free range and no external URL. Only Postgres,
Kong, PostgREST and Auth run, since without Auth `supabase status` gives no keys. The build and the
browser tests get its values under the names the field maps, and the stack is removed with its data
when they end. A stack that does not start is the finding `e2e-database-failed`, and the app's build
and browser tests do not run.

After a run of the browser tests in which every test ran and some failed, the next `check ci` in
the same checkout runs the failed files alone, with every other check in full, and says so in a
line such as `playwright: repeating only what failed in the last run (e2e/sign-in.test.ts)`. Once
they pass, the run after that takes the whole suite again. A run that was cut short, a run on
another branch, a record more than a day old and a failed file that is gone all mean the whole
suite. The gate reads which files failed from `test-results/report.json`, which the Playwright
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
`testMatch` or `reporter` of its own.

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
