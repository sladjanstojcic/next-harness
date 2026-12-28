---
title: What init writes
nav_order: 9
parent: Adopt it
---

# What init writes

`node tooling/harness/cli.ts init [--starter] [--codex-user] [--parent-folder] [--force]` is safe to run again. It keeps
other keys and hooks, refuses changed harness wiring unless `--force` is given, and never replaces an
ESLint, Prettier, Vitest, Knip or Playwright config the project already has. A `.dependency-cruiser.json`
with other rules is a conflict that `--force` replaces; with any conflict init writes nothing, lists
every step and ends with "Nothing was written. Rerun with --force to replace the conflicting wiring." `--parent-folder` also writes the hooks into the folder above the
repository, for sessions started there: see [A folder of repositories](parent-folder.md). An event whose settings hold no harness hook, such as one a newer harness
registers or one whose harness hook was removed by hand, gets it without `--force`, as in
`updated .claude/settings.json: harness hooks added in PostToolUseFailure, 1 other hook entry kept`.
A package script of your own under a harness name, such as `check` or
`audit`, also stays: init prints the harness's line for it, and `--force` writes it. The pre-push hook
and CI call the gate directly, so your script changes nothing there.

**Wiring, in every project.** `.claude/settings.json` hooks, `.codex/hooks.json`, `.codex/config.toml`,
`.githooks/pre-push`, `core.hooksPath` and the package scripts `audit`, `check`, `harness:blocks`,
`harness:lock` and `harness:unlock`. It adds
`"prepare": "git config core.hooksPath .githooks"` to the root `package.json`, so a fresh clone gets the
pre-push hook on install; when a `prepare` script exists, it prints that command to add. It never
writes CI: it prints the steps to add until a file in `.github/workflows/` holds their last command,
`cli.ts check ci`, and from then on a line such as
`unchanged .github/workflows/check.yml: runs the CI gate`. A workflow that reaches the gate another way,
as through `pnpm run check`, is not recognised, and the steps are printed again.

**Ignore files.** The root `.gitignore` gets `tooling/harness/node_modules/`, since create-next-app
ignores only `/node_modules`; the audit reports any committed `node_modules` file as
`tracked-node-modules`. It also gets `.playwright-mcp/`, where the Playwright MCP browser tool writes its
logs in the folder the session started in, so the layout check does not report them as `unknown-root`.
Beside a `turbo.json` it also gets `.turbo/`, Turborepo's cache and logs.
The root `.prettierignore`, which Prettier and oxfmt read, gets `tooling/harness`
and `harness.config.ts`, and so does `.eslintignore`, which oxlint reads, when a workspace uses oxc. A
project's `prettier --write .`, `oxfmt` or `oxlint --fix` then leaves the locked harness alone. A
`pocketbase` folder goes in as `/pocketbase`, anchored at the root, so a folder of that name deeper in
the app is still formatted. Init run again rewrites a bare `pocketbase` line, which an older init wrote.

