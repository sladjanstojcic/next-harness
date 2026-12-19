## Checks and the lock

The rules above are enforced; a denial or a finding says where the code goes instead.

- Before a write, the hooks deny a path or name the layout does not take, `.env` files other than `.env.example` (with
  `env: "local"` in `harness.config.ts`, only the `.env*.local` files), `pnpm-lock.yaml` (edit `package.json` and run
  `pnpm install`), vendored files, applied migrations and named destructive or deploying shell commands.
- After a write or a shell command, the files it changed are formatted, linted and audited; unused names and file size
  are judged at the end of the turn, when the Done gate runs types, lint, the audit, import rules, unused code,
  duplicates and related tests on what this turn changed. A finding there or in a file importing one blocks.
- Size limits: a file at most 250 lines, comments not counted; split by responsibility, never by deleting comments. A
  route's `page.tsx` at most 60, comments counted; a folder at most 10 source files, tests excluded. Use the `full-folder` skill
  to split by topic, never by count. Outside tests a function takes at most 5 parameters, nests blocks 4 deep, has
  complexity 20 and, in a `.ts` file, 80 lines without blanks and comments. Vendored, generated files are exempt.
- Run the full gate, the one CI and the pre-push hook run, with `node tooling/harness/cli.ts check ci`; a project's own
  `check` script may run something else. `node tooling/harness/cli.ts audit` runs the harness audit alone.
- `vitest run <path>`, through the project's package manager, runs one test file; run it in its workspace's folder.
- Tests sit beside their source as `<name>.test.ts(x)`, a stand-in several share as `<name>.fixture.ts`, under Vitest
  made with `test.extend`; no real clock, randomness or network. In CI, each new export needs a production caller.
- A compile-time type test is `<name>.test-d.ts(x)` beside its source, the one file where `@ts-expect-error` is
  allowed; not with the `oxc` tools, and not in a `pocketbase` or `e2e` folder, whose names deny it.
- On a fresh clone the hooks deny every call until `pnpm install --frozen-lockfile` has run.
- The harness is locked: `tooling/harness/`, the hook settings, `.githooks/`, `.github/`, the tool configs,
  `harness.config.ts`, its legacy list and the paths in its `locked` list.
- Only the user opens the lock: `pnpm harness:unlock`, run in their own terminal. Running it yourself is denied.
- When a rule or a block looks wrong, say so in the handoff with the block's id from
  `node tooling/harness/cli.ts blocks`; do not work around it.

## Repair budget

Each user prompt permits two repair attempts at the Done gate. An identical repeated failure ends repairs at once.
When repairs end, report what still fails. Never hide a failure, weaken a check, add an inline disable or claim that
an unrun check passed.

## What linters cannot see

- Before reporting a change as done, read back the affected value or observe the behavior where the user sees it.
  Compare it with the requested result even when the tool reports success. If they differ, report what you observed
  and keep the task open. If you cannot check the result, say what remains unverified.
- For a business rule, first write examples from the request, boundaries included; never take expected values from the code.
- No comments that narrate code, no speculative options or abstractions, no mock data in production paths.
- Ask before adding a dependency.
- Keep the diff within the requested scope, preserve existing work, and explain limitations in the handoff.

Full rules: <https://sladjanstojcic.github.io/next-harness/>
