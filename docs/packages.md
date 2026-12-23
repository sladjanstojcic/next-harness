---
title: Shared packages
nav_order: 4
parent: Adopt it
---

# Shared packages

Without a workspace entry, code under `packages/` gets only the root layout rules.
The `package` shape gives each package the layout of one module of the app, so moving
`apps/<app>/src/modules/<m>/` to `packages/<m>/src/` is a folder move:

```text
packages/<name>/
  package.json          exports "." -> src/index.ts and "./server" -> src/server.ts
  tsconfig.json, README.md, tool configs
  src/
    index.ts            client-safe public entry, named exports only
    server.ts           server-only public entry
    schemas.ts, types.ts
    components/         UI; one optional area subfolder
    server/             queries and I/O; one optional area subfolder; "server-only"
    domain/             pure rules with a test beside each file; one optional area subfolder
    hooks/              use-<name>.ts(x); one optional area subfolder
    lib/                helpers; one optional area subfolder
```

A package has no `modules/`: the package is the module. Its `src/` is checked by the same function as
a module of an app, and Node enforces its public entry through `exports`, which hides every other
file from the workspaces that import it. Modules inside a package would add a second public entry
under the package's own, one only the harness enforces, and a layer of re-exports, and moving an
app's module into a package would no longer be a folder move. A package that grows a second feature
is split into a second package, as a module that grows is split into a new module.

Each folder of `src/` takes one area subfolder, named after its area, as in `src/lib/money/` or
`src/hooks/prices/`; a generic name such as `utils/` is `generic-folder`, and one level more is
`nesting`. Before, `src/hooks/` and `src/lib/` were flat, so an older package needs no move.

- A package holds no `actions/` and no `"use server"`. A Server Action stays in the app's module and
  calls the package's `server.ts`.
- A package does not read `process.env`. The app reads it in `src/shared/lib/env.ts` and passes the value in.
- A relative import that leaves the package, or leaves `src/` from inside it, is `package-boundary`;
  import the other package by its name.
- The package's top level takes configuration only: the tool configs, `.json` and `.md` files, and no
  folder but `src/`. A package without `src/`, such as create-turbo's `typescript-config`, is
  config-only: no tool runs there and init writes nothing into it.
- The harness requires TypeScript, so JavaScript is denied everywhere in a package but for the tool
  config names. create-turbo's `packages/eslint-config/{base,next,react-internal}.js` predate the
  harness: `legacy init` puts them on the legacy list, or convert the package to TypeScript under
  `src/`. `root.jsExceptions` cannot name them, since it covers the repository root only. Name such a
  file in `locked` when agents should not edit it.