**Tool configs, in each eslint-prettier workspace.** Thin `eslint.config.ts`, `prettier.config.ts`,
`vitest.config.ts`, `knip.config.ts` and `.dependency-cruiser.json` files over `tooling/harness/presets/`,
the missing tool scripts (`lint`, `typecheck`, `test`, `depcruise`, `knip`, `jscpd` and `format`),
`.prettierignore` entries (`pnpm-lock.yaml`, `src/shared/ui`, `.next`) and `.gitignore` entries: its
shape's build output, `reports/mutation/` and `.stryker-tmp/`. With Prettier installed, init formats the
JSON files and tool configs it wrote and names them in one line, `formatted … with prettier`. It
sets `allowImportingTsExtensions` in `tsconfig.json` and excludes `tooling/harness` and the thin configs
from the project's type check, so ESLint lints those configs without types. A next-modules workspace
whose tsconfig, with the files it extends, maps no `@/*` gets `"@/*": ["./src/*"]` (or `["./*"]`
without `src/`), since the starter files and the content rules use that alias. Where a `baseUrl`
other than the tsconfig's folder is in force, or a file it extends sets other `paths`, init prints the
alias to add by hand instead. A Next app the gates build (the one at the root, or a `next-modules`
workspace with `next: true`) also gets `playwright.config.ts`, which runs only
`e2e/**/*.test.ts`; the CI browser step reports `playwright: skipped` until such a file exists. With
`--starter` the app at the root gets `e2e/smoke.test.ts` and `e2e/accessibility.test.ts`, which runs axe on
the home page and expects no violations; while that file exists, the tools line names
`@axe-core/playwright`. Both expect create-next-app's page, so an app in a monorepo writes its own. A `test`
script that does not run Vitest gets no `vitest.config.ts`; init prints the `test: "test"` line for
`harness.config.ts` instead. In a workspace without `src/`, the ESLint config passes
`layout: "app-root"`, the ignore entry is `shared/ui`, and depcruise and jscpd read `app/`, `modules/`
and `shared/`.
A `pocketbase`, `e2e` or `scripts` workspace gets only three of these: `eslint.config.ts`,
`prettier.config.ts` and its own `.prettierignore`, with no script, no other config, no `tsconfig.json`
edit and no `test: "test"` line. For an `e2e` or `scripts` folder whose `tsconfig.json` is missing or
names no files, init prints a step to give it one: `tests` and `playwright.config.ts` for `e2e`, the
scripts and their `vitest.config.ts` for `scripts`.

