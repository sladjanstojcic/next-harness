## Architecture and why

The automation of a whole monorepo, such as its root `scripts/`: no workspace's tools reach that folder, so it
runs its own lint, type check and tests. Denials end with "(scripts layout)".

```text
package.json, tsconfig.json, README.md
eslint.config.ts, prettier.config.ts, .prettierignore   this folder's own lint and format configs
vitest.config.ts        optional
<name>.ts               one script; a script in another language keeps its extension (<name>.sh, <name>.sql)
<name>.test.ts          its test, beside it; <name>.fixture.ts is a stand-in several tests share
```

- The folder is flat: a script sits directly in it, named in kebab-case. It takes no subfolder, no JavaScript file
  and no folder-size limit; the file and function limits hold.
- Console output is allowed in every file: printing is what a script does.
- Lint-disable and `@ts-` comments are reported: fix the code they would silence. No folder is exempt from the cast
  rules: narrow the value with a type guard or a parser.
- ESLint and the type check read this folder's own `tsconfig.json`. Its `include` names the scripts, never
  `eslint.config.ts` or `prettier.config.ts`, which import the harness.
- The gates run the `test` package script `harness.config.ts` names for this workspace. Without one they run Vitest
  here when it is installed in this folder or one above it, and skip the tests otherwise.
- The dependency rules, the unused-code check and the duplicate check do not run here.

## Where code goes

- Need automation for the whole repository → put it here as `<name>.ts`, with `<name>.test.ts` beside it.
- Need automation for one workspace → put it in that workspace, not here.
- Need a helper two scripts share → put it here as its own `<name>.ts` and import it.
