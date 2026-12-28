---
title: Mutation testing and branch coverage
nav_order: 6
parent: Reference
---

# Mutation testing and branch coverage

Two steps of [the full gate](gates.md#before-a-push-and-in-ci) judge only what a change touched: `stryker` asks
whether the tests of the changed domain files would notice a wrong line, and `branch-coverage` how many branches of
each changed file its tests run. Both compare HEAD with its merge base with the remote default branch, and the Done
gate runs neither.

The pre-push gate has the full clone, so both run there. A shallow CI checkout lacks the merge base and skips them;
`fetch-depth: 0` in actions/checkout makes them run. The template's own `.github/workflows/check.yml` checks out
without it, and init prints that line only for a project with a legacy list.

## Mutation testing

After the unit tests, the step `stryker` runs mutation testing with Stryker in each workspace. It takes
the domain files, the ones the `domain-test` rule asks a test for, that differ between HEAD and its
merge base with the remote default branch. The same rule applies to scripts edited in place and scripts
Git detects as moved, even across workspaces. The step ignores type-only imports, imports that bind
names and the module paths in side-effect imports and re-exports. It skips a script if nothing else
changed. For mutation testing only, it also skips ordinary comment or formatting edits when TypeScript
prints the same full program without comments. Changes to recognised tool directives still count.
Branch coverage keeps its original selection. Adding or removing a side-effect import such as `import "./setup.ts"` or
`import {} from "./setup.ts"` counts as a change. The step can miss a swap of two side-effect imports
or a change to the names an import binds. Stryker changes each file in small ways, such as `>` into
`>=`, and runs the related tests against each change, a mutant. Below 80 % of the mutants killed by a
failing test, each surviving mutant is a `stryker` finding with its file, line and kind. At 80 % or
more the step passes and the report lists the survivors. Its config, report and sandbox stay in the
harness's state folder inside `.git`. The pre-push gate has the full clone, so the step runs there. A
shallow CI checkout lacks the merge base, and the step says `stryker: skipped (no merge base)` instead
of failing; `fetch-depth: 0` in actions/checkout makes it run. A workspace with changed domain files
but without Stryker fails the step without running it: "Stryker is not installed, so the changed
domain files were not mutation tested. Install it: `pnpm add -D @stryker-mutator/core@10.1.1
@stryker-mutator/vitest-runner@10.1.1`. Its Vitest runner works with Vitest 2 and newer." A workspace
that runs its own test script says `skipped (own test script)`, one
without changed domain files `skipped (no changed domain files)`, and one whose changed domain files
have no mutants, such as files that hold only types, `skipped (no mutants in changed domain files)`. A
changed domain file with mutants that no test imports is one `stryker` finding, and failing unit tests
are one `stryker-failed` line that points at the vitest step. A changed fixture is test code and is not
mutated. The Done gate does not run it.

## The mutation run

The mutation sandbox leaves out local scratch directories named `.superpowers` and local environment
files named `.env.local` or `.env.*.local`. It also leaves out packaged macOS apps under `dist/` because
their frameworks contain links to directories. Disk images, Windows installers and unpacked Windows
applications under `dist/` would otherwise be copied on each restart. The sandbox skips `*.dmg`,
`*-setup.exe`, `win-unpacked` and `win-*-unpacked` directly under `dist/`. Other files such as
`dist/library.js` and the example environment file remain available. The initial
instrumented Vitest run has ten minutes within the step's deadline of one hour. That deadline is longer than
the twenty minutes the tests get, because a changed tree starts a fresh run, so after each commit every mutant runs
again; on an Electron app of 9,500 mutants that took 49 minutes.

When the changed files hold more than 1000 mutants, the run leaves out the static ones: mutants in code that runs
only while its file loads, such as a constant or a table of prices. Stryker runs every related test again for
each of them. The report then says how many mutants there were and that these were not tested. They do not count towards the
80 %. A smaller change has them tested as before.

A run stopped at its deadline leaves its sandbox in the state folder. The next run removes it, and the
Playwright preset ignores `.git`, so the browser tests copied there never run.

On hosts with up to 16 GiB of RAM, Stryker uses at most three workers and never more than the
available CPUs. On larger hosts Stryker chooses the worker count.

Stryker keeps one incremental report per workspace in the local Git harness directory. A graceful
interrupt can save the results already collected. The interrupted check still fails. Run the same
check again to resume. The initial test run still runs every time, and only the completed run can
pass the 80 % threshold. A fresh checkout has no previous report.

Reuse requires the same Git working tree snapshot (including non-ignored untracked files), Node
version, tool environment and list of mutation targets. This also catches edits to imported test
helpers. Changes to ignored files are outside the snapshot. A changed fingerprint or a truncated
report starts a fresh run.

## Branch coverage

Next, the step `branch-coverage` runs the tests beside the changed files in one Vitest run and measures
how many branches of each changed file they run, so a branch that another changed file's test runs counts
too. It takes the workspace's `.ts` files, not `.tsx`, tests, fixtures or vendored files, that differ between HEAD and the
same merge base and have `<name>.test.ts` beside them. For both moved scripts and scripts edited in
place, it applies the same import and re-export rule as mutation testing. It judges a file only if the
workspace's Vitest config includes its test. It reuses the full list from the `vitest` step. If that list failed, the `vitest` step fails
and coverage skips. Without a full list, coverage asks Vitest about the changed files' tests with
`vitest list --filesOnly`. When that call fails, the step runs it once more and fails with Vitest's output under the line "Vitest could not
list the workspace's test files:". When only the second call succeeds, the step still fails, with the
first call's output under "Vitest listed the workspace's test files only on a second try, so no branch
coverage was measured. The first try:". It runs only the included tests, in one Vitest run under V8
coverage, with `@vitest/coverage-v8`. A file with branches of which those tests run less than 80 % is a
`branch-coverage` finding: "The changed files' tests run 50 % of this file's branches; at least 80 % is
required. Add a test for each branch without one; `vitest run --coverage` lists the lines." A file that
its test never imports counts at 0 %. A file without its own test is not judged here: the harness asks for a test
only in `domain/`, where the mutation step already fails on an untested branch. When a test of a changed
file fails and no file is below 80 %, the step is one `branch-coverage-failed` line: "A test of a changed
file failed; the test step lists it." Like the mutation step it runs in the pre-push gate and is skipped
in a shallow CI checkout (`skipped (no merge base)`). It also says `skipped (no changed files with a
test)`, `skipped (no changed files whose test Vitest includes)`, `skipped (own test script)` and, when the
`vitest` step's list failed, `skipped (Vitest could not list the tests)`. A
workspace with changed files that have a test but without `@vitest/coverage-v8` fails the step without
running it: "@vitest/coverage-v8 is not installed, so the branch coverage of the changed files with a
test was not measured. It must have exactly the version of this workspace's Vitest; this command
installs that one: `pnpm add -D @vitest/coverage-v8@5.1.0`." The Done gate does not run it.
