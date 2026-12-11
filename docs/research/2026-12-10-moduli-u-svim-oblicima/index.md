---
title: Modules in every shape
nav_order: 14
parent: Reference
---

# Modules in every shape

The `pocketbase` shape can take modules as the Electron main process and the client-server service have them. Its
entries stay flat at the top of `pb_hooks/`, because PocketBase loads only the files directly in that folder. Each
module sits in `pb_hooks/modules/<module>/`, and an entry reaches it with `require`. A run of PocketBase 0.40.5 showed
this layout working. The `package` shape already is one module: a package's `src/` is checked by the same function as
a module of an app. This page recommends keeping the package layout as it is, and draws the other choice for the user
to compare.

The question came from the user's decision of 2026-12-10: every shape whose layout the harness decides groups feature
code in modules with a public entry. `makerkit-app` and `makerkit-feature` keep the kit's own layout, and `supabase`
and `e2e` hold no feature code, so this page covers `pocketbase` and `package` only.

The facts were checked on 11 December 2026, on the harness at commit `647757c`, branch `feat/code-quality-rules`.
The source copies are in the `sources/` folder beside this page. A sentence that starts with "Conclusion:" is this research's reading
of the facts.

## PocketBase

### What PocketBase decides

PocketBase runs the hooks in goja, an embedded JavaScript engine. The harness's own build turns the TypeScript of
`pb_hooks/` into JavaScript in `dist/` with `tsc`, keeping the folders, and serves it with
`--hooksDir dist/pb_hooks` ([A PocketBase backend](../../pocketbase.md), step 7).

