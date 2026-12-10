import fs from "node:fs";
import path from "node:path";
import { stripVTControlCharacters } from "node:util";
import { z } from "zod";
import type { Finding } from "../../core/audit/finding.ts";
import { skippedTest } from "../../core/gates/ci-steps.ts";
import type { SkippedStep, ToolStep } from "../../core/gates/run-tool.ts";
import { isVendoredIn, resolveHarness } from "../../core/path-check.ts";
import { changedSinceMergeBase } from "../../core/state/merge-base.ts";
import { stateDir } from "../../core/state/state-file.ts";
import { packageFolder } from "../../presets/load-tool.ts";
import { MIN_BRANCH_COVERAGE } from "../../shapes/limits.ts";
import { TEST_FILE } from "../../shapes/shape.ts";
import type { WorkspaceTools } from "../index.ts";
import { bin, relativePath, TEST_TIMEOUT_MS } from "../tool-set.ts";

const NAME = "branch-coverage";
const PROVIDER = "@vitest/coverage-v8";

const summary = z.record(z.string(), z.object({ branches: z.object({ total: z.number(), pct: z.number() }) }));

const testOf = (file: string): string => file.replace(/\.ts$/, ".test.ts");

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
  /** Each file's own test under V8 coverage, its JSON summary written to `output`; one finding per file below the limit. */
  changed: (root: string, dir: string, files: string[], output: string): ToolStep | SkippedStep => {
    // Vitest exits 1 with "MISSING DEPENDENCY" without the provider: that is a skip, not a failed step. The lookup stops at
    // the git root, where init's install line stops, so the step runs exactly where init no longer asks for the provider.
    if (packageFolder(dir, PROVIDER, root) === undefined) return { name: NAME, skipped: `no ${PROVIDER}` };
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
            message: `This file's own test runs ${String(branches.pct)} % of its branches; at least ${String(MIN_BRANCH_COVERAGE)} % is required. Add a test for each branch without one; \`vitest run --coverage\` lists the lines.`,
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
 * The CI step after the unit tests: the branch coverage each changed file with a test of its own gets from that test.
 * A checkout without a merge base, a workspace without the provider or with its own test script skips it; a workspace
 * whose unit tests the gate does not run has no step.
 */
export function coverageStep(root: string, { dir, workspace }: WorkspaceTools): (ToolStep | SkippedStep)[] {
  if (skippedTest(workspace) !== undefined) return [];
  if (workspace.test !== undefined) return [{ name: NAME, skipped: "own test script" }];
  const files = changedTestedSources(root, dir);
  if (files === null) return [{ name: NAME, skipped: "no merge base" }];
  if (files.length === 0) return [{ name: NAME, skipped: "no changed files with a test" }];
  return [coverage.changed(root, dir, files, path.join(stateDir(dir), NAME))];
}