- `src/domain/` takes `.ts` files only.
- A backend package such as `pg` or `@supabase/supabase-js` is imported in `src/server/` only; elsewhere
  the audit reports it as `backend-package`, unless the import is `import type`. See
  [the reference](reference.md#shapes-and-backend-packages).
- A `node-service` that depends on the package starts Node with `--conditions=react-server`, since
  `src/server.ts` imports `server-only`; see [A Node service](node-service.md#a-container-image).
- The types a backend's CLI generates sit directly in `src/server/` as `<name>.types.ts` or
  `<name>-types.ts`, such as Supabase's `database.types.ts`. They are vendored as in an app's
  `src/backend/`: exempt from the size limit, lint, knip, jscpd and the gate's format check, and denied
  to direct edits.
- depcruise, knip and jscpd run in each package with `src/`, as in an app. jscpd writes its report
  to `node_modules/.cache/jscpd`, since a package has no `.next/`. dependency-cruiser uses a
  package preset: no cycles, a pure `src/domain/`, `src/server/` internals reached only through
  `src/server.ts`, and `src/index.ts` never reaching server code. Knip takes the files the package's
  `exports` point at as entries and reports one of their exports that no workspace imports.
- A fixture the package exposes through an entry of its own is
  [a stand-in other workspaces test with](#a-stand-in-other-workspaces-test-with).
- ESLint, Prettier, tsc and Vitest run in each package's folder. Init writes
  `harnessEslint({ root: import.meta.dirname, layout: "package" })` there, or prints that line for a
  config the package already has, as create-turbo's `packages/ui/eslint.config.mjs`. With that layout the
  preset allows adapter casts in `src/server/` and keeps `src/domain/` free of React, Next, Node
  built-ins and server code.
- create-turbo generates `packages/ui/src/button.tsx` directly in `src/`. Move such files to
  `src/components/` and export them from `src/index.ts`, or put them on the legacy list.

## A new package

Run on the same project after adoption: a package `packages/pricing` with one pure function, used
from `apps/web`.

1. Create `packages/pricing/` with three files. Only these are needed; every other entry of the layout
   above is where that kind of file goes when the package has one.

   ```json
   {
     "name": "@repo/pricing",
     "version": "0.0.0",
     "private": true,
     "type": "module",
     "exports": { ".": "./src/index.ts" },
     "devDependencies": { "@repo/typescript-config": "workspace:*", "typescript": "7.0.2" }
   }
   ```

   `tsconfig.json`:

   ```json
   {
     "extends": "@repo/typescript-config/base.json",
     "include": ["src"]
   }
   ```

   `src/index.ts` lists the exports by name; its one line is in the next step.

2. Put the function in `src/domain/price-with-tax.ts`, with a Vitest test `price-with-tax.test.ts`
   beside it. The test runs once step 4 has installed Vitest. With create-turbo's `base.json`, which
   sets `NodeNext`, write relative imports with the extension:
   `export { priceWithTax } from "./domain/price-with-tax.ts";`. Without it the type check fails with
   `TS2835`.
3. `node tooling/harness/cli.ts init`. It writes the package's tool configs and scripts and prints four
   next steps: install, format, commit and check. They are steps 4 and 7 here. A new package folder is not locked until the commit that adds it, so an agent
   can do this step too.
4. Run the printed line from the repository root: `(cd packages/pricing && pnpm add -D ...)`. It names the versions the presets are
   tested with, which can differ from the versions the other workspaces already have: pnpm warns that
   `eslint@9` is deprecated, and the check passes with it. The line also replaces the `typescript`
   entry with the TypeScript 6 alias; `tsc` stays the project's TypeScript 7.
5. Add the package to the app that uses it: `(cd apps/web && pnpm add @repo/pricing --workspace)`.
6. Import it in the app, in a new file such as `apps/web/app/pricing/page.tsx`:
   `import { priceWithTax } from "@repo/pricing";`. A file on the legacy list, such as the scaffold's
   `page.tsx`, would have to clear its old findings first.
7. Format the new package and the app that uses it, commit, and run the check:

   ```sh
   (cd packages/pricing && pnpm exec prettier --write .); (cd apps/web && pnpm exec prettier --write .)
   git add -A && git commit -m "Add the pricing package"
   pnpm run check
   ```

   The printed format step names every
   workspace, and the printed commit message still says "Add the harness"; use your own.

The check then has 35 lines, eight of them for `packages/pricing`.

## A stand-in other workspaces test with

A fake that the tests of several workspaces share, such as a canned reply of the package's API, is a
fixture of the package. It sits beside the code it stands in for, and an entry of its own in `exports`
exposes it:

```json
"exports": { ".": "./src/index.ts", "./testing": "./src/domain/agent.fixture.ts" }
```

```ts
import { agentReply } from "@acme/contract/testing";
```

- A fixture is test code, so its callers are tests: for an entry that is a fixture, `knip-production`
  counts the names another workspace's test or fixture imports. An export of it that no test imports
  is still a finding.
- Import the names one by one. An `import * as` of the entry from a test counts for none of them.
- Before this, the step reported every export of such an entry, since only tests import it:
  `packages/contract/src/domain/agent.fixture.ts:4 knip-production — unused export agentReply`.
- Not judged: a production file of another workspace that imports the entry. Inside one workspace
  `not-to-test` reports production code that imports a fixture; across workspaces no step does.
