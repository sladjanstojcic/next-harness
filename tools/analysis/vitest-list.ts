import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { sourceRootOf, type WorkspaceEntry } from "../../config.ts";
import type { Finding } from "../../core/audit/finding.ts";
import { listFiles } from "../../core/audit/list-files.ts";
import type { ToolStep } from "../../core/gates/run-tool.ts";
import { HARNESS_PACKAGE } from "../../core/init/bootstrap.ts";
import { isObject, readJson } from "../../core/init/files.ts";
import { isLintOnly } from "../../core/init/shapes/lint-only.ts";
import type { Harness } from "../../core/path-check.ts";
import { stateDir } from "../../core/state/state-file.ts";
import { E2E_TESTS } from "../../presets/e2e.ts";
import { shapeOf } from "../../shapes/index.ts";
import { workspaceTools } from "../index.ts";
import { bin, relativePath, TEST_TIMEOUT_MS } from "../tool-set.ts";

const NAME = "test-not-run";
const UNIT_TEST = /\.test\.tsx?$/;

const listed = z.array(z.object({ file: z.string().min(1) }));

/** A config or plugin can print to stdout even when Vitest writes JSON. */
export function listCommand(dir: string, tests: string[]) {
  const reportFile = path.join(stateDir(dir), `vitest-list-${randomUUID()}.json`);
  return { command: [bin(dir, "vitest"), "list", "--filesOnly", ...tests, "--json", reportFile], reportFile };
}

export const listedTests = (dir: string, report: string): Set<string> => {
  const real = fs.realpathSync(dir);
  return new Set(listed.parse(JSON.parse(report)).map(({ file }) => relativePath(real, file)));
};

function testPlace(workspace: WorkspaceEntry): string {
  if (workspace.shape === "makerkit-app") return "app/, components/, config/ or lib/";
  return sourceRootOf(workspace) === "" ? "app/, modules/ or shared/" : "src/";
}

interface VitestList extends ToolStep {
  included: ReadonlySet<string> | null;
}

function databaseMode(dir: string, workspace: WorkspaceEntry, tests: string[]): boolean {
  if (workspace.shape !== "makerkit-feature" || !tests.some(isDatabaseTest)) return false;
  const scripts = readJson(path.join(dir, "package.json"), "package.json")?.scripts;
  return isObject(scripts) && scripts["test:db"] === "vitest run --mode db";
}

const isDatabaseTest = (file: string): boolean => file.endsWith(".db.test.ts");

function discovery(dir: string, tests: string[], message: string, args: string[] = []): VitestList {
  const step: VitestList = {
    name: NAME,
    ...listCommand(dir, args),
    included: null,
    timeoutMs: TEST_TIMEOUT_MS,
    findings: (report, code): Finding[] => {
      if (code !== 0) return [];
      const included = listedTests(dir, report);
      step.included = included;
      return tests.filter((test) => !included.has(test)).map((file) => ({ rule: NAME, file, message }));
    },
  };
  return step;
}

/** Compare the whole workspace even in Done, where the run itself selects only related tests. */
export function vitestLists(root: string, harness: Harness): Map<string, VitestList[]> {
  const lists = new Map<string, VitestList[]>();
  const candidates = listFiles(root).filter((file) => UNIT_TEST.test(file) && !file.startsWith(`${HARNESS_PACKAGE}/`));
  for (const { workspace, dir, files } of workspaceTools(root, harness.workspaces, candidates)) {
    if (workspace.test !== undefined || isLintOnly(workspace)) continue;
    const shape = shapeOf(workspace.shape, sourceRootOf(workspace));
    const browser = shape.topFolders.includes("e2e");
    const tests = files.filter((file) => !shape.content.integrationTests?.test(file) && !(browser && path.matchesGlob(file, E2E_TESTS)));
    if (tests.length === 0) continue;
    const separate = databaseMode(dir, workspace, tests);
    const unit = separate ? tests.filter((file) => !isDatabaseTest(file)) : tests;
    const message = `Vitest does not include this test, so no test step runs it. Put it beside its source in ${testPlace(workspace)}.`;
    // Only the default list supplies tests for branch coverage. Database discovery never runs a test.
    const steps = [discovery(dir, unit, message)];
    if (separate) {
      steps.push(
        discovery(dir, tests.filter(isDatabaseTest), "Vitest does not include this database test in test:db. Check the db mode in vitest.config.ts.", [
          "--mode",
          "db",
        ]),
      );
    }
    lists.set(workspace.path, steps);
  }
  return lists;
}
