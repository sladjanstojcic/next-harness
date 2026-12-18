import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { stripVTControlCharacters } from "node:util";
import { z } from "zod";
import type { Finding } from "../../core/audit/finding.ts";
import { skippedTest } from "../../core/gates/ci-steps.ts";
import { childEnvironment, firstLines, type FailedStep, type SkippedStep, type ToolStep } from "../../core/gates/run-tool.ts";
import { toolInstall } from "../../core/init/peers.ts";
import { isVendoredIn, resolveHarness } from "../../core/path-check.ts";
import { changedSinceMergeBase } from "../../core/state/merge-base.ts";
import { stateDir } from "../../core/state/state-file.ts";
import { packageFolder } from "../../presets/workspace/load-tool.ts";
import { MIN_BRANCH_COVERAGE } from "../../shapes/limits.ts";
import { TEST_FILE } from "../../shapes/shape.ts";
import type { WorkspaceTools } from "../index.ts";
import { bin, relativePath, TEST_TIMEOUT_MS } from "../tool-set.ts";
import { listCommand, listedTests } from "./vitest-list.ts";

const NAME = "branch-coverage";
const PROVIDER = "@vitest/coverage-v8";

const summary = z.record(z.string(), z.object({ branches: z.object({ total: z.number(), pct: z.number() }) }));

const testOf = (file: string): string => file.replace(/\.ts$/, ".test.ts");

/** The tests among `tests` the workspace's Vitest config includes, workspace-relative, or the failed call's output. */
function includedTests(root: string, dir: string, tests: string[]): Set<string> | string {
  const {
    command: [command = "", ...args],
    reportFile,
  } = listCommand(dir, tests);
  let output = "";
  try {
    const result = spawnSync(command, args, { cwd: dir, encoding: "utf8", env: childEnvironment(root), timeout: TEST_TIMEOUT_MS });
    output = `${result.error === undefined ? "" : `${result.error.message}\n`}${result.stdout}${result.stderr}`;
    if (result.status !== 0) return output;
    return listedTests(dir, fs.readFileSync(reportFile, "utf8"));
  } catch (error) {
    return `Cannot parse the list: ${error instanceof Error ? error.message : String(error)}\n${output}`;
  } finally {
    fs.rmSync(reportFile, { force: true });
  }
}

/**
 * A failed list call as the step: it runs the call again in the gate's runner, so a second failure fails with Vitest's
 * own cause, and a second success still fails, as nothing was measured.
 */
const listFailure = (dir: string, tests: string[], first: string): ToolStep => ({
  name: NAME,
  ...listCommand(dir, tests),
  timeoutMs: TEST_TIMEOUT_MS,
  findings: (report) => {
    listedTests(dir, report);
    return [
      {
        rule: `${NAME}-failed`,
        file: "",
        message: `Vitest listed the workspace's test files only on a second try, so no branch coverage was measured. The first try:\n${firstLines(first)}`,
      },
    ];
  },
  explain: (output) => `Vitest could not list the workspace's test files:\n${firstLines(output)}`,
});

/**
 * The workspace's changed `.ts` sources that have `<name>.test.ts` beside them, workspace-relative; null without a merge
 * base. A file without its own test is not judged here: the harness demands a test only in domain/, where the mutation
 * step already fails on an untested branch.
 */
export function changedTestedSources(root: string, dir: string): string[] | null {
  const workspacePath = relativePath(root, dir);
  const harness = resolveHarness(root);
  return (
    changedSinceMergeBase(root, workspacePath)?.filter(
      (file) =>
        file.endsWith(".ts") &&
        !TEST_FILE.test(file) &&
        !isVendoredIn(harness, path.posix.join(workspacePath, file)) &&
        fs.existsSync(path.join(dir, testOf(file))),
    ) ?? null
  );
}

export const coverage = {
  /** The changed files' tests in one Vitest run under V8 coverage, its JSON summary written to `output`; one finding per file below the limit. */
  changed: (dir: string, files: string[], output: string): ToolStep => {
    const report = path.join(output, "coverage-summary.json");
    fs.rmSync(report, { force: true });
    return {
      name: NAME,
      command: [
        bin(dir, "vitest"),
        "run",
        ...files.map(testOf),
        "--coverage.enabled",
        "--coverage.provider=v8",
        "--coverage.reporter=json-summary",
        "--coverage.reportOnFailure",
        `--coverage.reportsDirectory=${output}`,
        ...files.map((file) => `--coverage.include=${file}`),
      ],
      timeoutMs: TEST_TIMEOUT_MS,
      findings: () => {
        // Vitest runs in the real folder, so the report's keys pass through no symlink such as macOS's /var.
        const real = fs.realpathSync(dir);
        return Object.entries(summary.parse(JSON.parse(fs.readFileSync(report, "utf8"))))
          .filter(([file, { branches }]) => file !== "total" && branches.total > 0 && branches.pct < MIN_BRANCH_COVERAGE)
          .map(([file, { branches }]): Finding => ({
            rule: NAME,
            file: relativePath(real, file),
            message: `The changed files' tests run ${String(branches.pct)} % of this file's branches; at least ${String(MIN_BRANCH_COVERAGE)} % is required. Add a test for each branch without one; \`vitest run --coverage\` lists the lines.`,
          }));
      },
      // The test step has already listed the failing test; its output a second time would only repeat it. Any other
      // failure, such as a timeout or a config error, keeps its own cause.
      explain: (output) =>
        /Tests\s+\d+ failed/.test(stripVTControlCharacters(output)) ? "A test of a changed file failed; the test step lists it." : undefined,
    };
  },
};

/**
 * The CI step after the unit tests: the branch coverage each changed file with a test of its own, one the workspace's
 * Vitest config includes, gets from the changed files' tests.
 * A checkout without a merge base or a workspace with its own test script skips it, and a workspace with changed files
 * to judge but without the provider fails it; a workspace whose unit tests the gate does not run has no step.
 */
export function coverageStep(root: string, { dir, workspace }: WorkspaceTools, listed?: ReadonlySet<string> | null): (ToolStep | SkippedStep | FailedStep)[] {
  if (skippedTest(workspace) !== undefined) return [];
  if (workspace.test !== undefined) return [{ name: NAME, skipped: "own test script" }];
  const files = changedTestedSources(root, dir);
  if (files === null) return [{ name: NAME, skipped: "no merge base" }];
  if (files.length === 0) return [{ name: NAME, skipped: "no changed files with a test" }];
  // The lookup stops at the git root, where init's install line stops, so the step fails exactly where init asks for the provider.
  if (packageFolder(dir, PROVIDER, root) === undefined) {
    const message = `${PROVIDER} is not installed, so the branch coverage of the changed files with a test was not measured. It must have exactly the version of this workspace's Vitest; this command installs that one: \`${toolInstall(root, workspace, [PROVIDER])}\`.`;
    return [{ name: NAME, finding: { rule: `${NAME}-failed`, file: path.posix.join(workspace.path, "package.json"), message } }];
  }
  // A test the workspace's Vitest does not run, such as the harness's own in a project, would put its file at 0 %.
  if (listed === null) return [{ name: NAME, skipped: "Vitest could not list the tests" }];
  const included = listed ?? includedTests(root, dir, files.map(testOf));
  if (typeof included === "string") return [listFailure(dir, files.map(testOf), included)];
  const judged = files.filter((file) => included.has(testOf(file)));
  if (judged.length === 0) return [{ name: NAME, skipped: "no changed files whose test Vitest includes" }];
  return [coverage.changed(dir, judged, path.join(stateDir(dir), NAME))];
}
