---
title: What was run
nav_order: 2
parent: Reference
---

# What was run

Every fresh project passed its last check under the new code quality rules. Every real project still
failed the full gate after the update. See also [Earlier runs](earlier-runs.md) and
[Known limitations](limitations.md).

## Code quality rules

The project runs started on 2026-12-11 with Node 24 on Linux and harness `3df2d7d`. The tables name the
commits used for later checks.

### Updating real projects

Each clone ran `check ci` before and after the update, one project at a time. The update copied the harness
onto a branch, ran the audit, init and the install commands that init printed. It left the project's own
findings for its maintainers. A stub kept Supabase from starting.

| Project                                     | TypeScript files |          Blocking ESLint findings | Other results after the update                                                                       |
| ------------------------------------------- | ---------------: | --------------------------------: | ---------------------------------------------------------------------------------------------------- |
| Next.js with PocketBase                     |             1298 | 344 in the app, 108 in PocketBase | Tests failed before and after the update because the PocketBase binary was missing.                  |
| Vite with a package and browser tests       |              966 |                               305 | The audit wrongly counted 2 documentation folders and 3 folders with one Playwright spec each.       |
| Next.js, Node service, package and Supabase |              643 |                                41 | The database step failed on the stub both times.                                                     |
| Electron before the move                    |             1254 |                               166 | The audit reported 321 files in the old layout.                                                      |
| Node command and service                    |              418 |                                38 | ESLint had 1030 more findings on legacy files. Vitest passed with 0 of 51 test files included.       |
| Makerkit                                    |             1479 |                         No ESLint | No install line or version finding. Oxlint and the audit found 141 issues in the project's own code. |

The counts use full ESLint reports where the gate cut the output short. The PocketBase and Node counts
come from the gate itself. The Node count excludes findings the legacy list allowed.

| Check                                                               | Result                                                                                                                  |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Audit before install and init's install line                        | 10 of 10 ESLint workspaces reported `eslint-version` and asked for `eslint@10.16.0`.                                    |
| Full ESLint reports                                                 | 3066 files, 0 fatal errors. The gate showed only 20 of the Next.js app's 344 findings.                                  |
| Findings read across rules                                          | 58 of 59 confirmed. One `swallowed-error` was debatable because the code returned a failure message but lost the cause. |
| Nested ternaries in that sample                                     | 10 of 10 confirmed in the monorepo's `.ts` files and 10 of 10 in Next.js and Vite `.tsx` files.                         |
| A one-line addition with no new branch in each tested monorepo file | 2 of 5 files failed the 80% threshold solely on old branches.                                                           |

### Moving a real Electron main process