- **Entries are the direct files of the hooks folder.** PocketBase reads the folder with `os.ReadDir`, which does not
  descend into subfolders, and keeps the files whose name matches `^.*(\.pb\.js|\.pb\.ts)$`.
  [jsvm.go, lines 78-83, 140-142, 258-262 and 552-590](https://github.com/pocketbase/pocketbase/blob/v0.40.5/plugins/jsvm/jsvm.go#L552-L590)
  · copy: [pocketbase-jsvm-go.txt](sources/pocketbase-jsvm-go.txt)
- **Entries load in file-name order.** "The *.pb.js files are loaded per their filename sort order."
  [JS overview](https://pocketbase.io/docs/js-overview/) · copy: [pocketbase-js-overview.txt](sources/pocketbase-js-overview.txt)
- **A handler cannot see the file it is written in.** "Each handler function (hook, route, middleware, etc.) is
  serialized and executed in its own isolated context". The docs' answer is to move shared code into a local module
  and `require` it inside the handler. The harness's `pb-require-scope` rule enforces this.
  [JS overview, "Handlers scope"](https://pocketbase.io/docs/js-overview/)
- **A relative path in an entry starts at the working directory.** PocketBase runs every entry as a script named
  `<working directory>/pb.js`, so the docs say: "Relative file paths are relative to the current working directory
  (CWD) and not to the pb_hooks". The global `__hooks` holds the absolute path of the hooks folder, and the docs'
  example requires through it: ``require(`${__hooks}/utils.js`)``.
  [jsvm.go, lines 40-58 and 363](https://github.com/pocketbase/pocketbase/blob/v0.40.5/plugins/jsvm/jsvm.go#L40-L58)
  · [JS overview, "Relative paths"](https://pocketbase.io/docs/js-overview/)
- **A relative path in a required file starts at that file's folder.** goja_nodejs, the `require` PocketBase uses,
  compiles each required file under its own path. It resolves a relative name from the folder of the file that
  calls `require`, as Node does.
  [resolve.go, lines 24-35 and 196-203](https://github.com/dop251/goja_nodejs/blob/1f56ff5bcf14/require/resolve.go#L196-L203)
  · [module.go, lines 181-199](https://github.com/dop251/goja_nodejs/blob/1f56ff5bcf14/require/module.go#L181-L199)
  · copy: [goja-nodejs-require-go.txt](sources/goja-nodejs-require-go.txt)
- **Only CommonJS loads.** A bare package name is looked up in the working directory, any `node_modules` and any
  parent `node_modules`. [JS overview, "Loading modules"](https://pocketbase.io/docs/js-overview/)
- **Migrations are the direct files of their folder.** The migrations folder is read the same way, with the pattern
  `^.*(\.js|\.ts)$`, so `pb_migrations/` stays flat.
  [jsvm.go, lines 144-146 and 184-189](https://github.com/pocketbase/pocketbase/blob/v0.40.5/plugins/jsvm/jsvm.go#L184-L189)
- **A change in a subfolder restarts the server too.** The watcher adds every subfolder of the hooks folder except
  hidden ones and `node_modules`. It works on UNIX only.
  [jsvm.go, lines 462-484](https://github.com/pocketbase/pocketbase/blob/v0.40.5/plugins/jsvm/jsvm.go#L462-L484)

The run tested the layout below with the real binary. The script is
[pocketbase-run.sh.txt](sources/pocketbase-run.sh.txt) and its output is
[pocketbase-run-output.txt](sources/pocketbase-run-output.txt). The entry `pb_hooks/notes.pb.ts` required
`modules/notes/index.js` through `__hooks`. That file re-exported `handlers.js`, which required `domain/title.js`,
`../../lib/stamp.js` and `../../../shared/limits.js` by relative paths. The route answered
`{"message":"[lib] Note for acme","limit":42}`. A second entry placed at `pb_hooks/modules/notes/nested.pb.ts` was
built but not loaded: its route answered 404.

Conclusion: PocketBase fixes two things. The entries stay directly in `pb_hooks/`, and the migrations stay directly
in `pb_migrations/`. Every other file is reached by `require` at any depth, so modules can sit anywhere under
`pb_hooks/`. A `.pb.ts` file inside a module folder would never load. Today's `AREA_ADVICE` already denies it there.

### The layout it gets

```text
pocketbase/
  pb_hooks/
    <name>.pb.ts          the entries PocketBase loads, and nothing else at this level; each registers routes and
                          event hooks, and each handler requires one module's index.js through __hooks
    modules/<module>/
      index.ts            the public entry an entry requires
      handlers.ts         the functions an entry's handlers call with the event
      types.ts, schemas.ts
      domain/             pure .ts: no PocketBase global and no require; a test beside each file; one optional area subfolder
      data/               I/O: $app records, $http, $os, files, mail; one optional area subfolder
    lib/                  helpers every module uses; one optional area subfolder
  pb_migrations/<digits>_<name>.ts   flat; PocketBase reads only this folder's own files, in file-name order
  shared/<name>.ts        pure values and types the hooks and the app both read; flat
  types/                  the vendored pocketbase-<version>.d.ts and your own declarations; flat
  tests/<suite>/<name>.test.ts   tests against a running PocketBase
```

There is no `app/`. In Electron and in client-server, `app/` is the one place that registers each module's handlers.
Here PocketBase fixes that place: registration happens only in the entry files at the top of the hooks folder. A
handler's body also cannot reach code outside itself, so the registration cannot move into a module. An entry then
reads like this:

```ts
routerAdd("POST", "/api/sessions/end", (event) => {
  const sessions = require<typeof import("./modules/sessions/index.js")>(`${__hooks}/modules/sessions/index.js`);
  sessions.endSession(event);
});
```

The module file is named `handlers.ts`, as in Electron's main process and the client-server service. It covers routes
(`routerAdd`) and event hooks (`onRecord...`) alike, so `routes.ts` from `node-service` would name only half of it.
`shared/`, `types/`, `pb_migrations/` and `tests/` do not change. Task 29 decides whether `shared/` gets an area level.

### What moves

In a project:

- Each `pb_hooks/<area>/<name>.ts` moves into `pb_hooks/modules/<area>/`. The functions an entry calls go to
  `handlers.ts` and are exported by name from `index.ts`. A pure rule goes to `domain/` with its test. Code that calls
  `$app`, `$http`, `$os`, files or mail goes to `data/`.
- In each entry, `` `${__hooks}/<area>/<name>.js` `` becomes `` `${__hooks}/modules/<area>/index.js` ``, and the
  `import("...")` type changes with it.
- An area that several areas use, which today's `folderGuidance` suggests as `pb_hooks/lookups/`, goes to
  `pb_hooks/lib/` when it is a helper, or becomes a module when it is a feature.

In the harness:

- `shapes/pocketbase/pocketbase.ts`: `checkHooks`, the advice texts, `folderGuidance` and `POCKETBASE_PROBES`, which
  loses `pb_hooks/{name}/{name}.ts`.
- `guides/pocketbase.md` and `docs/pocketbase.md`, whose step 6 writes `pb_hooks/greetings/greeting.ts`.
- The fixture in `testing/pocketbase/pocketbase-repo.ts`, whose `pb_hooks/sessions/end-session.ts` becomes
  `pb_hooks/modules/sessions/handlers.ts` with an `index.ts`.
- These tests name area paths: `shapes/pocketbase/pocketbase.test.ts`, `source-rules.test.ts`, `boundary.test.ts`,
  `testing/pocketbase-lint.test.ts`, `testing/pocketbase/pocketbase-acceptance.test.ts` and
  `core/gates/done-gate-tools.test.ts`.

### Open questions

1. **Which tool checks the three module boundaries.** These are `module-public-api`, `lib-not-modules` and
   `domain-pure` from Tasks 18 and 26. The plan puts them in each shape's dependency-cruiser preset. A PocketBase
   folder runs no dependency-cruiser, knip skips it, and in the documented setup it has no `package.json` of its own. The shape's own source
   rules already read every relative import, `require` and `import("...")` type in the folder with the TypeScript
   compiler (`pb-boundary` in `shapes/pocketbase/boundary.ts`). An entry's `require` path is a template string,
   `` `${__hooks}/...` ``, whose folder is known only at run time, so a tool that resolves specifiers to files cannot follow it. Its `import("./modules/<module>/index.js")` type
   argument names the same path as plain text.
   Recommendation: check the three rules as source rules beside `pb-boundary`, under the same rule ids as the other
   shapes. A new tool run would also need an install step. Cost if wrong: the three rules have a second
   implementation, which has to change whenever the dependency-cruiser rules change.
2. **A test beside each `domain/` file.** Every other shape asks for `<name>.test.ts` beside a domain rule
   (`domain-test`). This shape has only tests against a running PocketBase today, and its tests run only through a
   `test` script the workspace names. Recommendation: ask for the test, as everywhere else. The folder's
   `tsconfig.json` then leaves `**/*.test.ts` out of the build. A pure rule runs under Vitest without PocketBase.
   Cost if wrong: a workspace without a test script gets tests that the gate never runs.
3. **`pb_hooks/modules/<module>/` or `pb_hooks/<module>/`.** The top of `pb_hooks/` holds only entries, so a module
   folder directly there would also be clear. Recommendation: `modules/`, as in every other shape. Without it, `lib/`
   beside the modules would read as a module named `lib`, and `lib` is a denied area name. Cost: every entry's
   `require` path is one folder longer.

## Package

### What the tool decides

- **`exports` decides what other workspaces may import.** When `package.json` has `exports`, "all subpaths of the
  package are encapsulated and no longer available to importers". Node's `exports` field offers "preventing any other
  entry points besides those defined in `exports`".
  [Node.js 24, Packages](https://nodejs.org/docs/latest-v24.x/api/packages.html#main-entry-point-export)
  · copy: [node-packages-exports.txt](sources/node-packages-exports.txt)
- A harness package exports `"."` as `src/index.ts` and `"./server"` as `src/server.ts`. Knip takes the files that
  `exports` names as entries ([Shared packages](../../packages.md)).

Today `PACKAGE_LAYOUT` in `shapes/package.ts` is a `ModuleLayout` passed to `checkModuleFiles`, the same function
that checks a module of an app. A package's `src/` is the inside of one module: `index.ts`, `server.ts`, `schemas.ts`
and `types.ts`, then `components/`, `server/` and `domain/`, plus a flat `hooks/` and `lib/`. The package's
dependency-cruiser preset already holds the module rules: `server-public-api`, `index-client-safe` and a pure
`domain/`. The docs promise that moving `apps/<app>/src/modules/<m>/` to `packages/<m>/src/` is a folder move. A full
folder is told to split a second package, as a full module is told to split a new module.

Conclusion: a package already groups one feature behind a public entry. Node enforces that entry through `exports`,
and the harness enforces it through its preset.

### The two layouts

A, recommended: the package is the module, as today.

```text
packages/<module>/
  package.json          exports "." -> src/index.ts and "./server" -> src/server.ts
  src/                  one module's folder
    index.ts            client-safe public entry, named exports only
    server.ts           server-only public entry
    schemas.ts, types.ts
    components/, server/, domain/   one optional area subfolder each
    hooks/, lib/        flat
```

B: modules inside a package.

```text
packages/<name>/
  package.json          exports "." -> src/index.ts and "./server" -> src/server.ts
  src/
    index.ts            the package's client-safe entry: re-exports each module's index.ts, by name
    server.ts           the package's server-only entry: re-exports each module's server.ts, by name
    modules/<module>/
      index.ts, server.ts, schemas.ts, types.ts
      components/, server/, domain/   one optional area subfolder each
      hooks/            flat
    lib/                helpers every module uses; flat
```

### What moves

- Under A: nothing. Task 28 adds one paragraph to `docs/packages.md` that says why a package has no `modules/`, as
  `docs/makerkit.md` gets one for the Makerkit shapes.
- Under B: each file in `src/components/`, `src/server/`, `src/domain/` and `src/hooks/` moves to
  `src/modules/<module>/`. `src/index.ts` and `src/server.ts` become lists of re-exports. Moving an app's module to a
  package is no longer a folder move, since it lands in `packages/<p>/src/modules/<m>/`. create-turbo's `packages/ui`,
  which the docs move to `src/components/`, would move to `src/modules/<module>/components/` instead. In the harness:
  `checkPath`, `PACKAGE_PROBES`, the advice texts, `folderGuidance`, the package preset, the guide,
  `docs/packages.md` and the package fixtures in `testing/` (`turbo-repo.ts`, `turbo-adopted.ts`,
  `package-analysis.test.ts`).

### Open question

1. **A or B.** Recommendation: A. The user's rule asks for feature code grouped in a module with a public entry, and
   a package already is one, checked by the same function. B puts a second public entry under the package's own,
   which only the harness enforces, since `exports` still names the two top files. It adds a layer of re-exports and
   breaks the documented folder move. When a package holds several features, the answer is the same as for a module
   that grows: split it, here into a second package. Cost if wrong: a package with several features keeps their
   files side by side in `components/` and `domain/` until someone splits it. The `folder-size` finding already says
   to split a second package.

## Not checked

- Layout B was not run. The PocketBase run used minimal hand-written declarations in place of the vendored
  `pb_data/types.d.ts`, ran on macOS arm64 only, and had no test file beside a `domain/` file.
- The run did not go through the harness: no hook, audit or gate judged the module layout, since the shape still
  denies it.

## The user's answer

The user answered on 11 December 2026:

- **PocketBase layout:** accepted with `modules/`: modules in `pb_hooks/modules/<module>/`, entries flat at the top
  of `pb_hooks/`, helpers in `pb_hooks/lib/`.
- **PocketBase boundaries:** checked as source rules beside `pb-boundary`, with the other shapes' rule ids.
- **PocketBase domain tests:** a `<name>.test.ts` beside each `domain/` file, as everywhere else.
- **Package:** layout A, the package is the module, with one change: "paket je modul, dozvoli subfoldere" (the
  package is the module; allow subfolders). Read as: every folder of a package's `src/` takes one optional area
  subfolder, `hooks/` and `lib/` included, which today are flat.
