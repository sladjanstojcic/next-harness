---
title: Known limitations
nav_order: 1
parent: Reference
---

# Known limitations

What was run on real projects, and what was not, is in [What was run](what-was-run.md). What was left out on purpose,
and why, is in [Not built, on purpose](not-built.md).

- The jscpd step of the full check now gets only the folders a workspace has. Before, a workspace
  below the root with `src/`, such as a create-vite app at `apps/web`, failed it with
  `Error: path does not exist: tooling`; the fix is covered by a unit test, not by a new real run.
- jscpd writes its report to `node_modules/.cache/jscpd` in every workspace that is not a Next app.
  Before, a package or another non-Next workspace kept the preset's `.next/jscpd/`, and in a monorepo
  without Next the audit reported `packages/<name>/.next/jscpd/jscpd-report.json` as `unknown-root`.
  Run on a pnpm monorepo with a `node-service` and a `package` workspace: both reports landed in the cache.
- The jscpd preset, `presets/jscpd.json`, makes no exception for import lines, so a block of imports that
  two files share counts as a clone, in every shape. A workspace's own `.jscpd.json` replaces the preset.
- `backend-package` knows the built-in list and `backendPackages`. A backend package on neither is not
  seen until it is added to `backendPackages`.
- `env-access` follows `import.meta.env`, `import.meta["env"]` and `const { env } = import.meta`. It
  does not follow `import.meta` kept in a variable (`const m = import.meta; m.env`).
- Every `VITE_*` value is public in the built bundle. The harness does not judge which names go in
  `.env.example`; a service key never gets that prefix.
- Where two workspaces cover the same folder, as `apps/*` and `apps/web` do, a tool config there is
  locked when either workspace's shape locks it, not only the shape of the workspace the folder
  belongs to.
- `electron-security` does not follow a shorthand property (`{ sandbox }`), and it reports the same key
  in another library's options in `src/main/`. Of `shell.openExternal` it follows
  `const { openExternal } = shell` and nothing further: not an alias (`const open = shell.openExternal`),
  not `shell` under another name or written as `shell["openExternal"]`, while any object named `shell`
  counts as Electron's, not a destructuring from `electron` itself. A constant as the address is reported,
  though it may hold a literal. `ipc-channel` does not see a literal passed through a generic bridge such
  as `window.api.invoke("…")`.
- The move advice of `folder-suffix-sibling` and `one-file-folder` sees only files git does not ignore; a turn that
  deletes a route's last static metadata file (`sitemap.xml`) does not block on the split finding that this causes.
- Supabase `schemas/` and `seeds/` must stay flat, the layout the harness checks. It reads no custom path from `config.toml`.
- The console rule reads the identifier `console`, so `globalThis.console.log` passes in every shape.
- The environment check reads `process.env` as a property access, so `const { env } = process` passes in every shape.
- In an Electron main process, no rule reports an `ipcMain.handle` outside a module's `handlers.ts`, and
  a backend package such as `pg` stays allowed anywhere in `src/main/`, not only in a module's `data/`.
- In a client-server workspace, no rule reports request handling outside a module's `handlers.ts` or the reading
  of arguments outside a side's `app/`.
