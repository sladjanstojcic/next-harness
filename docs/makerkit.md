---
title: A Makerkit project
nav_order: 6
parent: Adopt it
---

# A Makerkit project

This page describes the configuration and what an agent meets. A numbered walkthrough, run from a
fresh kit clone like the ones for the other project kinds, is not written yet and will follow.

The kit's code stays the kit's. A file, `tooling/harness-upstream.json`, lists the kit's files. Every file
that is not on it is yours and gets the harness rules, so a new feature package or route is judged without
being named anywhere. The kit's `.oxlintrc.json`, `turbo.json` and other files are not edited by init, and
your kit updates merge as before.

The Makerkit shapes have no `modules/`, though every other app shape groups feature code in modules
with a public entry. Makerkit has its own way of organizing an app and a feature package: a feature
lives in its own package under `packages/features/`, whose `exports` are its public entry. A layout
that fought the kit's would make each kit update harder to merge, so the harness keeps the kit's.

```ts
import { defineHarness } from "./tooling/harness/config.ts";

export default defineHarness({
  workspaces: [
    { path: "apps/web", shape: "makerkit-app", next: true },
    { path: "packages/features/*", shape: "makerkit-feature" },
    { path: "apps/web/supabase", shape: "supabase" },
    { path: "apps/e2e", shape: "e2e" },
  ],
  upstream: "tooling/harness-upstream.json",
  legacy: "tooling/harness-legacy.json",
  env: "local",
  locked: [".oxlintrc.json", ".oxfmtrc.jsonc", "turbo.json", "tooling/typescript/base.json", "apps/web/next.config.mjs"],
});
```

- `upstream` names the list of kit files. Write it with
  `node tooling/harness/cli.ts upstream sync <git ref>`, where the ref is the kit's own branch, such as
  `upstream/main`, or the kit commit you last merged. It lists the tracked files that also exist in that
  ref. Run it again after each kit update, so the kit's new files join the list. The list is locked; an agent cannot add its own files.
- Without a ref the command lists every tracked file, and only while no list exists. Use that for a fresh
  kit clone that holds no code of yours yet.
- `owned` is optional here. A prefix in it claims a kit path you have taken over, so the rules apply there.
  Without an `upstream` list, `owned` works the old way: only the listed prefixes are yours.
- `legacy` is for a project that already holds your own code with findings; see [the legacy list](monorepo.md#the-legacy-list).
- `apps/e2e` stays on the oxlint and oxfmt the kit brings: an e2e workspace without `tools` uses oxc when
  another workspace does, and init writes no ESLint or Prettier config there. The kit's own oxlint and oxfmt
  read the whole folder, kit files included; the harness's own oxlint rules read only your files.
- Init writes no tool config in a workspace on oxlint and oxfmt, but it asks each one that has Vitest for the
  packages the gate's `stryker` and `branch-coverage` steps run, such as "Install the tools the CI gate's
  mutation and coverage steps run (init does not install): (cd packages/features/journal && pnpm add -D
  @stryker-mutator/core@10.1.1 @stryker-mutator/vitest-runner@10.1.1 @vitest/coverage-v8@5.0.3)".
  `@vitest/coverage-v8` takes the workspace's own Vitest version. `apps/web` has no domain files, so it is
  asked only for that one. Until they are installed, those steps fail once a change gives them a file to judge.
- `env: "local"` denies only `.env*.local`. The kit commits `.env`, `.env.development` and
  `.env.production`, and they stay writable.
- `locked` adds the kit's own configs to the lock, so an agent cannot loosen the kit's lint either.

Every project changes some kit files, such as translations, branding and content. The rest is the
kit's code, and each change there makes the next kit update harder to merge. The `kit` setting, beside
`upstream`, leaves those changes to the owner:

```ts
  kit: {
    free: ["apps/web/i18n/messages/**", "apps/web/public/**", "apps/web/config/**", "!apps/web/config/auth.config.ts", "**/*.md"],
    changes: "docs/development/kit-changes.md",
    ref: "upstream/main",
  },
```

- `free` lists the kit paths an agent changes without asking. `**` crosses folders, `*` stays in one, and
  every other character is literal, so `apps/web/app/[locale]/(marketing)/**` matches as written. A glob
  that starts with `!` takes a path back out. Every other kit file is the kit's code.
- An Edit, Write or NotebookEdit of the kit's code waits for the owner. Claude Code shows its permission
  prompt with the reason, even in bypass permissions mode (seen in Claude Code 2.1.352): "This changes the
  kit's code: apps/web/config/auth.config.ts. It is outside `kit.free` in harness.config.ts, so the owner
  approves each change. After it, record the change in docs/development/kit-changes.md." Codex cannot ask
  yet, so there the change is denied with that reason, and the agent asks the owner.
- A shell command that changes the kit's code is blocked with `kit-change`, so the change goes through
  the prompt. A file put back at the kit's version, a merge or checkout of commits that already existed,
  and the `pnpm-lock.yaml` an install rewrites pass.
- `changes` names a Markdown register: a table with one row per changed file of kit code, the path in
  backticks in the first cell. The Done gate compares the working tree with the merge base of HEAD and
  `ref`. It fails with `kit-changes` when a changed file has no row, when a row names a file back at the
  kit's version, when the register file is missing, and when `ref` is missing from the clone. It checks the
  whole register in every turn that changed a file.
  CI does not run it, because a CI checkout has no kit remote.
- `kit` needs `upstream`. Without `kit`, kit files change as before.

The commands are the same as for [a monorepo](monorepo.md), plus the list: subtree add, config, init, install, init
again, `upstream sync`, then `legacy init` when the config names a legacy list. On a real
Makerkit app the list held 1454 kit files of 1691 tracked, the 62 files outside it and outside the
harness were the project's own, and the full gate took 9 seconds. Tracked folders of your own at the
repository root, such as a notes folder, need a line in `root.entries`.

What an agent meets in a Makerkit project:

- **In your paths:** the Makerkit layout (`_components/`, `_lib/server/`, `server/actions/`, `schema/`),
  size limits, no inline disables, package boundaries, and the harness's oxlint rules on top of the kit's.
- **In kit files:** no harness rule. An edit is allowed; a new file in a kit folder is yours and is judged.
  The kit's files do not count towards that folder's size limit. The kit's own type check, lint and tests still
  block when the changed file fails them. In a workspace on ESLint and Prettier, such as `apps/e2e` with
  `tools: "eslint-prettier"`, neither tool reads the kit's files; run init after each `upstream sync` to refresh the
  folder's `.prettierignore`.
- **In `apps/e2e`:** the kit's own Playwright tests are on the upstream list and are left alone. Your
  tests go in a suite folder, such as `apps/e2e/tests/access-api/`, with at most two levels of area
  folders inside it, kebab-case names and the usual size limits. Add an `apps/e2e/tsconfig.json` that
  includes your suite, since the kit ships none and the type check needs one; if it extends
  `@kit/tsconfig/base.json`, add `@kit/tsconfig` to the folder's `devDependencies`. Spec and setup
  files may use non-null assertions, as other test files do; their helpers may not. Without this workspace
  entry a new file in `apps/e2e` is refused as `unknown-root`; do not move tests to `tooling/` to get
  around that.
- **In `supabase/`:** a migration that is already on the remote branch cannot be edited, deleted or moved.
  A new migration is allowed. `supabase db push`, `supabase link` and the `supabase:deploy` script are
  denied; applying a schema to a linked project is your step.

The kit's `pnpm format:fix` and `manypkg fix` leave `tooling/harness/` alone: init lists it in
`.prettierignore` and `.eslintignore`, and the harness's `package.json` declares no peers.