One Claude Code session [moved the main process into modules](electron.md#moving-an-older-main-process).
The tests and build passed. The full gate still failed after the last rerun at `af93464`.

| What changed                    | Result                                                                                                                               |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Files moved                     | 321 from 24 folders. No old folder remained.                                                                                         |
| Modules created                 | 16, with 1 new domain test file                                                                                                      |
| Hook log                        | 10 blocks, all cleared later, 0 false blocks and 0 denials                                                                           |
| App test files listed by Vitest | 483 of 483                                                                                                                           |
| ESLint findings                 | 166 before the move, 162 on the rerun                                                                                                |
| Audit findings                  | 1040 before, 692 on the rerun. All 321 old layout findings cleared. Copying the harness without init left 1 stale `AGENTS.md` block. |
| Production Knip findings        | 113 before, 112 on the rerun. 103 persisted, 10 disappeared and 9 appeared on new module entries.                                    |

Stryker and branch coverage first treated moved files as new code. The last reruns verified that the gate
left out files whose only edits rewrote imports. Neither step measured the app on those reruns.

| Harness                 | Domain files selected by Stryker | Files below 80% branch coverage |
| ----------------------- | -------------------------------- | ------------------------------- |
| `3df2d7d`               | 27, timed out                    | 19                              |
| `7c3c9eb`               | 6, timed out                     | 14                              |
| `01d873c`               | Skipped                          | 1                               |
| `e9f4198` and `af93464` | Skipped                          | Skipped                         |

### Fresh projects under ESLint 10

Each row gives the last check in the linked guide. The Next.js pair used the adoption guide. Cloning the
template was outside that run. The projects used a local split of the harness.

| Project                                                                                             | Command    | Passed | Skipped | Failed |
| --------------------------------------------------------------------------------------------------- | ---------- | -----: | ------: | -----: |
| [create-next-app 16.5.1](next-app.md) with `src/`                                                   | `check ci` |     13 |       2 |      0 |
| [create-next-app 16.5.1](next-app.md) without `src/`                                                | `check ci` |     13 |       2 |      0 |
| [create-vite 9.3.4](vite.md)                                                                        | `check`    |     11 |       2 |      0 |
| [electron-vite](electron.md) after the [first feature](electron-feature.md)                         | `check ci` |     11 |       2 |      0 |
| [create-turbo](monorepo.md), 2 apps and 3 packages                                                  | `check`    |     32 |       8 |      0 |
| [Hono service and a TypeScript package](node-service.md)                                            | `check`    |     19 |       4 |      0 |
| [Node command and service](node-client-server.md) after installing the harness dependencies by hand | `check`    |     10 |       2 |      0 |
| [Next.js with PocketBase](pocketbase.md)                                                            | `check ci` |     17 |       4 |      0 |

Without a merge base the gate skipped Stryker and branch coverage. It also skipped both create-turbo browser
suites and the PocketBase tests, which had no script. The PocketBase route answered on Linux. The Hono service
answered `ok` at `/health`, and the command talked to its service over a Unix socket.
Vite and Electron got the ESLint install line. Electron kept `version: 'detect'` and built without opening a window.
Next.js and create-turbo already had ESLint 10. Commit `369f069` updated the guides. The packages guide was not rerun.

### Agent sessions and deliberate failures

In each Next.js project, two Claude Code sessions ran together. The Done gate included changes by shell,
Write, Edit and a subagent. A type error blocked only the session that wrote it. The other session's shell
command started after those writes finished. The trial did not cover simultaneous writes during that command.

| Deliberate failure in the Next.js app with `src/`            | Result                                                                              |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| Failing Playwright test                                      | The finding named the browser, file, line and test.                                 |
| Playwright timeout set to 8 s in a test copy                 | A second gate waited. Neither run left a listener on port 3210 or a server process. |
| Shell write of a nested lint config outside an agent session | The audit reported `nested-lint-config` even without `harness.config.ts`.           |

In both Next.js and Electron, Claude Code added a feature with a domain rule, test and component.
The Next.js route used the component. The Electron handler sat in `src/main/modules/notes/handlers.ts`.
The write hook denied the old path with `src-shape`. Both sessions ended with a passing gate.

The sessions ran inside the projects because starting above Electron loaded no project hooks. Both sessions
removed scratch files. Neither unused names nor file size blocked a write. The audit caught the downgrade
to ESLint 9 in both projects. Lint caught a rethrow that lost the cause and a test without an assertion.

In Next.js the hook reported a nested lint config after the shell wrote it. A separate session confirmed
that the hook denied the same change before Write. Codex could write the file until the project hooks were
trusted. Its denial after that is included below.

| Project and rule                         | Denied | Cleared within 1 min | Later | Open | False |
| ---------------------------------------- | -----: | -------------------: | ----: | ---: | ----: |
| Next.js, `nested-lint-config`            |      2 |                    0 |     1 |    0 |     0 |
| Next.js, `preserve-caught-error`         |      0 |                    1 |     1 |    0 |     0 |
| Next.js, `swallowed-error`               |      0 |                    0 |     1 |    0 |     0 |
| Next.js, `js-file`                       |      0 |                    0 |     1 |    0 |     0 |
| Next.js, `harness-vitest/expect-expect`  |      0 |                    0 |     1 |    0 |     0 |
| Electron, `nested-lint-config`           |      1 |                    0 |     0 |    0 |     0 |
| Electron, `preserve-caught-error`        |      0 |                    1 |     0 |    0 |     0 |
| Electron, `harness-vitest/expect-expect` |      0 |                    0 |     1 |    0 |     0 |

Denials have no clearing time. Each log had only one quick correction to read. Both restored the cause of
an error on the next edit. The gate cleared the shell fixes, including removal of a test without an assertion.
Codex did not run the feature task.

### Full folders

Neither agent saw the expected `folder-size` finding. In the Next.js app both agents split by topic
before adding an eleventh file. Each started a folder with a single domain rule. When their checks
reported `one-file-folder`, both moved the pricing rules together. In `src/shared/lib/` both moved the date
helpers into `dates/` and left `env.ts` and `log.ts` in place. Claude Code never opened the guide.

| Agent       | Tasks passed | Times it opened `full-folder.md` | Date helpers listed under `dates/`           |
| ----------- | -----------: | -------------------------------- | -------------------------------------------- |
| Claude Code |       2 of 2 | 0                                | 5 of 5 on the next prompt                    |
| Codex       |       2 of 2 | 1, for the shared helpers        | 5 of 5 in a replay of the session-start hook |

### What the runs changed

The harness itself failed its first checks. At `0fe9ab8` the frozen install, audit and live hook probes
passed. The full gate passed on the comparison commit `1d2ccdc`.

| Harness suite                   | Passed | Skipped | Failed | Failure                                                                         |
| ------------------------------- | -----: | ------: | -----: | ------------------------------------------------------------------------------- |
| `0fe9ab8`                       |   3217 |       2 |      1 | Stale removal test. CI also measured 74.34% branch coverage in the shell guard. |
| `3df2d7d` on each of 2 machines |   3226 |       2 |      1 | Same removal test.                                                              |

| Finding                                                                       | Fix                                                                                                                                                                               |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The removal test targeted scratch space. Shell guard coverage fell below 80%. | `d8be13b` changed the target to a folder outside the temporary roots. `1350ebd` separated directory tracking and added tests.                                                     |
| Init crashed on the package's TypeScript 7.                                   | `afdb83f` checks pinned versions. On a fresh copy init stopped for installation, then succeeded.                                                                                  |
| The folder check counted documentation and Playwright specs.                  | `4d880bd` and `8800d7a` restricted the check to source files.                                                                                                                     |
| Stryker could not import the preset in any of 3 monorepo workspaces.          | `893fee4` and `8b0a317` fixed the sandbox. A [root alias can still make a tested file look untested](limitations.md).                                                             |
| Stryker and branch coverage judged moves and import rewrites.                 | `497ef1a`, `01d873c` and `e9f4198` excluded these cases. The Electron rerun confirmed the skips.                                                                                  |
| Vitest silently omitted the old Node test folder.                             | `8382c5c` and `47e2451` made missing unit tests block even on the legacy list.                                                                                                    |
| The guide went unread in 3 of 4 tasks.                                        | `bad6cdc` and `af93464` made init install the skill. Both clients listed [the skill](research/2026-12-11-full-folder-skill/index.md). The later trials below measured actual use. |

### What these runs did not cover

- The real updates skipped `git subtree pull`, init's formatting command and the manual TypeScript config
  change in the Vite app. The real Vite app, monorepo and Node command did not repeat the update after the fixes.
- The fresh PocketBase run covered Linux only. It did not exercise the migration lock, the older layout move
  or the separate rule examples. The Electron window stayed closed.
- The concurrent sessions and full-folder trials ran noninteractively. The logs held too few quick
  corrections to review the planned sample of three per project.
- The harness suite results above predate the fixes. They do not establish a passing full gate on the final branch.

## Harness skill trials

In the [skill trials at `b07d86c`](research/2026-12-12-harness-skills/index.md), Claude Code and
Codex used `full-folder` before each folder split and left it unused in the control. Claude Code also moved
unrelated stock files. Both clients met the file and function limits and wrote tests that caught
both deliberate defects, so the harness kept `full-folder` and skipped `split-file` and `test-behavior`.

## Postgres with Drizzle

Run on 2026-12-21 on a VM with Node 24, pnpm 12.4.2, Postgres 16, drizzle-orm 0.45.4 and drizzle-kit
0.31.11, with the steps on [Postgres with Drizzle](drizzle.md).

| Project                                                          | Result of `check ci`                                                                              |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| This template with a `notes` page that reads Postgres            | Every step passed but Vitest: one harness test expects the template's starter `env.ts` unchanged. |
| A pnpm monorepo: a Hono service and a package, each with Drizzle | Every step passed in both workspaces; Stryker and branch coverage skipped with no merge base.     |

- The runs found three gaps, fixed before the last run: Prettier judged the JSON drizzle-kit writes in
  `meta/`, ESLint could not parse a `drizzle.config.ts` outside a tsconfig that names only `src/`, and
  drizzle-kit needs the `react-server` condition for a package's schema.
- The service answered both routes from its two databases. Through the Claude Code hook, an edit of a
  committed migration, a file drizzle-kit would not write and `drizzle-kit push` were denied. The
  journal, a new migration and `drizzle-kit push --explain` passed.
- Not run: a fresh create-next-app, Drizzle in an app without `src/`, a live agent session.

## Five gaps from a monorepo adoption

Run on 2026-12-23 on a VM with Node 24 and pnpm 12.4.2, on pnpm monorepos made by hand: a Node service
and a package, each on the harness from a local copy of the `harness` branch. Each gap was first
reproduced on the harness as it was, then run again with the fix.

| Gap                                                    | Before                                                                 | After                                                                         |
| ------------------------------------------------------ | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Vitest installed at the root only                      | knip called the tests and `@vitest/coverage-v8` unused in both folders | init's line names `vitest`; `check ci` passed every step it ran               |
| An update in a repository that squash-merges           | `fatal: can't squash-merge: 'tooling/harness' was never added.`        | the remove-and-add steps of [Adopt it](adopt.md#update-the-harness) ran       |
| A fixture another workspace's test imports             | `knip-production` reported its export as unused                        | `check ci` passed every step it ran                                           |
| A broken script and failing test in the root `scripts` | no step reported them                                                  | [the `scripts` shape](scripts.md) failed in lint, types, layout and its tests |
| A session started in the folder above the repository   | no hook ran                                                            | [the hooks of that folder](parent-folder.md) judged it                        |

- The folder of repositories held four with the harness, three of them at the earlier version, and
  one without it. Through the hook command the folder's settings hold: a write of `.env`, a badly named
  file in a repository on the earlier harness, an unlock after `cd mono`, and an unlock and a force push
  behind a pattern or a variable were denied; a write outside every repository and a force push in the
  repository without the harness passed; a file a hidden command wrote was reported after the command
  and at the end of the turn; the session start held the code index of all four.
- A Claude Code 2.1.352 session started in that folder was denied the write of `.env` in a repository
  with the harness's own message, and wrote a file beside the repositories.
- Not run: Codex in the folder above; the squash update against GitHub, which ran against a local
  copy of the branch; a production file that imports another package's fixture entry, which no step
  reports; a fresh create-turbo project.

## A script of your own beside the parent-folder hooks

Run on 2026-12-28 on the same VM, in a folder that holds one clone of this template. The folder's
`.claude/settings.json` first held the entries of a script that passes each event to the repository's
harness, as a project wrote one before `init --parent-folder` existed. Init then added its own entries
and kept the script's.

| One turn through the hook commands the folder's settings hold | Harness entries alone | With the script's entries |
| ------------------------------------------------------------- | --------------------: | ------------------------: |
| Hook commands per event                                       |                     1 |                         2 |
| Entries in the block log for one denied write of `.env`       |                     1 |                         2 |
| The check after a write of one file                           |                 5.8 s |           7.1 s and 8.0 s |
| The end of a turn, three times                                |            27 to 30 s |                54 to 57 s |

- The verdicts were the same both ways: the write was denied, the file with an `any` was reported after
  the write, and the end of the turn blocked twice and gave up at the third, as the repair budget says.
- A Claude Code session started in that folder showed one denial for the write of `.env`; the block log
  gained two entries, and the script was called for the session start, the prompt, the write and the stop.
- Init has since counted the hooks it keeps. With five entries of the script in the folder's settings,
  its line ended as below, on a second run too; with no other hook it ended as before.
  `5 other hook entries stay there: remove one that calls a harness, or every check runs twice.`
- The same day, steps 1 to 5 of [A new project](new-project.md) ran on a fresh clone with Chromium
  already installed: `pnpm check` passed its thirteen steps in 75 s, with `stryker` and
  `branch-coverage` skipped for a tree without changes.
- Also that day, the squash update of [Adopt it](adopt.md#update-the-harness) ran against GitHub on a private
  monorepo of two Node services and four packages, from the version of 2026-12-23. The add first stopped with
  `fatal: prefix 'tooling/harness' already exists.`, since the ignored `node_modules` of the removed folder
  was still there; with that cleared it ran, init changed only `AGENTS.md`, and the full gate passed.
