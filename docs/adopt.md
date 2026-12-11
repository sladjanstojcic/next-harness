---
title: Adopt it
nav_order: 5
---

# Adopt it

There are two ways in. A new project starts from this template. An existing project adds one folder,
`tooling/harness/`, and keeps everything it has.

## Pick your guide

| Your project                            | Guide                                               |
| --------------------------------------- | --------------------------------------------------- |
| Nothing yet                             | [A new project](new-project.md)                     |
| Existing Next.js app                    | [An existing Next.js project](next-app.md)          |
| Turborepo or other monorepo             | [A monorepo](monorepo.md)                           |
| Electron app (electron-vite)            | [An Electron project](electron.md)                  |
| Vite single-page React app              | [A Vite single-page app](vite.md)                   |
| Node HTTP service (Hono or similar)     | [A Node service](node-service.md)                   |
| Node command and service in one package | [A Node command and service](node-client-server.md) |
| Makerkit project                        | [A Makerkit project](makerkit.md)                   |
| PocketBase backend beside a Next.js app | [A PocketBase backend](pocketbase.md)               |

Each guide also starts from nothing: it names the command that creates such a project, and then the
numbered steps, as they were run on a fresh one. The guide for a Node command and service names none: it
starts from a package that already has the layout it describes. A Makerkit walkthrough is not written yet.
[Shared packages](packages.md) covers adding a package to a monorepo afterwards.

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

Then run the install line init prints. It is the one step that is not a finding to fix: in this version
it moves the project to ESLint 10. The pre-push hook and CI fail until it has run, so do not push the
branch before then. Commit what init wrote, `AGENTS.md` with it. Until `AGENTS.md` is committed, the
Done gate, the pre-push hook and CI fail with `agents-block`.

When init replaced or moved the harness rules in a project that a commit already holds, its last line
says what comes next:

```text
The harness changed. On this update branch, run node tooling/harness/cli.ts check ci and give its findings to an agent; merge the branch when the gate passes.
```

The agent fixes the findings on that branch, in as many commits as it needs. It splits a file or a
function by responsibility and never adds an inline disable. A file that belongs in a new place moves
there with `git mv` before it is edited, since the hook judges the path of each edit. When the gate
passes, push the branch and merge it.

With a legacy list, a file already on it is tolerated until someone touches it. A file whose only
findings come from the new rules is not on the list: the agent fixes it, or you add it after
`pnpm harness:unlock`. `legacy init` refuses while a list exists, and an entry the agent adds is
blocked as `legacy-append`.

### What this version changed

New rules, each a finding to fix:

- **Functions:** at most 5 parameters (`max-params`), blocks nested 4 deep (`max-depth`), a complexity
  of 20 (`complexity`) and, in a `.ts` file, 80 lines (`max-lines-per-function`).
- **Content:** `process-comment`, a comment that cites the plan or a task instead of a reason;
  `swallowed-error`, a `catch` that drops the error without a comment that says why;
  `preserve-caught-error`, a new error thrown without the caught one as its cause; `no-nested-ternary`;
  and `no-unnecessary-type-assertion`, a cast that does not change the type.
- **Tests:** `harness-vitest/expect-expect`, a test without an assertion, and
  `harness-vitest/no-restricted-matchers`, a matcher such as `toBeTruthy` that passes for almost any value.
- **Folders:** `folder-suffix-sibling` and `one-file-folder` report a folder split by count, and a
  `folder-size` finding says to split by topic.
- **After a shell command:** the files the command changed are formatted, linted and audited, as after
  an edit.
- **CI steps:** `knip-production`, `stryker` and `branch-coverage`, described in
  [the gates](gates.md#before-a-push-and-in-ci). `legacy init` records none of them.
- **ESLint 10:** `eslint-version` on the `package.json` of each workspace whose installed ESLint is older
  than 10.0.0.

`knip-production` runs knip without the tests, from the entries marked with `!` only. The presets mark
theirs. An entry your own `knip.config.ts` adds for production code needs the mark too, such as
`"src/worker.ts!"`; without it that file counts as test or tooling code there, and a file or an export
only it uses is reported. With a legacy list, an export or a file that only tests import is reported in
CI unless its file is already on the list.

Init's install line names `eslint@10.16.0` where ESLint is older, and `@vitest/eslint-plugin`,
`@vitest/coverage-v8`, `@stryker-mutator/core` and `@stryker-mutator/vitest-runner` wherever it names
Vitest. A package without `src/` holds only configuration, runs no tool and is not looked at
([packages.md](packages.md)). A lint config of your own that pins a plugin which fails under ESLint 10
needs that plugin updated as well.

Looser, with nothing to repair:

- Comments no longer count toward a file's 250 lines.
- Every folder that holds code takes one area subfolder named after its area, `shared/lib/` included, as
  in `shared/lib/dates/`. A folder a tool reads flat, such as Supabase's `migrations/`, stays flat.
- A stand-in that several tests share is `<name>.fixture.ts`, beside the code it stands in for, in every
  shape.
- The Done gate judges the files this session wrote or its commands changed, and the files that import
  them. Another agent's changes in the same checkout do not block it.
- The check after a write leaves unused names and file size to the end of the turn, where the Done gate
  and CI report them.
- The removal guard allows a target inside the temp folder and follows `cd`.
- Init ignores `.playwright-mcp/`, where the browser tool writes its logs.

Three kinds of project move code, each by a section of its page:

- **Electron:** the main process moves from area folders into `src/main/modules/`, `app/` and `lib/`:
  [Moving an older main process](electron.md#moving-an-older-main-process).
- **node-client-server:** each side takes modules, the entries leave `bin/` for the top of their side,
  the tests leave `test/` for a place beside their source on Vitest, and the programs load packages at
  run time: [Moving an older client-server project](node-client-server.md#moving-an-older-client-server-project).
- **PocketBase:** `pb_hooks/<area>/` moves into `pb_hooks/modules/<area>/`:
  [Moving an older project](pocketbase-rules.md#moving-an-older-project).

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

Read [Known limitations](limitations.md) and [What was run](what-was-run.md). The short version: it
was tried on a handful of real projects, all with Claude Code. The Codex hooks are covered by unit tests
only.
