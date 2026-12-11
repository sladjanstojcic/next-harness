import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { sourceRootOf, type WorkspaceEntry } from "../../config.ts";
import type { Finding } from "../../core/audit/finding.ts";
import { listFiles } from "../../core/audit/list-files.ts";
import type { ToolStep } from "../../core/gates/run-tool.ts";
import { HARNESS_PACKAGE } from "../../core/init/bootstrap.ts";
import { isLintOnly } from "../../core/init/shapes/lint-only.ts";
import type { Harness } from "../../core/path-check.ts";
import { E2E_TESTS } from "../../presets/e2e.ts";
import { shapeOf } from "../../shapes/index.ts";
import { workspaceTools } from "../index.ts";
import { bin, relativePath, TEST_TIMEOUT_MS } from "../tool-set.ts";

const NAME = "test-not-run";
const UNIT_TEST = /\.test\.tsx?$/;

const listed = z.array(z.object({ file: z.string() }));

/** Vitest's own list of the given test files its config includes, or of all of them; `--json` comes last, as a value after it is its output file. */
export const listCommand = (dir: string, tests: string[]): string[] => [bin(dir, "vitest"), "list", "--filesOnly", ...tests, "--json"];

export const listedTests = (dir: string, stdout: string): Set<string> => {
  const real = fs.realpathSync(dir);
  return new Set(listed.parse(JSON.parse(stdout)).map(({ file }) => relativePath(real, file)));
};

function testPlace(workspace: WorkspaceEntry): string {
  if (workspace.shape === "makerkit-app") return "app/, components/, config/ or lib/";
  return sourceRootOf(workspace) === "" ? "app/, modules/ or shared/" : "src/";
}

/** Compare the whole workspace even in Done, where the run itself selects only related tests. */
export function vitestLists(root: string, harness: Harness): Map<string, ToolStep> {
  const lists = new Map<string, ToolStep>();
  const candidates = listFiles(root).filter((file) => UNIT_TEST.test(file) && !file.startsWith(`${HARNESS_PACKAGE}/`));
  for (const { workspace, dir, files } of workspaceTools(root, harness.workspaces, candidates)) {
    if (workspace.test !== undefined || isLintOnly(workspace)) continue;
    const integration = shapeOf(workspace.shape, sourceRootOf(workspace)).content.integrationTests;
    const tests = files.filter((file) => !integration?.test(file) && !path.matchesGlob(file, E2E_TESTS));
    if (tests.length === 0) continue;
    lists.set(workspace.path, {
      name: NAME,
      command: listCommand(dir, []),
      timeoutMs: TEST_TIMEOUT_MS,
      findings: (stdout, code): Finding[] => {
        if (code !== 0) return [];
        const included = listedTests(dir, stdout);
        const message = `Vitest does not include this test, so no test step runs it. Put it beside its source in ${testPlace(workspace)}.`;
        return tests.filter((test) => !included.has(test)).map((file) => ({ rule: NAME, file, message }));
      },
    });
  }
  return lists;
}
