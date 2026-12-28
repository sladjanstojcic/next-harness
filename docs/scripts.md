---
title: A monorepo's scripts
nav_order: 4
parent: Adopt it
---

# A monorepo's scripts

In a repository with a workspace at its root, that workspace's tools also check the root `scripts/`
folder. A monorepo has no workspace at the root: `scripts/` is an approved root folder there, and no
step lints, type-checks or tests what sits in it. A script with a type error, an `any` and a failing
test beside it passed the full gate.

The `scripts` shape makes that folder a workspace of its own, with its own lint, type check and tests:

```ts
{ path: "scripts", shape: "scripts", test: "test" },
```

## The shape

```text
scripts/
  package.json, tsconfig.json, README*.md, AGENTS.md, CLAUDE.md, .gitignore
  eslint.config.ts, prettier.config.ts, .prettierignore   written by init
  vitest.config.ts        optional
  <name>.ts               one script
  <name>.test.ts          its test, beside it; <name>.fixture.ts is a stand-in several tests share
  <name>.sh, <name>.sql   a script in another language keeps its extension
```

- The folder is flat. Every file sits directly in it under a kebab-case name, and a subfolder is denied:
  `unknown-root: A scripts workspace is flat: put a script directly in it under a kebab-case name, as <name>.ts with <name>.test.ts beside it; its top also takes package.json, tsconfig.json and its tool configs (scripts layout).`
- A flat folder cannot be split into area folders, so it has no folder-size limit. The file and
  function limits hold. A JavaScript file is denied, as everywhere, except an ESLint or Prettier config.
- Console output is allowed in every `.ts` file: printing is what a script does. The other lint rules
  of the preset hold, and no folder is exempt from the cast rules.
- A script that serves one workspace belongs in that workspace, not here.

## Adopt it step by step

Run on a pnpm monorepo with a Node service and a package, which already held the harness.

1. Give the folder a `package.json` with a `test` script, and list the folder in
   `pnpm-workspace.yaml`:

   ```json
   { "name": "@acme/scripts", "private": true, "type": "module", "scripts": { "test": "vitest run" } }
   ```

2. Add the workspace to `harness.config.ts`, with `test` naming that script, and run
   `node tooling/harness/cli.ts init`. It writes the folder's lint and format configs and prints the
   steps left:

   ```text
   created scripts/eslint.config.ts: harness preset
   created scripts/prettier.config.ts: harness preset
   created scripts/.prettierignore: pnpm-lock.yaml
   ```

3. Install the tools init names, in the folder. Its line holds the lint and format tools only; add
   `typescript`, `@types/node` and the test runner at the versions the other workspaces use:

   ```sh
   cd scripts
   pnpm add -D @eslint/js@10.0.1 eslint@10.16.0 eslint-config-prettier@10.1.8 eslint-plugin-react-hooks@7.1.1 jiti@2.7.0 prettier@3.9.10 typescript-eslint@8.72.1
   pnpm add -D typescript@6.0.3 vitest@5.1.0 @types/node@24.19.2
   ```

4. Write the folder's `tsconfig.json`. Init does not write it, and prints this step until the file
   names what it checks:
   `Give scripts/ a tsconfig.json whose "include" names the scripts (*.ts) and vitest.config.ts when there is one, and not eslint.config.ts or prettier.config.ts, which import the harness (init does not write it).`

   ```json
   {
     "compilerOptions": {
       "strict": true,
       "target": "esnext",
       "module": "nodenext",
       "noEmit": true,
       "allowImportingTsExtensions": true,
       "erasableSyntaxOnly": true,
       "verbatimModuleSyntax": true,
       "types": ["node"]
     },
     "include": ["*.ts"],
     "exclude": ["eslint.config.ts", "prettier.config.ts"]
   }
   ```

5. Format the folder once (`pnpm exec prettier --write .` in it), commit, and run the full gate.

## What the gates run

```text
prettier (scripts): passed
eslint (scripts): passed
eslint-preset (scripts): passed
tsc (scripts): passed
test (scripts): passed
branch-coverage (scripts): skipped (own test script)
```

- `test (scripts)` runs the package script the workspace names in `test`. Without that field the gates
  run Vitest in the folder when one is installed there or in a folder above it, and skip the step
  otherwise; that form was not run here.
- The dependency rules, the unused-code check, the duplicate check and the mutation run do not run
  here: a script is an entry nothing imports.
- A write is judged by the hooks as in any workspace: a file in a subfolder is denied before it is
  written.

With a broken script in the folder, the same run reported it in four steps:

```text
eslint (scripts): failed
  1:31  error  Unexpected any. Specify a different type  @typescript-eslint/no-explicit-any
tsc (scripts): failed
:1 tsc-failed — broken.ts(2,9): error TS2322: Type 'string' is not assignable to type 'number'.
audit: failed
scripts/release/publish.ts:1 unknown-root — A scripts workspace is flat: …
test (scripts): failed
:1 test-failed — The "test" script exited with 1. Its last lines:
```
