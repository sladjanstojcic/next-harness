---
title: Adopt it
nav_order: 5
---

# Adopt it

There are two ways in. A new project starts from this template. An existing project adds one folder,
`tooling/harness/`, and keeps everything it has.

## Pick your guide

| Your project                                     | Guide                                               |
| ------------------------------------------------ | --------------------------------------------------- |
| Nothing yet                                      | [A new project](new-project.md)                     |
| Existing Next.js app                             | [An existing Next.js project](next-app.md)          |
| Turborepo or other monorepo                      | [A monorepo](monorepo.md)                           |
| Electron app (electron-vite)                     | [An Electron project](electron.md)                  |
| Vite single-page React app                       | [A Vite single-page app](vite.md)                   |
| Node HTTP service (Hono or similar)              | [A Node service](node-service.md)                   |
| Node command and service in one package          | [A Node command and service](node-client-server.md) |
| Makerkit project                                 | [A Makerkit project](makerkit.md)                   |
| PocketBase backend beside a Next.js app          | [A PocketBase backend](pocketbase.md)               |
| Postgres through Drizzle (app, service, package) | [Postgres with Drizzle](drizzle.md)                 |
| The root `scripts/` of a monorepo                | [A monorepo's scripts](scripts.md)                  |
| A folder that holds several repositories         | [A folder of repositories](parent-folder.md)        |

Most guides start from nothing: each names the command that creates such a project, then the numbered steps
as run on a fresh one. The Node command and service, Drizzle, scripts and folder-of-repositories guides start from
an existing project, and a Makerkit walkthrough is not written yet. [Shared packages](packages.md) adds a package later.

Start from a git repository with a commit and a clean working tree.
Every guide for an existing project follows the same three moves. Add the harness folder with
`git subtree`. Run `init`, which writes the wiring and prints the steps that are yours. Finish with
`pnpm run check`. Init installs nothing itself and never replaces a config you already have;
[What init writes](init.md) lists each file.

## Old code and the legacy list

An existing project breaks the rules on its first day. You do not fix all of it before you start.

You run `legacy init` once. It writes a legacy list: the files that have a finding today. Those
files are tolerated. New files are held to every rule, and an old file you touch must clear its
tool findings: types, lint, format and import boundaries. The list may only shrink, so the debt goes
down as work passes through the old code. `node tooling/harness/cli.ts legacy prune` takes the
files that have no finding left off the list. See
[the legacy list](monorepo.md#the-legacy-list).

An app without shadcn's `components.json` gets the `ui-stack` finding on its `package.json`. Run the
Tailwind and shadcn steps init prints before your first commit, or `legacy init` puts that
`package.json` on the list until you do. The rule asks for `components.json` only; init's steps set
Tailwind up, and nothing checks it.

## Let the agent in

- **Claude Code:** accept the workspace trust dialog. `.claude/settings.json` wires the hooks.
- **Codex:** trust the project's `.codex/` configuration and review the hooks in `/hooks`.

Init writes the harness's rules for the agent at the top of `AGENTS.md`, above any text of your own, and
makes `CLAUDE.md` import that file for Claude Code. [What init writes](init.md#agentsmd-and-claudemd)
shows each case.

## Update the harness

Update on a branch of its own, and merge it when the full gate passes there. Make the branch, then pull
the new harness and run init, both in your own terminal, since `tooling/harness/` is locked for agents:

```sh
git switch -c harness-update
git subtree pull --prefix=tooling/harness https://github.com/sladjanstojcic/next-harness.git harness --squash
node tooling/harness/cli.ts init    # adds wiring the new version needs, refreshes the rules in AGENTS.md
```

A repository that merges pull requests by squash loses the record `git subtree add` left: the squashed
commit does not carry it, and the pull stops with
`fatal: can't squash-merge: 'tooling/harness' was never added.` There, every update removes the folder
and adds it again in place of the pull, then installs before init:

```sh
git rm -r -q tooling/harness && rm -rf tooling/harness   # its ignored node_modules stays: "prefix … already exists"
git commit -m "Remove the harness for its update"
git subtree add --prefix=tooling/harness https://github.com/sladjanstojcic/next-harness.git harness --squash
pnpm install
```

Then run each install command init prints. It is the one step that is not a finding to fix, and
[what this version changed](#what-this-version-changed) says what the commands name. A workspace on
ESLint whose installed ESLint is older than 10.0.0 gets `eslint-version` on its `package.json` until
its command has run. That finding fails the pre-push hook and CI unless the file is on the legacy list, so
do not push the branch before then.

The first update with the `full-folder` skill installs it for Claude Code and Codex.

```text
created .claude/skills/full-folder/SKILL.md: full-folder skill
created .agents/skills/full-folder/SKILL.md: full-folder skill
```

Commit both [generated files](init.md) with `AGENTS.md` and the rest of what init wrote. The local
gates read the updated rules in your working copy. CI reads the commit, where an `AGENTS.md` with
the old rules fails with `agents-block`.

When init replaced or moved the harness rules in a project that a commit already holds, its last line
says what comes next:

```text
The harness changed. On this update branch, run node tooling/harness/cli.ts check ci and give its findings to an agent; merge the branch when the gate passes.
```

The agent fixes the findings on that branch, in as many commits as it needs. It splits a file or a
function by responsibility and never adds an inline disable. A file that belongs in a new place moves
there with `git mv` before it is edited, since the hook judges the path of each edit. When the gate
passes, push the branch and merge it.

With a legacy list, two kinds of finding on a listed file are treated apart. A finding of the
harness's own code rules, such as `folder-size` or `process-comment`, is reported as pre-existing and
does not block; a repository check such as `agents-block` still blocks. A tool finding, from lint, types, the import rules, knip or the duplicate check, is tolerated
in CI only while the file is unchanged against the comparison base, the merge base with the remote
default branch; once the branch changes the file, it blocks. A file whose only findings come from the
new rules is not on the list: the agent fixes it, or you add it after `pnpm harness:unlock`.
`legacy init` refuses while a list exists, and an entry the agent adds is blocked as `legacy-append`.

### What this version changed

New rules, each a finding to fix:

- **Functions:** outside tests and fixtures, a function takes at most 5 parameters (`max-params`),
  nests blocks 4 deep (`max-depth`) and has a complexity of 20 (`complexity`). In a `.ts` file it has
  at most 80 lines, blank lines and comments not counted (`max-lines-per-function`).
- **Content:** `process-comment`, a comment that cites the plan or a task instead of a reason;
  `swallowed-error`, a `catch` that drops the error without a comment that says why;
  `preserve-caught-error`, a new error thrown without the caught one as its cause; `no-nested-ternary`;
  and, under ESLint only, `no-unnecessary-type-assertion`, a cast that does not change the type.
- **Tests:** in Vitest tests and fixtures, `harness-vitest/expect-expect`, a test without an assertion,
  and `harness-vitest/no-restricted-matchers`, a matcher such as `toBeTruthy` that passes for almost any
  value. ESLint reports them once `@vitest/eslint-plugin` is installed; oxlint, as `vitest/…`, needs no
  install but checks only the test and fixture paths its preset lists. Playwright tests are left out. In
  every shape that checks imports with dependency-cruiser, `not-to-test` also reports production code that
  imports a `<name>.fixture.ts`.
- **Folders:** `folder-suffix-sibling` and `one-file-folder` report a folder split by count, and a
  `folder-size` finding points to the `full-folder` skill for a split by topic.
- **After a shell command:** the files the command changed and left different from the last commit are
  formatted, linted and audited, as after an edit. A file the same command commits is left to the Done
  gate ([Known limitations](limitations.md)).
- **CI steps:** `knip-production`, `stryker` and `branch-coverage`, described in [the gates](gates.md#before-a-push-and-in-ci)
  and [Mutation testing and branch coverage](mutation-and-coverage.md). `legacy init` records none of them.
- **ESLint 10:** `eslint-version`, described above, in each workspace on ESLint except a package
  without `src/`.

New abilities, each one optional:

- **Root `scripts/` in a monorepo:** the `scripts` shape gives the folder its own lint, type check and
  tests ([A monorepo's scripts](scripts.md)). Without it no step checks that folder.
- **A session started one folder up:** `init --parent-folder` writes the hooks into the folder above
  the repository ([A folder of repositories](parent-folder.md)).
- **A fixture other workspaces test with:** a package exposes it through an entry of its own, and the
  tests that import it count as its callers ([Packages](packages.md#a-stand-in-other-workspaces-test-with)).
- **Init's install line** names `vitest` for a workspace whose `package.json` does not list it: with
  Vitest only at the root, knip reported the tests and `@vitest/coverage-v8` as unused.
- **Browser tests:** `e2eMinutes` sets how long a run may take, and the run after a failed one repeats
  only the failed files ([the gates](gates.md#before-a-push-and-in-ci)).

`knip-production` runs knip without the tests. It starts from the entries marked with `!` and from
those Knip finds by itself, such as the file the `start` script runs. The presets mark theirs. An entry
your own `knip.config.ts` adds for production code, and that Knip does not find by itself, needs the
mark too, such as `"src/worker.ts!"`; without it, a file or an export only that entry uses is
reported. With a legacy list, an export or a file that only tests import is reported in CI unless its
file is listed and unchanged against the comparison base.

Init prints an install command for a workspace only where a tool the harness needs is missing or older
than the harness's minimum. On ESLint, that command names `eslint@10.16.0` where ESLint is missing or
older than 10.0.0. In a workspace that runs Vitest it may name `@vitest/eslint-plugin`,
`@vitest/coverage-v8`, `@stryker-mutator/core` and `@stryker-mutator/vitest-runner`, each one that is
missing there or below its minimum. Until the last three are installed, `check ci` fails with
`stryker-failed` or `branch-coverage-failed` once a change gives those steps a file to judge. A package without `src/` holds only configuration, runs no tool and is not looked at
([packages.md](packages.md)). A lint config of your own that pins a plugin which fails under ESLint 10
needs that plugin updated as well.

Looser, with nothing to repair:

- Comments no longer count toward a file's 250 lines.
- More code folders take one area subfolder named after its area, as in `src/shared/lib/dates/` of a
  Next.js app. The rules block in `AGENTS.md` names each folder that takes one. A folder it calls flat
  stays flat, such as a [Makerkit](makerkit.md) package's `hooks/` and `schema/` and
  [Supabase](configuration.md#shapes-without-a-page-of-their-own)'s `migrations/`, `schemas/` and `seeds/`.
- A stand-in that several tests share is `<name>.fixture.ts`, beside the code it stands in for, in every
  shape.
- The Done gate judges the files this session's edits and commands changed, and the files that import
  them, so another agent's edits in the same checkout no longer block it. A file another agent writes
  while one of this session's shell commands runs still counts as this session's
  ([Known limitations](limitations.md)).
- The check after a write leaves unused names and file size to the end of the turn, where the Done gate
  and CI report them.
- The removal guard allows a target inside the temp folder and follows `cd`.
- Init ignores `.playwright-mcp/`, where the browser tool writes its logs.
- The block log records when a block clears ([Measuring the harness](reference.md#measuring-the-harness)).

Three kinds of project move code, each by a section of its page. The moved code meets rules that the
old layout did not have, each listed on its rules page with the fix:

- **Electron:** the main process moves from area folders into `src/main/modules/`, `app/` and `lib/`:
  [Moving an older main process](electron.md#moving-an-older-main-process). Its imports meet
  `main-module-public-api`, `main-lib-not-modules`, `main-domain-no-node` and `main-domain-pure`, each
  `domain/` source file other than a test or fixture needs its test (`domain-test`), and its `console` calls belong in
  `src/main/lib/log.ts` ([the shape](electron.md#the-shape)).
- **node-client-server:** each side takes modules, the entries leave `bin/` for the top of their side,
  the tests leave `test/` for a place beside their source on Vitest, and the programs load packages at
  run time: [Moving an older client-server project](node-client-server.md#moving-an-older-client-server-project).
  Its imports meet `module-public-api`, `lib-not-modules`, `domain-no-node` and `domain-pure`, each
  `domain/` source file other than a test or fixture needs its test (`domain-test`), and its `console` calls belong in each side's
  `lib/log.ts` ([its rules](node-client-server-rules.md)).
- **PocketBase:** `pb_hooks/<area>/` moves into `pb_hooks/modules/<area>/`:
  [Moving an older project](pocketbase-rules.md#moving-an-older-project). Its requires meet
  `module-public-api`, `pb-not-to-test`, `lib-not-modules` and `domain-pure`, each `domain/` source file other
  than a test or fixture needs its test (`domain-test`), and an entry's relative `require` is `pb-require-path`
  ([the module boundaries](pocketbase-rules.md#the-module-boundaries),
  [the entry rules](pocketbase-rules.md#the-three-entry-rules)).

### Earlier versions

A project that started from the template without the three subtree lines of
[its first step](new-project.md#1-clone-and-install) holds `tooling/harness/` as plain files, and the
pull stops with `fatal: can't squash-merge: 'tooling/harness' was never added.` Run those three lines
once in place of the pull, on a clean working tree, then `pnpm install` and init. The add brings the
current harness, so it is this update too, and later updates use the pull. It replaces the folder: a
change you made inside it stays only in the history. The template checks the harness as its own code,
and your project does not. The first init after the add sees the record it left and switches the
settings: `eslint.config.ts`, `knip.config.ts` and `vitest.config.ts` leave the vendored harness and
its tests out, and `tsconfig.json` excludes `tooling/harness` and the thin configs.

A version with the `ui-stack` rule also needs each app's shadcn setup, which brings `components.json`,
before your next push. The pre-push hook and CI fail with `ui-stack` on an app without it, and init prints no setup
steps for a project that is already adopted. Run the steps on the app's page:
[Next.js](next-app.md#8-set-up-shadcn), [Vite](vite.md#shadcn) or [Electron](electron.md#shadcn).
With a committed legacy list you may instead add the app's `package.json` to it yourself, after
`pnpm harness:unlock`. `legacy init` refuses while a list exists, and an entry the agent adds is
blocked as `legacy-append`.

A version where the `e2e` and `pocketbase` shapes default to ESLint and Prettier changes a workspace
entry of either shape that sets no `tools`. Before, such an entry ran oxlint and oxfmt. Now init writes
ESLint and Prettier configs into the folder, and the gates run both there. To keep the old behaviour,
add `tools: "oxc"` to the entry. A later version gives an `e2e` entry without `tools` oxc when another
workspace uses oxc, so a Makerkit project's `apps/e2e` needs no `tools`. Otherwise run init, install the
tools it prints and format the folder once with the printed command.
`harness.config.ts` is locked, so the edit is yours, after `pnpm harness:unlock`.

## Before you commit to it

Read [Known limitations](limitations.md) and [What was run](what-was-run.md). The short version: it was tried
on a handful of real projects, all with Claude Code. Codex ran only in small trials.
