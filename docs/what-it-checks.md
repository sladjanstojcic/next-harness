---
title: What this one checks
nav_order: 3
---

# What this one checks

Six families of rule. Each one below has the rule, the reason for it, and the message the agent gets
when it breaks the rule. Every message says what to do instead, so the agent can correct itself.

The examples use a module named `billing`. In a project without `src/`, read every path on this page
without the `src/` prefix.

## One shape

Routes live in `src/app/`. Features live in `src/modules/<module>/`. Code used across features lives
in `src/shared/`. Nothing else goes under `src/`, and nothing new goes at the repository root.

Inside a module the folders are fixed too: `components/`, `server/`, `domain/` and `actions/`, with `index.ts`
and `server.ts` as its public entries. A module needs an entry only once something outside it imports it. An
optional `src/backend/` holds the connection to a database or hosted backend: the client and, at its top, the types
its CLI generates. A folder named `utils`, `helpers`, `common` or `misc` is refused wherever it appears. Area folders
go one level deep in every folder that holds code, `src/shared/lib/` too, whose `env.ts`, `log.ts` and other files the
rules name stay at its top. A folder a tool reads flat, such as Supabase's `migrations/` or PocketBase's
`pb_migrations/`, stays flat, and its denial says why. Past that, the agent splits a new module when the
responsibility warrants it, and says why in its report.

A closed shape means there is one answer to "where does this go?". Without it, every helper folder
becomes a second architecture beside the first.

```text
agent writes   src/utils/format-price.ts
harness says   src-shape: Put routes in src/app/, feature code in src/modules/<module>/, and
               cross-cutting utilities in src/shared/lib/.

agent writes   src/modules/billing/domain/utils/tax.ts
harness says   generic-folder: Name the domain/ subfolder after its area (e.g. pricing/,
               documents/); code shared across modules belongs in src/shared/lib/.
```

This check runs before the write. The file is never created.

The checks below run after the write, so their findings name the file and line first: `file:line rule — message`.
Unused names and the file line limit wait for the end of the turn: the Done gate and `check ci` report them.

