import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DASHBOARD_LEGACY, DASHBOARD_LEGACY_FILES, dashboardRepo } from "../../testing/repos/dashboard-repo.ts";
import type { RepoFixture } from "../../testing/temp-repo.ts";
import { ciGate } from "./ci-gate.ts";
import { doneGate } from "./done-gate.ts";
import * as runner from "./run-tool.ts";

afterEach(() => vi.restoreAllMocks());

const TEST = 'import { expect, it } from "vitest";\n\nit("counts", () => {\n  expect(1).toBe(1);\n});\n';
const IN_SRC = "apps/dashboard/src/modules/usage/domain/count.test.ts";
const IN_TEST = "apps/dashboard/test/count.test.ts";

/** A dashboard whose legacy list holds a test in test/, where the workspace's Vitest does not look. */
function dashboardWithOldTests(): RepoFixture {
  return dashboardRepo({
    [DASHBOARD_LEGACY]: `${JSON.stringify({ version: 1, files: [...DASHBOARD_LEGACY_FILES, IN_TEST] }, null, 2)}\n`,
    "apps/dashboard/src/modules/usage/domain/count.ts": "export const count = 1;\n",
    [IN_SRC]: TEST,
    [IN_TEST]: TEST,
    "node_modules/.bin/vitest": "",
  });
}

/** Every tool passes; Vitest's list names only the test in src/, as the harness's preset includes. */
function vitestListsSrc(repo: RepoFixture): void {
  const listed = JSON.stringify([{ file: path.join(fs.realpathSync(repo.root), IN_SRC) }]);
  vi.spyOn(runner, "runTool").mockImplementation(async (_root, step) => (step.name === "test-not-run" ? step.findings(listed, 0) : []));
}

const summary = (findings: { file: string; rule: string }[]): string[] => findings.map(({ file, rule }) => `${file} ${rule}`);

describe("a test that runs in no test step", () => {
  it("fails CI on the legacy test in test/ and not on the one in src/", async () => {
    const repo = dashboardWithOldTests();
    vitestListsSrc(repo);
    const result = await ciGate(repo.root);
    expect(result.passed).toBe(false);
    expect(summary(result.findings)).toEqual([`${IN_TEST} test-not-run`]);
    expect(result.report).toContain("vitest (apps/dashboard): failed");
  });

  it("blocks Done in a turn that changed another file of the workspace", async () => {
    const repo = dashboardWithOldTests();
    vitestListsSrc(repo);
    repo.write("apps/dashboard/src/modules/usage/domain/count.ts", "export const count = 2;\n");
    const result = await doneGate(repo.root, ["apps/dashboard/src/modules/usage/domain/count.ts"]);
    expect(summary(result.findings)).toEqual([`${IN_TEST} test-not-run`]);
  });
});
