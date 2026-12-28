---
title: Postgres with Drizzle
nav_order: 8
parent: Adopt it
---

# Postgres with Drizzle

A Next.js app, a Node service or a shared package can reach Postgres through
[Drizzle](https://orm.drizzle.team). The schema and the client are TypeScript in the app's own backend
folder. The migrations `drizzle-kit generate` writes sit in a folder of their own, and that folder gets
the `drizzle` shape: a fixed layout, a lock on applied migrations and a guard on `drizzle-kit push`.

A Vite single-page app has no place for it: it runs in the browser, which cannot open a Postgres
connection and must not hold its password. Its Drizzle code belongs in a service beside it.

## The layout

```text
src/backend/schema.ts   the tables, in a next-modules app or a node-service
src/backend/db.ts       the client, with the URL from src/shared/lib/env.ts
drizzle.config.ts       at the top of the app or package, beside package.json
drizzle/                the drizzle workspace
  <digits>_<name>.sql   one migration each, flat
  meta/_journal.json    drizzle-kit's list of its migrations
  meta/<digits>_snapshot.json   the schema after each migration
```

In a package the schema and the client go in `src/server/` instead, and the package takes the URL as
an argument from the app, since a package reads no `process.env`.

The workspace is declared beside the one around it. For a Next.js app at the root:

```ts
export default defineHarness({
  workspaces: [
    { path: ".", shape: "next-modules", tools: "eslint-prettier", next: true },
    { path: "drizzle", shape: "drizzle" },
  ],
});
```

In a pnpm monorepo each app or package with its own schema gets its own folder:

```ts
export default defineHarness({
  workspaces: [
    { path: "apps/api", shape: "node-service" },
    { path: "apps/api/drizzle", shape: "drizzle" },
    { path: "packages/catalog", shape: "package" },
    { path: "packages/catalog/drizzle", shape: "drizzle" },
  ],
  root: { entries: ["apps", "packages"] },
});
```

Give each schema its own database, or set `migrations.table` in each config: drizzle-kit keeps its
record of applied migrations in one table per database.

## Add it, step by step

Run on 2026-12-21 with Node 24, pnpm 12.4.2, Postgres 16, drizzle-orm 0.45.4 and drizzle-kit 0.31.11,
on two projects that already had the harness: this template as a Next.js app, and a pnpm monorepo with
a Hono service in `apps/api` and a package in `packages/catalog` that the service imports. Both reached
a passing check, except one test of the template's own that expects its starter `env.ts`
unchanged.

1. Add the packages in the app or package:

   ```sh
   pnpm add drizzle-orm@0.45.4 postgres@4.2.0
   pnpm add -D drizzle-kit@0.31.11
   ```

   pnpm 12 stops at esbuild's build script, which drizzle-kit brings and does not need: add
   `esbuild: false` under `allowBuilds` in `pnpm-workspace.yaml` and run the second line again.

2. Write the schema and the client in `src/backend/`, or in a package's `src/server/`. In a package
   each of those files imports `server-only`, as the audit asks.
3. Add `DATABASE_URL` to the Zod schema in `src/shared/lib/env.ts` and to `.env.example` at the
   repository root. The gate passes a test only the names that file declares.
4. Write `drizzle.config.ts` at the top of the app or package, with `schema` naming the schema file
   and `out: "./drizzle"`.
5. Add the `drizzle` workspace to `harness.config.ts`, as above.
6. Run `node tooling/harness/cli.ts init`, which adds the Drizzle guide to AGENTS.md. Among its lines:

   ```text
   updated AGENTS.md: harness rules replaced, your text kept
   ```

7. Create and apply the first migration:

   ```sh
   pnpm exec drizzle-kit generate --name create_notes
   pnpm exec drizzle-kit migrate
   ```

   In a package, put `NODE_OPTIONS=--conditions=react-server` before each command: the schema imports
   `server-only`, which throws without that condition.

8. Commit, then run `node tooling/harness/cli.ts check ci` with `DATABASE_URL` set in the shell.

A service or package whose `tsconfig.json` lacks `"skipLibCheck": true` fails `tsc` inside
drizzle-orm's own type declarations. The template's tsconfig sets it.

## What is guarded

A migration the branch's upstream or the remote default branch held when the prompt arrived is
applied: no edit, delete or move, by tool or by shell. Without a remote, every migration in the tree
when the prompt arrived counts as applied. An edit of one was denied in the run with:

```text
apps/api/drizzle/0000_create_notes.sql is in HEAD and may be applied; restore it with git checkout and add a new migration with drizzle-kit generate instead of editing it.
```

`meta/` stays editable, since every `drizzle-kit generate` rewrites `_journal.json`. The format check
of the app or package around the folder skips those JSON files, which drizzle-kit writes in its own
style.

`drizzle-kit push`, and a package runner starting a `db:push` script, are denied in every project:

```text
drizzle-kit push changes the database without a migration; create one with drizzle-kit generate and leave applying it to the user. drizzle-kit push --explain only prints the SQL.
```

Any other name in the folder, such as `drizzle/seed.sql`, is denied with the layout advice; only
`README.md` and `.gitkeep` pass beside drizzle-kit's own files. Seed data goes in a migration of its own, from `drizzle-kit generate --custom`.

## Limits

- `drizzle-kit migrate` passes wherever its config points: the harness cannot tell a local database
  from a deployed one.
- The folder layout of Drizzle 1.0, one folder per migration, is not supported yet. Drizzle 1.0 was a
  release candidate when this page was written.
- Migrations without a prefix (`migrations.prefix: "none"`) do not fit the layout.
- `.env.example` in a workspace folder is not read by the gate; declare the names at the root.
