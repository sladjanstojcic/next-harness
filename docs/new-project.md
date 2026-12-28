---
title: A new project
nav_order: 1
parent: Adopt it
---

# A new project

Start from this template when you have no code yet and the product is one Next.js app. You need Node
24 and pnpm.

The template keeps that app at the repository root. A product that will also have a worker, a second
app or shared packages starts as [a monorepo](monorepo.md) instead. Nothing moves the template's app
into `apps/` for you later.

## 1. Clone and install

```sh
git clone https://github.com/sladjanstojcic/next-harness.git my-product && cd my-product
rm -rf tooling/harness
git commit -qam "Remove the template's copy of the harness"
git subtree add --prefix=tooling/harness https://github.com/sladjanstojcic/next-harness.git harness --squash
pnpm install --frozen-lockfile
node tooling/harness/cli.ts init
```

The three lines between the clone and the install put the same harness files back through
`git subtree`. The clone holds `tooling/harness/` as plain files, and git needs the record that
`git subtree add` leaves before it can [update the harness](adopt.md#update-the-harness). Without that
record the update stops with:

```text
fatal: can't squash-merge: 'tooling/harness' was never added.
```

The template checks the harness as its own code, and your project does not. Init sees the record
`git subtree add` left and switches the template's settings to a project's: `eslint.config.ts`,
`knip.config.ts` and `vitest.config.ts` leave the vendored harness and its tests out, and
`tsconfig.json` excludes `tooling/harness` and the thin configs. Commit what it changed.

Install before you let an agent in. Until `node_modules` exists, the hooks refuse every agent tool
call except the install itself, and say so.

The clone still points at the template and carries its history. Before your first push, point it at
your own repository:

```sh
git remote set-url origin <your repository>
```

For a clean history instead, start it right after the clone, before the three lines:

```sh
rm -rf .git && git init
git add -A && git commit -qm "Start from the next-harness template"
```

A history started after the three lines loses the record again.

## 2. Enable the pre-push hook

```sh
pnpm run prepare
```

This points git at the `.githooks/` folder. From now on `git push` runs the full check first. pnpm
usually runs `prepare` during the install, as you may have seen above. Running it by hand costs
nothing and covers an install done with `--ignore-scripts`.

## 3. Give the project its name

```sh
pnpm rename --name my-product --port 3100 --title "My Product"
```

The script changes three files and nothing else:

- `package.json` gets the name, and its `dev` script becomes `next dev -p 3100`.
- `src/app/layout.tsx` gets the title as its metadata title and description.
- `README.md` gets the title as its first heading.

It prints nothing when it succeeds; `git status` shows the three files.

Still yours to change by hand, because they describe the template and not your product: the heading
in `src/app/page.tsx`, the body of `README.md`, the name in `LICENSE`, the text of `AGENTS.md`
outside the harness markers, and the `docs/` folder. That folder is the harness's own documentation
site; delete it or replace it with your own.

## 4. Install the test browser and start

```sh
pnpm exec playwright install chromium
pnpm dev
```

The browser install prints nothing when that browser is already downloaded. Open
`http://localhost:3100` to see the app on the port you chose, then stop the server with Ctrl-C before
the next step. No secrets are needed; `.env.example` documents the starting environment.

## 5. Check that everything holds

```sh
pnpm check
```

Every step should pass on a fresh clone: format, lint, types, audit, boundaries, unused code, copies,
unit tests, the production build and the browser tests. Mutation testing and branch coverage say
`skipped` while you have changed nothing. This is the same command the pre-push hook and CI run.

It prints a line as each step ends, such as `eslint: passed (12 s)`, and the full report at the end. On
a four-core server the whole check took 75 seconds: step 1 took the harness's own tests out of your
project's run.

If a step fails before you have changed anything, the template is at fault, not you. Look at the
Check badge in the README. A failing test run is printed by its last lines, where the failed tests are
named. Most steps are also a script in `package.json`, such as `pnpm test`, if you want its full output.

## 6. Let the agent in

- **Claude Code:** accept the workspace trust dialog. `.claude/settings.json` wires the hooks.
- **Codex:** trust the project's `.codex/` configuration and review the hooks in `/hooks`. In a
  linked git worktree Codex skips project hooks, so run `pnpm codex:hooks` once to install them at
  user level.

`AGENTS.md` at the root is what the agent reads: the shape, where each kind of code goes and when
the checks run. Add your product's own rules outside the harness markers as it grows; init rewrites
only the part between them. `CLAUDE.md` imports the file for Claude Code. `DESIGN_RULES.md` holds the
default design rules, which the agent is told to read before interface work; the file is yours to
change.

## shadcn

The template comes with shadcn set up: `components.json` with the Base UI style `base-nova`, its
aliases pointed at `src/shared/`, and the button in `src/shared/ui/`. Add a component with
`pnpm dlx shadcn add <name>`. An adopted project gets the same setup from steps that init prints,
shown on [the Next.js page](next-app.md#8-set-up-shadcn).

## A first test

Ask the agent for something small, such as "add a `billing` module with a function that formats a
price". Watch where the files land: `src/modules/billing/domain/`, with a test beside the function.
Then run `pnpm harness:blocks` to see whether anything was refused on the way.

Next: [A working day](working-day.md).