**Agent rules.** `AGENTS.md` gets the harness's rules for the agent, and `CLAUDE.md` the line that
brings them to Claude Code; see [below](#agentsmd-and-claudemd).

**Splitting a full folder.** Init installs the `full-folder` skill at the repository root for
[both clients](research/2026-12-11-full-folder-skill/index.md). Commit both files.

```text
created .claude/skills/full-folder/SKILL.md: full-folder skill
created .agents/skills/full-folder/SKILL.md: full-folder skill
```

Init builds both files from `tooling/harness/guides/full-folder.md`. It reports `unchanged` on a rerun
and `updated` when it replaces an older generated copy. Edits to a generated copy are lost on update.
It reports `kept` for a file without the harness marker or a path through a symbolic link. In that
case, move the link or rename your skill's folder and its `name` in `SKILL.md` before you run init
again. For example, you can keep your skill and its supporting files in `.agents/skills/custom/`
or `.claude/skills/custom/` without changing the root layout.

**Design rules.** A project with an interface and neither `DESIGN_RULES.md` nor `docs/DESIGN_RULES.md`
gets a default `DESIGN_RULES.md` at its root: what the interface never and always does, and the
screenshots in light and dark mode and at 390 px to take before interface work is done. A project has
an interface when one of its workspaces is `next-modules`, `vite-spa` or `electron-vite`, or has
`components.json` at its top. Init never replaces the project's own file, also not with `--force`, and
the file is not locked, so you change it as you like. A path init cannot read, such as a folder or a
broken link, is reported and left alone:

```text
created DESIGN_RULES.md: default design rules
kept DESIGN_RULES.md: your design rules stay
kept docs/DESIGN_RULES.md: your design rules stay
kept DESIGN_RULES.md: cannot be read (EISDIR); init leaves it alone
```

When both files exist, the root one counts. Only the repository root and its `docs/` count, also in a
monorepo: an `apps/web/DESIGN_RULES.md` is not read. In a project with an interface, the code index
starts with a line that tells the agent to read the file before interface work.

**Tools.** Init prints one install line for each workspace that needs one: only tools that are missing,
or below the minimum the presets work with. An installed tool at or above the minimum stays, also when
newer. In a workspace below the root that runs knip, the line also names `vitest` while the workspace's
own `package.json` does not list it, even when a folder above installs it: knip reads that file. The presets import no tool
package; they load each tool from the workspace that calls them.

## AGENTS.md and CLAUDE.md

Init writes the rules the agent reads into `AGENTS.md`, between two marker lines. The block holds the
shape's layout and "where code goes" sections, then the checks, the lock, the repair budget and what
linters cannot see. Every
path and rule in it comes from the shape's code. With several workspaces, the workspaces that use the
same guide share one pair of sections, whose headings name their folders, and one line above the
pairs says that each pair's paths start at those folders. The block goes at the top of the file and
your own text follows it, outside the markers:

```text
created AGENTS.md: harness rules
updated AGENTS.md: harness rules added at the top, your text kept
updated AGENTS.md: harness rules moved to the top, your text kept
updated AGENTS.md: harness rules replaced, your text kept
unchanged AGENTS.md: harness rules
```

The first is a project without the file, the second one with its own text: that text stays as it
was, one blank line below the block. The third is a file whose block sits below text of its own, as
an older init wrote it: the block moves to the top and the rest stays in its order. The fourth comes
after a harness update changed a rule. In a project that a commit already holds, the third and the
fourth make init print, as its last line, the line that starts [the repair path](adopt.md#update-the-harness).
The block is at the top because an agent reads it first, and
Codex stops reading at 32 KiB: past that, only your own text is cut. The block is compared with every
run of spaces and line breaks counted as one, so your own Prettier may rewrap it.

The audit rule `agents-block` keeps the block current. A missing, broken or stale block, or one below
text of your own, fails the audit, and with it the gate:

```text
AGENTS.md:1 agents-block — The harness rules in AGENTS.md are missing, out of date or below other text. Run: node tooling/harness/cli.ts init, then commit only AGENTS.md and CLAUDE.md; any other step init prints is the user's.
```

The agent may run init: plain `node tooling/harness/cli.ts init` passes the shell guard while the
harness is locked, and `AGENTS.md` is not locked; `init --force` is denied. That fixes the block. When
init also writes or prints something else, such as wiring a harness update adds, that part is yours,
as the message says. Init prints the Tailwind and shadcn steps only before the commit that adds the
harness, or for a workspace folder no commit has held yet.

Init leaves the file alone when its markers do not form one block, and says what to do:

```text
kept AGENTS.md: holds harness markers that do not form one block; remove the stray marker and rerun init
```

Claude Code reads `CLAUDE.md`, not `AGENTS.md`. Init creates `CLAUDE.md` with the one line
`@AGENTS.md`, which imports the other file. Init counts `@AGENTS.md` or `@./AGENTS.md` anywhere in the
text as that import, and a `CLAUDE.md` that is a link to `AGENTS.md` as the file itself. A `CLAUDE.md`
of your own without the import is kept, and its change becomes a printed step:

```text
kept CLAUDE.md: add the line @AGENTS.md so Claude Code reads the harness rules
  2. Make the change each kept file above asks for: CLAUDE.md, tsconfig.node.json
```

Until that line is in, Claude Code works without the harness's rules. Init checks only `CLAUDE.md` at
the root, not `.claude/CLAUDE.md` or a file in a subfolder.

Codex reads `AGENTS.md` itself, up to 32 KiB. Past that, init prints a note:

```text
AGENTS.md is 48307 bytes; Codex stops reading project instructions at 32 KiB (project_doc_max_bytes). Shorten the part outside the harness block.
```

The block sits at the top of the file, so past that size it is your own text Codex leaves unread.
The note counts the root `AGENTS.md` only. Codex's AGENTS.md page calls the limit the combined size of
the files it reads, so an `AGENTS.md` in a subfolder may count too; with such files, keep the root file
well under 32 KiB.

## Your own ESLint config

A project's own ESLint, Prettier, Vitest, Knip or Playwright config is never replaced, even with
`--force`. The file stays where it is, init prints the lines that add the preset to it, and the file
is locked like init's own:

```js
import { harnessEslint } from "../../tooling/harness/presets/eslint.ts";

export default defineConfig([...nextVitals, ...nextTs, ...harnessEslint({ root: import.meta.dirname, base: false })]);
```

A config that exports a variable has no array to add a spread to. Init then prints two lines
that replace its `export default`. They work for an array and for a single config object, and the
array has a name because Next's lint rules warn on an anonymous default export:

```js
const harnessConfig = [...[nextJsConfig].flat(), ...harnessEslint({ root: import.meta.dirname, toolsFrom: "@repo/eslint-config" })];
export default harnessConfig;
```

Init reads two things from a kept config, from its text and from the packages it imports:

- **The TypeScript base.** A config that brings `typescript-eslint` or `eslint-config-next`, as
  create-next-app's does, gets `base: false`: the preset adds only the harness's rule blocks, since
  ESLint refuses a plugin defined twice.
- **The Next rules.** A config that brings `@next/eslint-plugin-next` or `eslint-config-next` gets the
  preset's base without `next: true`.

The React hook rules need no line of their own. Your config, or `eslint-config-next`, may already
register `eslint-plugin-react-hooks` as `react-hooks`, and ESLint refuses a second copy under that name.
So the preset registers its copy as `harness-react-hooks`, sets `rules-of-hooks` and `exhaustive-deps`
there as errors, and switches off `react-hooks/rules-of-hooks` and `react-hooks/exhaustive-deps`, so each
finding is reported once. Your plugin's other rules stay as you set them. The plugin must be loadable
from the workspace: init's install line names it when it is not. The hook rules hold in next-modules and
package workspaces and in an Electron renderer, not under `e2e/`, `scripts/` and `tooling/`.

An imported package counts through its `package.json` in the workspace's `node_modules`; its
devDependencies count only when it is a workspace package. create-turbo's `@repo/eslint-config` brings
Next's plugin and no `typescript-eslint`, so its apps get the full base without `next`. For such a
package init also prints `toolsFrom: "@repo/eslint-config"`: a tool the workspace does not install
itself, such as `@eslint/js`, is loaded from that package, and init does not ask to install it. A copy
the workspace does install still wins.

**TypeScript 7.** It ships no JavaScript API, which `typescript-eslint` needs. Where a workspace
resolves TypeScript 7 or newer, init's install line adds
`"typescript@npm:@typescript/typescript6@^6.0.2"`: TypeScript 6 under the name `typescript`. That
package's binary is `tsc6`, so `tsc` stays the project's own. Where no folder above the workspace holds
a TypeScript, the line also adds `typescript-native@npm:typescript@<version>`, which keeps that `tsc`.

**Turborepo.** With `--starter` and a `turbo.json` at the root, init prints one more step: declare
`NODE_ENV` in `globalEnv`, because the starter `env.ts` reads it. Init does not edit `turbo.json`.

A project's own Prettier config
is kept as it is, with its style.

## The preset check

The lock is what protects a project's lint config. The second line is a check, in CI and in Done when a
tool config, the workspace's `package.json` or `harness.config.ts` changed, that the preset is still
active. One Node process asks the workspace's own ESLint for the config of one freshly named path in
every folder and extension the shape allows code in. Every rule the preset sets on that path must hold as
an error with the harness's options; for the five size rules a stricter limit holds too. Otherwise a
`preset-missing` finding names the rule and the path.
Two gaps no probe closes: the config file is code and can read the check's arguments, and a rule turned
off only for `.mts` or `.cts` files goes unseen while the shape denies those extensions.
The check reads a size rule's `max` only. A `maximum` beside a `max`, which ESLint reads first in
`max-depth`, `max-params` and `complexity`, passes unseen, and so does `complexity`'s `variant`. A bare
`"max-params": "error"` gives a `preset-missing` finding although its default of 3 is stricter.