A shell command gets the same checks on the files it changed, except a file left equal to HEAD, as after a checkout or a
pull. On the template this adds about 2.6 s to a command that changes one source file, measured on Linux with 4 CPUs.
Before a command runs, the guard [`rm-outside-repo`](configuration.md#the-other-fields) checks a removal against the checkout and temp folder.

## Limits

A file has at most 250 lines. Blank lines count and comments do not, so deleting a comment never brings a file under
the limit. A route's `page.tsx` has at most 60 lines, comments included. A folder has at most 10 source files; test
code beside its source does not count: tests, type tests (`<name>.test-d.ts`) and fixtures. A `folder-size` finding
says to split by topic, never by count, and to read `tooling/harness/guides/full-folder.md`. Two shapes of a split by
count are reported too: `folder-suffix-sibling`, a folder that repeats a sibling's name with a suffix
(`printer-routes/` beside `printer/`), and `one-file-folder`, an area subfolder or a module that holds one source
file, checked at the end of the turn. Tests, type tests, fixtures and an e2e workspace's Playwright specs do not count
there. A folder that also holds the kit's files, a workspace's own folder, a route folder and the root folders outside
code, such as `docs/` and `.github/`, are never one; `tooling/` and `scripts/` are judged.

A function has at most 5 parameters, blocks nested at most 4 deep and a complexity of at most 20, the number of paths
through it. In a `.ts` file it has at most 80 lines; blank lines and comments do not count. A `.tsx` component is
mostly markup, so it has no line limit, and tests have none of the four limits. ESLint's `max-params`, `max-depth`,
`complexity` and `max-lines-per-function` set them. A workspace linted with oxlint (`tools: "oxc"`, as in Makerkit)
gets the same values from the harness's own oxlint pass over the files the project owns.

A size finding says how to split: "Split by responsibility: move one cohesive part (a rule, a query, a component) into
its own file named after it; do not delete comments or join lines to fit." The Done gate, and `check ci` with a legacy
list, add it to every file and function size finding from ESLint and oxlint. `check ci` without a legacy list shows
ESLint's own report, cut to 40 lines, with the advice once after it.

The numbers matter less than having them. A limit forces the split at the moment a file grows past it, when the agent
still knows what the two halves are.

```text
agent grows    src/app/invoices/page.tsx to 84 lines
harness says   src/app/invoices/page.tsx:1 thin-page — page.tsx has 84 lines (maximum 60); move
               UI into src/modules/<module>/components/ and import it through index.ts.
```

Generated code is exempt: the shadcn components in `src/shared/ui/` are not yours to split.

## Boundaries

Another module, or a route, uses a module only through `index.ts`, `server.ts` or an action file. `shared/` never
imports a module. Modules do not import each other in a circle. Code in `domain/` is pure: no React, no I/O, and a
test beside every file. Only tests import a fixture, `<name>.fixture.ts`, the stand-in several tests share, and a test
may import another module's fixture directly; production code that imports one is `not-to-test`. Module rules of [Electron](electron.md#the-shape) and [client-server](node-client-server-rules.md#boundaries).

Boundaries are what let you change the inside of a module without reading the rest of the project. An agent reaching
into another module's internals removes that, one import at a time. Boundaries are checked when the agent says it is
done, and again before a push.

```text
agent imports  billing's server/load-invoices.ts from the reports module
harness says   src/modules/reports/server/monthly-report.ts:1 module-public-api —
               src/modules/reports/server/monthly-report.ts →
               src/modules/billing/server/load-invoices.ts. Import another module through
               index.ts, server.ts or actions/<name>-action.ts, which may sit in one area
               folder; keep internal imports inside their own module.
```

A backend package, such as `@supabase/supabase-js` or `pg`, is imported only in `src/backend/`. Everything else
imports that one client, or the package's types with `import type`. Otherwise every module opens its own connection,
with its own settings.

```text
agent imports  @supabase/supabase-js in src/modules/billing/server/load-invoices.ts
harness says   src/modules/billing/server/load-invoices.ts:1 backend-package — Import a backend
               package only in src/backend/, which holds the one client; elsewhere import that
               client, or the package's types with "import type".
```

## No copies, no workarounds

The same function body may not exist under two names. Unused exports and files are reported. So are pasted blocks.
`any`, `as never`, `@ts-ignore` and comments that switch off a lint rule are errors. A type test, named
`<name>.test-d.ts` as Vitest's type tests are, may use `@ts-expect-error`, since an expected type error is what it
checks. `@ts-ignore` and `@ts-nocheck` stay errors there too. A cast that does not change the type, such as
`String(id) as string`, is `no-unnecessary-type-assertion`; ESLint reports it, and the `oxc` tool set does not.

Copies are how a project ends up with one price formatter in three modules. The copy check runs when the agent says it
is done. Workarounds are how a failing check turns into a passing one without the problem being fixed.

```text
agent writes   formatMoney in src/modules/reports/domain/totals.ts, with the body of formatPrice
harness says   src/modules/reports/domain/totals.ts:12 duplicate-export — formatMoney is
               src/modules/billing/domain/format-price.ts#formatPrice under another name. Reuse
               that export; put cross-module logic in src/shared/lib/ or src/shared/components/.
```

At session start the agent also gets an index of every module's public exports. That is the guide
for this rule: it sees what exists before it writes.

A comment outside test code (`<name>.test.ts`, `<name>.test-d.ts` or `<name>.fixture.ts`) that cites the work instead
of a reason is `process-comment`: a path under `docs/superpowers/`, `docs/plans/` or `.superpowers/`, or
`spec line 40`, `Task 3:`, `ruling 4`, `review round 2` or `finding 5`. `task` with a number and a colon, as in `task 1:`,
or a number after `ruling` or `finding` reads as a citation, so a product comment such as `// skip finding 0` needs other words.

```text
agent writes   // Task 3: keep this, in src/modules/notes/domain/sort-notes.ts
harness says   src/modules/notes/domain/sort-notes.ts:4 process-comment — Comments say why the
               code is this way; the history of the work (plan, task, review round) belongs in
               the commit or the plan.
```

A `catch` outside a test file that neither reads the error it caught nor throws, and holds no comment,
is `swallowed-error`. A catch that returns an empty result on purpose says why in one comment inside
its braces.

```text
agent writes   } catch { return []; }, after reading a file in src/modules/notes/server/read-notes.ts
harness says   src/modules/notes/server/read-notes.ts:7 swallowed-error — This catch drops the error.
               Log it, rethrow it, or say in a comment inside the block why dropping it is right.
```

A `catch (error)` that throws a new error passes the caught one on as its cause, `{ cause: error }`, so the first
error's message and stack stay in the report. A ternary inside another ternary is reported too; write it as early
returns, an `if` chain or a lookup map. ESLint's rules `preserve-caught-error` and `no-nested-ternary` report these,
in tests as well; the harness's oxlint pass runs the same two.

```text
agent writes   } catch (error) { throw new Error("notes.json is not valid JSON"); }
harness says   src/modules/notes/server/read-notes.ts:5 preserve-caught-error — There is no
               `cause` attached to the symptom error being thrown.
agent writes   count === 0 ? "none" : count === 1 ? "one note" : "notes"
harness says   src/modules/notes/domain/note-label.ts:2 no-nested-ternary — Do not nest ternary
               expressions.
```

A Vitest test without an assertion is `harness-vitest/expect-expect`; a call to an `expect…` or `assert…` helper
counts as one. `toBeDefined`, `toBeTruthy` and `toBeFalsy`, also after `.not`, `.resolves` or `.rejects`, and
`.not.toBeUndefined` are `harness-vitest/no-restricted-matchers`, since they pass for almost any wrong value;
`.not.toBeNull` passes. Both rules come from `@vitest/eslint-plugin` once the workspace has installed it, and skip
Playwright tests in `e2e/`; the oxlint pass runs them on tests in `src/`, `app/`, `modules/`, `shared/` and
`scripts/`.

## React and shadcn

The React hook rules are errors, not warnings. In a project set up for shadcn, a raw `<button>`, `<input>`,
`<select>`, `<textarea>`, `<label>`, `<table>` or `<dialog>` outside the generated `shared/ui/` is reported.

Without this an agent hand-styles a look-alike of a component the project already has, and the interface drifts apart
one button at a time.

```text
agent writes   <button className="rounded px-3 py-2">Save</button>
harness says   src/modules/billing/components/save-bar.tsx:14 no-restricted-syntax — Use the
               shadcn component from src/shared/ui/ instead of a raw <button>; add a missing one
               with `pnpm dlx shadcn add button`. If shadcn has no component for this, say so in
               the handoff before building it by hand.
```

A `layout.tsx` that wraps its `{children}` in `<Suspense>` needs a `loading.tsx` beside it. Without
one, a page that loads data during a navigation falls back to the layout's boundary, and the fallback
replaces the whole layout, sidebar included. The user sees a blank screen between pages. A
`loading.tsx` puts its own boundary inside the layout, around the page, so the layout stays on screen.
The check runs when the agent says it is done, since the agent writes the layout one call before its
`loading.tsx`.

```text
agent writes   <Suspense fallback={...}><Panel>{children}</Panel></Suspense> in a layout
harness says   src/app/(panel)/layout.tsx:9 layout-loading — This layout wraps its children in
               <Suspense>, so a page that loads data on navigation replaces the whole layout with
               that fallback. Add loading.tsx beside this layout, with a skeleton of the page, so
               the layout stays on screen.
```

Every app is built with TypeScript, Tailwind and shadcn. The full audit, which Done, the pre-push
hook and CI run, reports a Next, Vite or Electron app without shadcn's `components.json` at its top.
Without that file the rule above is off, so an app that skipped the setup would pass every check.
Tailwind is set up by init's steps and not checked: `package.json` shows that the package is listed,
not that it is used, and shadcn cannot be set up without it.

```text
agent adds     apps/admin/, a Next app, without the shadcn setup
harness says   apps/admin/package.json:1 ui-stack — This app has no components.json: every app is
               built with TypeScript, Tailwind and shadcn. Set shadcn up with the steps on
               https://sladjanstojcic.github.io/next-harness/next-app.html; they change locked
               tool configs, so the user unlocks first.
```

## The lock

The agent cannot edit the harness itself, the hook settings, the git hooks, the CI workflow or the tool configs such
as `tsconfig.json` and the ESLint config. Only you can open the lock, with `pnpm harness:unlock` in your own terminal.
It closes again after four hours.

A check the agent can edit is a check the agent can remove. The quickest way past a failing lint
rule is to delete the rule, and an agent under pressure to finish will find it.

```text
agent edits    tsconfig.json
harness says   tsconfig.json is part of the harness and is locked. Ask the user to run
               `pnpm harness:unlock` in their own terminal (valid 4 hours), make the change with
               them, then `pnpm harness:lock`.
```

The agent also cannot run the unlock itself. That command is refused when it comes from the agent.

## The complete rules

This page shows the families. The rules as the agent reads them are in
[AGENTS.md](https://github.com/sladjanstojcic/next-harness/blob/main/AGENTS.md); the details are in
[harness.config.ts](configuration.md) and [Guards and gates](gates.md). Other kinds of project have their own shape
with the same ideas; see [Adopt it](adopt.md). The hooks and migrations of a PocketBase backend have one too: modules
in `pb_hooks/modules/`, three rules for an entry file, the module boundaries, and `pb-boundary` for imports between
the folder and the app. Its own ESLint config takes the preset's `pocketbase` layout; see [PocketBase
rules](pocketbase-rules.md). A folder of Playwright tests gets the `e2e` layout, where spec and setup files may assert
and cast and page objects may not.
