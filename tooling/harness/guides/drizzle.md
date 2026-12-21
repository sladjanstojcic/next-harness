## Architecture and why

The migrations folder `drizzle-kit generate` writes, beside an app or package that holds the schema and the client. Its
layout is the one drizzle-kit 0.x writes, so every change to the database is a reviewed SQL file. Denials end with
"(Drizzle layout)".

```text
<digits>_<name>.sql     one migration each, flat; an index, timestamp or unix prefix
meta/_journal.json      the list drizzle-kit keeps of its migrations
meta/<digits>_snapshot.json   the schema after each migration
README.md
```

- The schema and the client live in the app's `src/backend/`, or in a package's `src/server/`; `drizzle.config.ts`
  sits at the top of that app or package, or at the repository root, with `out` naming this folder.
- In a package the schema imports `server-only`, as every `src/server/` file does, so run drizzle-kit there with
  `NODE_OPTIONS=--conditions=react-server`.
- The format check of the app or package around this folder skips `meta/`, which drizzle-kit writes in its own style.
- A migration the branch's upstream or the remote default branch held when the prompt arrived is applied: no edit,
  delete or move, by tool or shell. Without a remote, every migration in the tree when the prompt arrived is applied.
  `meta/` stays editable, since every `drizzle-kit generate` rewrites `_journal.json`.
- `drizzle-kit push` is denied, and so is a package runner starting a `db:push` script: it changes the database
  without a migration. `drizzle-kit push --explain` only prints the SQL and passes.
- `drizzle-kit migrate` passes: the harness cannot tell a local database from a deployed one. Apply migrations to a
  shared or deployed database only when the user asks.
- The folder has no folder-size limit.

## Where code goes

- Need a schema change → change the schema in TypeScript, then run `drizzle-kit generate --name <name>`; never change
  an applied migration.
- Need SQL drizzle-kit cannot write, such as seed data or a grant → run `drizzle-kit generate --custom --name <name>` and
  write the SQL into the empty migration it creates.
- Need the local database up to date → run `drizzle-kit migrate` against it.
