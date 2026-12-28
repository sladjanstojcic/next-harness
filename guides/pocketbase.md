## Architecture and why

The server side of a PocketBase backend in TypeScript; the project's own build emits the JavaScript PocketBase loads.
Its folders are fixed so the VM finds every entry and migrations run in order. Denials end with "(PocketBase layout)".

```text
pb_hooks/
  <name>.pb.ts          entry files PocketBase loads; flat, kebab-case
  modules/<module>/
    index.ts, handlers.ts, types.ts, schemas.ts   a feature; an entry requires it only through index.ts
    domain/, data/      pure rules with a test beside each, and I/O; one area subfolder each
  lib/                  helpers every module uses; one area subfolder
pb_migrations/<digits>_<name>.ts   flat, since PocketBase reads only this folder; they run in file-name order
shared/<name>.ts        pure values and types the hooks and the app both read; one optional area subfolder
types/                  the vendored pocketbase-<version>.d.ts at its top; one optional area subfolder
tests/<suite>/<name>.test.ts   tests against a running PocketBase
```

- An entry has no top-level `import` or `export`: PocketBase runs it as a script. Types come from `import("...")`.
- In an entry, call `require` inside a handler, typed as `require<typeof import("./modules/<module>/index.js")>(...)`:
  no cast; declare it in `types/require.d.ts`. `lib/` requires no module; `domain/` has no `require`, global or `data/`.
- `shared/` imports only relative files: no package, Node built-in, `require` or PocketBase global; the VM and the app load it.
- A migration the branch's upstream or the remote default branch held when the prompt arrived is applied: no edit,
  delete or move, by tool or shell. Without a remote, every migration in the tree when the prompt arrived is applied.
- `pocketbase migrate down` and `migrate history-sync` are denied: rewriting the migration history is the user's step.
- `types/pocketbase*.d.ts` is vendored: no direct edits, no size limits. `pb_migrations/` has no folder-size limit.
- Type check and lint use the folder's `tsconfig.json`; `tsconfig.build.json` leaves `**/*.test.ts` out of the build.
  The test step runs only a workspace `test` script. Without it, Stryker mutates the `domain/` files changed since the
  merge base with the remote default branch: no merge base skips, no Stryker fails. Lint-disable and `@ts-` are reported.
- The typed lint rules report a call on `any`, so a PocketBase type widened to `any` (an `Omit` over `core.App`, whose
  index signature is `any`) is reported at every call: extend the type with `&` instead.

## Where code goes

- Need a route or an event hook → add an entry `pb_hooks/<name>.pb.ts` requiring `modules/<module>/index.js`.
- Need a schema change → add a new migration in `pb_migrations/`; never change an applied one.
- Need a value the app reads too → put it in `shared/<name>.ts`.
- Need a declaration → put it in `types/<name>.d.ts`; the vendored file is a copy of PocketBase's `pb_data/types.d.ts`.
- Need a test → put it in `tests/<suite>/<name>.test.ts`.
- Need to log → use $app.logger(); console is denied by lint.
