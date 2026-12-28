## Architecture and why

A folder of Playwright tests beside the apps: browser tests and tests through the real API. Every test file has one
place, so suites stay findable as they grow. Denials end with "(e2e layout)".

```text
package.json, playwright.config.ts, tsconfig.json, README.md
eslint.config.ts, prettier.config.ts, .prettierignore   this folder's own lint and format configs, on ESLint
tests/
  <name>.spec.ts, <name>.setup.ts, <name>.fixture.ts   the only TypeScript directly in tests/
  <suite>/              one folder per suite (checkout/, access-api/)
    <name>.spec.ts, <name>.po.ts
    <area>/<area>/      at most two levels of area folders
```

- Names are kebab-case, with one optional role before the extension (`account.po.ts`). Data a test reads, such as an
  image to upload, keeps its own extension.
- Folders are named after what they test or hold (`checkout/`, `page-objects/`); `utils`, `helpers` and the like are
  denied.
- `*.spec.ts`, `*.setup.ts` and `*.fixture.ts` files may use non-null assertions and unchecked casts; page objects and
  helpers may not. Lint-disable and `@ts-` comments are reported: fix the code they would silence.
- In a repository on oxc the folder uses its oxlint and oxfmt. Otherwise it runs its own ESLint and Prettier, from
  the preset's `e2e` layout: no React hook rules, and console is denied in every file. Both leave `playwright-report/`, `test-results/` and `blob-report/` alone.
- ESLint and the type check read this folder's own `tsconfig.json`. Its `include` names `tests` and
  `playwright.config.ts`, never `eslint.config.ts` or `prettier.config.ts`, which import the harness.
- The gates run the `test` package script `harness.config.ts` names for this workspace. Without one they run Vitest
  here when it is installed in this folder or one above it, which does not start the Playwright tests.

## Where code goes

- Need a test → put it in `tests/<suite>/<name>.spec.ts`; a suite-wide setup goes in `<name>.setup.ts`.
- Need a page object or helper → put it in the suite folder, or in an area folder inside it, never directly in
  `tests/`.
- Need an accessibility check (contrast, button names, landmarks) → run `AxeBuilder` from `@axe-core/playwright` in
  the spec and expect no violations; do not hand-write the check.
- Need a test of application code → it belongs beside that code as `<name>.test.ts`, not here and not in `tooling/`.