- `ui-stack` checks presence only: a `components.json` at an app's top. A bare `components.json` clears it without the
  setup; it reads neither what `components.json` says nor whether Tailwind is installed or wired into the CSS and the
  bundler. Tailwind is set up by init's steps and not checked: a `package.json` entry would show that the package is
  listed, not that it is used, and shadcn cannot be set up without Tailwind. Updating an adopted project to a version
  with the rule fails its next push until each app has the setup, or until the user adds the app's `package.json` to a
  committed legacy list ([Update the harness](adopt.md#update-the-harness)). It ran on this repository and in its
  tests; no adopted project has run it yet.
- `preload-bundle` reads the config's text and evaluates nothing. A config built by a function, kept in a
  variable or spread from elsewhere is reported as not visible until the setting is written literally,
  and `externalizeDepsPlugin` imported under another name is not seen. Only the literal `false` passes:
  an options object such as `{ exclude: ["zod"] }` is reported though it bundles that package, since the
  next package would be left out again. A package named in `rollupOptions.external` beside the setting is
  not seen. A config without a `preload` section builds no preload script and passes. It checks the
  setting, not the built file, and nothing here opens a window. `build.externalizeDeps` exists from electron-vite 5.0.0;
  an older version does not know it, so upgrade or put the config on the legacy list.
- In an Electron project knip prints configuration hints for entries its electron-vite plugin also
  finds; they do not fail the step.
- The legacy rule is per file. Touching an old file makes all of its old lint, format and type findings
  block, which can turn a one-line change into a larger one.
- The legacy list holds files. A failing test script reports a finding without a file, so the list cannot
  cover it: the test step fails until the tests pass.
- A whole-workspace format or type check has a 240 s limit and a whole-workspace ESLint run ten minutes; a
  step without a limit of its own has 120 s, which a lint that takes 28 s alone passed on a busy machine. The hook at the end of a turn has 300 s for all its
  steps, set in the hook settings init writes, so a turn whose steps together need more is cut off by
  the client; the pre-push hook and CI have no such total.
- With `tools: "none"` on the `e2e` shape the paths, names and folder size are still judged, but the
  250-line limit is not, because that limit is a lint rule. The Playwright tests themselves run in the
  gates only when the workspace names a `test` script, which needs a tool set other than `none`, and
  they need whatever the tests need: a running app or database.
- A Next app in a monorepo is built and its `e2e/` tests run in the full check, as run on a fresh
  create-turbo project with a `node-service` and a `package` added. A failed browser step's finding names
  no file, and init calls the browser install "the smoke test's" though it writes such an app no test.
- ESLint 10 reads the config nearest to each file, so an `eslint.config.*` below a workspace's top would
  replace that workspace's rules for its folder. The hook denies one, and the Done and CI gates report it
  as `nested-lint-config`, with or without `harness.config.ts`; `pnpm run audit` alone does not.
- A project whose own ESLint config pins a plugin that fails under ESLint 10 must update that plugin;
  `eslint-version` asks only for ESLint itself.
- `server-condition` reads package scripts and the `CMD` and `ENTRYPOINT` lines of a `Dockerfile` that
  start `node` on `src/`. A start through another runner, a compose file or a process manager is not
  seen, and no image was built with the flag.
- A package's generated types are left out of the gate's format check, not out of Prettier itself: a
  package has no `.prettierignore`, so `prettier --write .` there reformats them.
- Accessibility checks are guidance, not a rule: nothing reports a hand-written contrast or landmark
  check. `init --starter` writes `e2e/accessibility.test.ts` only for a Next workspace at the root; an
  `e2e` folder such as `apps/e2e` gets the guide line alone and installs `@axe-core/playwright` itself.
  The starter test ran on a fresh create-next-app 16.4.5 with `--src-dir`, after the install lines init
  printed: `next build`, then both browser tests passed. The layout without `src/` was not rerun.
- The `pocketbase` guards match the binary's name. A project script that wraps it, such as a
  `db:reset` script running `pocketbase migrate down`, is not covered.
- `pb-shared-pure` and the PocketBase `domain-pure` follow identifiers. A PocketBase global reached
  through `globalThis.$app` in `shared/` or a module's `domain/` is not reported. A hook function is
  known by its name. A name the file declares itself, such as an imported `ValidationError` or a
  parameter, even one in a type such as `(sleep: number) => number`, hides that global in the whole
  file. A generic function used as a value, as in `arrayOf<string>`, is not read. A `declare class`
  whose base is a PocketBase global is reported, though it emits no code.
- The harness does not add a `pocketbase` workspace to the root `tsconfig.json` `exclude`. Until you
  do, the app's `tsc` also checks the folder, with the app's settings and the ignored
  `pb_data/types.d.ts`; in the run it passed only through `skipLibCheck`.
- Init keeps a `pocketbase` folder out of the root's format check only when the root app uses
  `tools: "eslint-prettier"`. With a root app on `tools: "oxc"`, the root's oxfmt and oxlint also judge
  the folder, its vendored `types/pocketbase-*.d.ts` included. This was not run on a real project.
- The PocketBase module boundaries read a `require` path only in the form `` `${__hooks}/<path>` `` or a
  relative string. A path built from a variable, or joined from more than one part, is not judged.
- `pb-boundary` judges relative specifiers only. An alias or a package name that maps to a
  `pocketbase` workspace, such as a `paths` entry in the app's `tsconfig.json`, is not judged.
- The test step has a twenty-minute limit. In this template most of that time is the harness's own
  tests: about four minutes alone, and close to eleven on a machine that was busy with other agents,
  which passed the earlier ten-minute limit. Past the limit the message starts with "Tool timed out".
- The shadcn rule sees only the seven listed elements. A hand-made layout built from `div` and `nav` passes
  lint; the session-start text and your plan are what hold it. An element made through
  `React.createElement` , a tag kept in a variable or a namespaced tag such as `<motion.button>` is not seen either.
- Content rules read the syntax tree; `process-comment` and the inline-disable check match comment text.
  `process-comment` knows only the plain forms: `Task 3 —`, `(Task 3)`, `per task 3`,
  `spec lines 40-42` and `ruling #4` pass. `preserve-caught-error` reads only a `catch` that names the
  error: `catch { throw new Error("x"); }` and `catch ({ message })` drop the cause unseen.
- The fast gate was measured at about 1.6 s per edit on the empty template, not on a large project.
- The `oxc` tool set, the default for the Makerkit shapes and an `e2e` folder beside them, runs oxlint without `--type-aware`,
  because oxlint-tsgolint is not installed where it was measured. Type-aware rules such as
  `no-floating-promises` and `no-unnecessary-type-assertion` do not run there. oxlint's default
  rules also miss `any`; a project enables the rules it wants in its locked `.oxlintrc.json`.
- The legacy list in CI: CI has no `legacy-append` check, so once a longer list is committed (which
  needs the user's unlock) CI tolerates harness-rule findings on the newly listed file; tool findings
  there still fail. On the default branch itself CI compares with HEAD, so a legacy file changed by a
  direct push is judged by the pre-push gate, not after the push. A new test file in an adopted app's
  own `tests/` folder fails the audit (`unknown-root`, `folder-size`); the list covers the old ones only.
- Shell guards match the command's text. A command built through a variable (`SB=supabase; $SB db push`) passes
  them. Text that merely quotes a guarded command, such as an `echo` or a script holding it, is denied; mark such a
  block false. The skip for `remoteCommands` trusts the same text parser to find where a remote command ends, and
  remote output piped into a local shell (`mm exec vm -- cat s.sh | bash`) is not judged. A partly quoted or escaped
  heredoc delimiter (`<<E"OF"`, `<<E\OF`) is not read as one, so a removal fed through that body is not seen. A
  remote command named inside a quoted argument before a heredoc (`bash -s "x; mm exec vm" <<'EOF'`) makes that
  heredoc's body count as remote. On a line that ends in a remote
  command, a local heredoc body whose first line is a remote command counts as remote too. An escaped `>` before
  `&`, as in `mm exec vm -- echo \>& rm -rf ~/x`, reads as a redirection, so the command after it counts as remote.
  The removal guard does not run a `cd`: after one that fails before `;` or a new line, the shell removes from the
  folder before it, and a relative target the guard allowed at the destination passes. A path with a link and then `..`
  is judged by its text, so it can pass while the shell, resolving the link first, removes outside. An escaped space
  before `#`, or a `(` in the removal program's path, denies a removal inside the checkout; use an absolute path.
- The harness keeps its task and shell state in `.git/harness`. A command that names that folder, even to read it, is
  denied (`harness-state`), and file tools cannot write under `.git/`. That guard ignores prose: a quoted string with
  whitespace, unless it follows an interpreter's `-c`, `-e` or `--eval` or holds a command substitution (so the
  heredoc form `git commit -m "$(cat <<'EOF' …)"` is still denied). The Supabase, Prisma and force-push guards keep
  matching quoted text, because the program that receives a quoted string can execute it (`ssh`, `hc run`, `xargs`). A
  shell can still reach the state folder indirectly (`cd .git; cd harness`, a symlink, a variable, a script), and a
  command can feed the hook a forged prompt event, which re-pins the applied migrations. Pre-push and CI run the full
  gate, but CI does not check migrations, so for migrations the hooks are the only check. A Stop whose task file is
  gone uses the copy the last shell command took; with no copy either, it judges every path that differs from HEAD
  plus the commits since the upstream. A clean tree with no such commits passes, and the next task starts fresh.
- A migration edited and committed in the same shell command is caught by the migration check, which
  compares with the applied version (upstream, remote default branch, else the task's start). CI does
  not check migrations, and `cli.ts check done` run by hand compares with HEAD.
- A locked file edited and committed in the same shell command is reported by that command's lock
  check. The Done gate compares with HEAD, so it does not report the edit again. A checkout, merge,
  pull, reset or rebase onto commits that already existed passes. Undoing a caught edit with
  `git revert` is reported too, because the revert is a new commit that changes the file; undo it with
  `git reset --hard` instead. A command that also forges a remote-tracking ref
  (`git update-ref refs/remotes/...`) hides its own commit from the check, a deliberate bypass like the
  forged prompt event above. The check passes every ref tip to one git call; with so many that the call
  fails, each changed locked file is reported.
- After a shell command, the format and lint steps share 60 s, so the hook ends within its 90 s. A
  command that leaves more differing files than they can check in that time, such as a large codemod
  or a `git stash pop`, gets a `*-failed` finding that says the tool timed out, next to the lock and
  migration findings. The Done gate checks those files again at the end of the turn.
- A file written and committed in the same shell command is equal to HEAD afterwards, so that
  command's checks skip it: no format, lint or audit. The Done gate judges it at the end of the turn,
  because the command recorded it as touched.
- An applied migration's format and lint findings are forgiven by its path. One edited in the branch
  after it was pushed stays forgiven in CI, which runs no migration lock; locally the lock stops the
  edit. Without a legacy list a type error in an applied migration still fails CI, since `tsc` is then
  judged by its exit code.
- A git-ignored file is dropped from the format and lint findings only where a tool reports file by
  file. The root workspace keeps its usual checks: without a legacy list, a file there that git ignores
  but the root's ESLint config does not still fails CI's lint.
- A type test (`<name>.test-d.ts`) may use `@ts-expect-error` only under ESLint. With the `oxc` tools
  oxlint still reports it, and so does the inline-disable audit of the Makerkit and `scripts` shapes; the `pocketbase` and
  `e2e` shapes deny the name. Like a unit test, a type test is passed over by folder size and the audit rules that
  skip tests, such as `server-only` and `duplicate-export`. The Vitest preset does not run it; `tsc`
  checks it like any other file its tsconfig includes.
- Without `src/`, the `depcruise` and `jscpd` package scripts init writes name the source paths that
  exist at that moment, and `shared` with `--starter`, because both tools fail on a missing path. Add
  `modules` to them once it exists; the gates work out the paths themselves on every run. A new app
  under `apps/*` is judged with `src/` until git lists a file under its `app/` folder.
- In a `node-client-server` workspace every `.ts` file at the top of `src/client/` or `src/server/` is an entry,
  except a test, a type test or a fixture, which tests a whole program beside its entry. A
  feature file left there is reported once a file in `src/` imports it (`entry-side`, `src-not-entry`); one that
  only tests import, or nothing, passes as one more program.
- The layout follows the files git lists under `app/` and `src/app/`. The Write tool cannot switch it,
  but a shell command that moves or creates files there can (`git mv src/app app`). The full audit then
  reports every file left in the other layout.
- In a project with `src/`, a root-level `modules/` or `shared/` folder is possible only through
  `root.entries` or the legacy list. dependency-cruiser then applies its rules to imports of it, Vitest
  runs test files in it, and knip takes `shared/lib/` helpers there as entries.
- A new workspace's tool configs are open until its first commit. Within that window an agent can also
  set compiler options the `tsconfig-strict` rule does not read, and a Vitest or Prettier config of its
  own; the ESLint preset check and `strict` are what is enforced.
- `tsconfig-strict` is skipped for a tsconfig whose `extends` cannot be resolved, as before an install;
  `tsc` reports that case itself.
- In a `package` workspace knip runs inside the package and reports every unused export of its entry
  files; the gate then takes out the names another workspace imports from the package. It matches by
  name, so an unused internal export that shares its name with a used public one is not reported, and
  `pnpm knip` run by hand in the package also lists public exports that other workspaces do use. A
  package's server components may import `src/server/` only through `src/server.ts`.
- In a package whose `exports` use a wildcard over a folder, knip makes every matching file public, so a
  fixture (`<name>.fixture.ts`) there counts as a production caller of the code it imports.
- The Makerkit shapes run no dependency-cruiser step, so no import rule reaches them: production code
  there may import a test or a fixture without a `not-to-test` finding.
- A kept ESLint config that takes its base rules from another package is recognised only after an
  install, when that package sits in `node_modules`: if ESLint reports a plugin defined twice, add
  `base: false` to the printed line.
- In a monorepo the knip preset names a tool's config and script binary when the workspace's
  `package.json` does not list the tool and a folder above installs it, as create-turbo does with
  Prettier. The same holds for any binary a workspace script runs from a folder above, such as
  `turbo`. Vitest must be listed in the workspace itself, as init's install line does, or knip calls
  the test files unused. In a workspace with `.tsx` files where no file imports React, the preset does
  not report `react` and `@types/react` as unused: JSX with the automatic runtime needs them and imports nothing.
- Inside a workspace, denials name paths relative to that workspace: `src/shared/lib/`, not
  `apps/dashboard/src/shared/lib/`. A stray top-level file in a Makerkit app or feature package still gets the
  next-modules advice that application code belongs in `src/`.
- `pnpm install` inside a subtree copy of `tooling/harness/` writes its own `pnpm-lock.yaml`. Whether a
  consumer commits it is not decided yet.
- A project cloned from the template updates with `git subtree pull` only after the three subtree lines
  of [A new project](new-project.md#1-clone-and-install), run on five fresh clones, one to a full check.
- The user-level Codex hook relies on Codex skipping project hooks in linked worktrees. If a later
  Codex loads them there, remove the user-level entries to avoid a double run.
- A shell command that writes into another worktree (`cd ../other && ...`) is not seen by the session's hooks: they
  compare the session's own checkout before and after. Edit and Write calls there are judged, and that worktree's
  pre-push hook and CI still run the full gate. Codex's `apply_patch` is judged by the session's checkout only. A
  session started in the folder above is judged in every checkout: see [A folder of repositories](parent-folder.md). In the
  same checkout, a file another agent writes while this session's shell command runs counts as this session's.
- Unit tests spawn git and the real tools; on a heavily loaded machine they can exceed their 30 s budget.
- The `branch-coverage` step measures the whole changed file. An old branch without a test, in a file the change
  touched, counts against it. The step runs the tests of all judged files in one Vitest run, so a branch that
  another judged file's test runs counts too. It runs only those tests, not every test that imports the files: for
  two harness files that took 2.5 s, where every related test took 400 s. A test file that fails to load, such as
  one with a broken import, also gives its file a 0 % finding there; the vitest step lists the real error.
- `stryker` reports a nested workspace's file as untested when its test imports it through a root alias such as `@web/*`.
- A workspace that never installs `@vitest/eslint-plugin` lints without `expect-expect` and
  `no-restricted-matchers`, and the presence check does not ask for them there. The oxlint pass knows
  Vitest's test files by folder (`src/`, `app/`, `modules/`, `shared/`, `scripts/`), since oxlint
  ignores a negated pattern in an override; a Vitest test elsewhere goes without the two rules there.
  A workspace that gets the plugin only through a shared ESLint config, without resolving it itself,
  also has the two rules off, and init does not ask for the plugin there. `.not.toBeNull()` passes,
  since it is a common way to narrow a type. `expect.soft(x)` and `expect.poll(...)` get around the
  weak-matcher rule in ESLint and oxlint: their chains start with `soft.` and `poll.`, which the rule
  does not list.
