---
title: PocketBase rules
nav_order: 7
parent: Adopt it
---

# PocketBase rules

A `pocketbase` folder, set up as in [A PocketBase backend](pocketbase.md), is held to the rules below:
three for what PocketBase requires of an entry file, four for the boundaries of its modules, one for
`shared/` (`pb-shared-pure`), one for imports in and out of the folder (`pb-boundary`), a test beside
each `domain/` file, a lock on applied migrations and two denied commands.

## The three entry rules

PocketBase runs an entry as a script, and each handler in its own VM. The compiler accepts the
mistakes below; PocketBase does not. A top-level `export` in an entry is `pb-entry-module`:

```text
pocketbase/pb_hooks/greetings.pb.ts:1 pb-entry-module — PocketBase loads an entry as a script, not a module: move this into pb_hooks/modules/<module>/ and require its index.js inside the handler; take types through import("...") expressions or ambient declarations in types/ (PocketBase layout).
```

Built and served anyway, PocketBase does not start:
`failed to execute greetings.pb.js: - ReferenceError: exports is not defined`.

A `require` at the top of an entry is `pb-require-scope`:

```text
pocketbase/pb_hooks/greetings.pb.ts:1 pb-require-scope — Call require() inside the handler: PocketBase runs each handler in its own VM, where a value from the file's top level does not exist (PocketBase layout).
```

Built and served anyway, the server starts, and the route answers 400 with
`ReferenceError: greeting is not defined` in the log.

PocketBase resolves a relative `require` in an entry from the folder it was started in, not from
the entry, so the type and the file loaded can differ. A relative `require` in an entry is
`pb-require-path`:

```text
pocketbase/pb_hooks/greetings.pb.ts:2 pb-require-path — Require from an entry through the hooks folder, as in `${__hooks}/modules/<module>/index.js`: PocketBase resolves a relative path from the folder it was started in, not from the entry (PocketBase layout).
```

## The module boundaries

Three of the four rules have the ids the other shapes give them. The test rule is `pb-not-to-test`,
so that the legacy list treats it as a harness rule, apart from dependency-cruiser's `not-to-test`.
The audit checks them in the folder's own source, since the folder runs no dependency-cruiser. They read every import, every `import("...")`
type and every `require` whose path starts with `${__hooks}`, the form an entry uses. Inside a module,
a relative path is read from the file's own folder.

- `module-public-api`: code anywhere in the folder outside a module, `shared/` and `tests/` included,
  reaches it only through its `index.ts`, or the `index.js` it builds to. A fixture,
  `<name>.fixture.ts`, is the one other file a test may reach. Outside `pb_hooks/`, the message
  points to a type-only import from the index, or to `shared/<name>.ts` for a value the app needs too.
- `pb-not-to-test`: only test code, a test, a fixture or a file in `tests/`, loads a test, a
  fixture or a file in `tests/`. The message sends the value where the caller may load it: a module
  file to the module's `domain/` or `data/`, an entry or a `pb_hooks/lib/` file to `pb_hooks/lib/`,
  and any other file to `shared/`.
- `lib-not-modules`: `pb_hooks/lib/` requires no module.
- `domain-pure`: a `domain/` file has no `require`, no PocketBase global, no hook function such as
  `routerAdd`, `cronAdd` or `onRecordCreate`, no other value the PocketBase 0.40.5 declarations give
  a script, such as `sleep` or `MailerMessage`, and no import from a module's `data/`. A global named
  only in a type, as in `typeof $app`, is allowed; the base a class extends runs, so it is judged. A test or a fixture beside it is not judged.

An entry that requires a module's `handlers.js`:

```text
pocketbase/pb_hooks/greetings.pb.ts:2 module-public-api — Require a module through its index.js, as in `${__hooks}/modules/<module>/index.js`; keep a module's other files to the module itself (PocketBase layout).
```

A `domain/` file without `<name>.test.ts` beside it is `domain-test`. The tests are pure and run under
Vitest without PocketBase, and the folder's `tsconfig.build.json` leaves them out of the build. A type
test, `<name>.test-d.ts`, is denied, since that build would ship it. The gates run the tests in two
steps. The test step runs only the workspace's `test` script, and is skipped without one. The mutation
step runs only without one: with Stryker installed and a merge base with the remote default branch,
Stryker mutates the `domain/` files the branch changed and runs their tests. Without Stryker the step
fails as `stryker-failed` once a `domain/` file changed, and init does not list its packages for this folder.

## The lock, denied commands and tests

- A migration the branch's upstream or the remote default branch held when the prompt arrived is
  applied: it cannot be edited, deleted or moved, by tool or by shell, and its format and lint findings
  never block. Add a new one instead. The rules are those of [the Supabase lock](configuration.md#shapes-without-a-page-of-their-own).
- Rewriting the migration history is your step: `pocketbase migrate down` and
  `pocketbase migrate history-sync` are denied in every project. `migrate up`, `migrate create`,
  `migrate collections`, `serve` and `superuser` stay allowed.
- Tests against a running PocketBase go in `tests/<suite>/<name>.test.ts`. They run in the gates only
  when the workspace entry names a package script, such as `test: "test:pocketbase"`; without it the
  step is skipped. The test step has a twenty-minute limit.

## Moving an older project

Before modules, the code an entry required sat in `pb_hooks/<area>/`. Each path there is now denied
with the module it becomes:

```text
pb_hooks/sessions/ is gone: a feature's code belongs in pb_hooks/modules/sessions/ (handlers.ts, domain/, data/, exposed through index.ts), and a helper every module uses in pb_hooks/lib/ (PocketBase layout).
```

Move each area with `git mv`, which the hooks allow, then sort its files:

| Before                                                                                       | After                                                                                |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `pb_hooks/<area>/<name>.ts`, the functions an entry calls                                    | `pb_hooks/modules/<area>/handlers.ts`, exported by name from `index.ts`              |
| a pure rule in `pb_hooks/<area>/`                                                            | `pb_hooks/modules/<area>/domain/<name>.ts`, with `<name>.test.ts` beside it          |
| code that calls `$app`, `$http`, `$os`, files or mail                                        | `pb_hooks/modules/<area>/data/<name>.ts`                                             |
| an area several areas use, such as `pb_hooks/lookups/`                                       | `pb_hooks/lib/lookups/` for a helper, or a module of its own for a feature           |
| `` `${__hooks}/<area>/<name>.js` `` in an entry, and its `import("./<area>/<name>.js")` type | `` `${__hooks}/modules/<area>/index.js` `` and `import("./modules/<area>/index.js")` |

Add `tsconfig.build.json` as in [step 4](pocketbase.md#4-give-the-folder-its-tsconfigjson-and-gitignore),
so the build leaves the new tests out, and build with `tsc -p tsconfig.build.json`.
