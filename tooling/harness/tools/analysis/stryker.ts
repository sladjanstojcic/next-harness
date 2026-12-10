import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { sourceRootOf } from "../../config.ts";
import { formatFindings, type Finding } from "../../core/audit/finding.ts";
import type { SkippedStep, ToolStep } from "../../core/gates/run-tool.ts";
import { git } from "../../core/state/applied-refs.ts";
import { mergeBase } from "../../core/state/merge-base.ts";
import { stateDir } from "../../core/state/state-file.ts";
import { toolLoader } from "../../presets/load-tool.ts";
import { shapeOf } from "../../shapes/index.ts";
import { TEST_FILE } from "../../shapes/shape.ts";
import type { WorkspaceTools } from "../index.ts";
import { bin, relativePath, TEST_TIMEOUT_MS } from "../tool-set.ts";

const NAME = "stryker";
/** The share of mutants the tests must kill, in percent. */
const THRESHOLD = 80;
/** A mutant no test fails on: it survived, or no test runs its line. */
const SURVIVED = new Set(["Survived", "NoCoverage"]);

const UNTESTED = "Every mutant in this file runs in no test: no test imports it. Add a test beside it that checks its cases.";

const mutationReport = z.object({
  files: z.record(
    z.string(),
    z.object({
      mutants: z.array(
        z.object({
          mutatorName: z.string(),
          replacement: z.string().optional(),
          status: z.string(),
          location: z.object({ start: z.object({ line: z.number() }) }),
        }),
      ),
    }),
  ),
});

const QUIET = { debug: () => undefined, info: () => undefined, warn: () => undefined, isDebugEnabled: () => false };
const instrumenterModule = z.object({
  Instrumenter: z.custom<new (logger: typeof QUIET) => { instrument: (files: unknown[], options: unknown) => Promise<unknown> }>(
    (value) => typeof value === "function",
  ),
});
const instrumented = z.object({ mutants: z.array(z.object({ fileName: z.string() })) });

/** The files Stryker's own instrumenter finds at least one mutant in; undefined when the instrumenter cannot run. */
async function withMutants(dir: string, files: readonly string[]): Promise<string[] | undefined> {
  try {
    const { Instrumenter } = instrumenterModule.parse(toolLoader(dir, "@stryker-mutator/core")("@stryker-mutator/instrumenter"));
    const sources = files.map((name) => ({ name, content: fs.readFileSync(path.join(dir, name), "utf8"), mutate: true }));
    const result = await new Instrumenter(QUIET).instrument(sources, { plugins: null, excludedMutations: [], ignorers: [] });
    const counted = new Set(instrumented.parse(result).mutants.map(({ fileName }) => fileName));
    return files.filter((file) => counted.has(file));
  } catch {
    // Stryker then gets every changed file, so a broken install fails loudly in its own run.
    return undefined;
  }
}

function survivors(dir: string, reportFile: string): Finding[] {
  const value: unknown = JSON.parse(fs.readFileSync(reportFile, "utf8"));
  return Object.entries(mutationReport.parse(value).files).flatMap(([file, { mutants }]) =>
    mutants
      .filter(({ status }) => SURVIVED.has(status))
      .map(({ mutatorName, replacement, status, location }) => ({
        rule: NAME,
        file: relativePath(dir, file),
        line: location.start.line,
        message: `${mutatorName} mutant${replacement === undefined ? "" : ` \`${replacement}\``} ${status === "NoCoverage" ? "runs in no test" : "survived"}: no test fails when this line changes. Add a test that checks the case.`,
      })),
  );
}

const stryker = {
  /**
   * Stryker on the given workspace-relative files, with its config, report and sandbox in the state dir. Below the
   * threshold every surviving mutant is a finding; at or above it the run passes and `onPass` receives the survivors.
   */
  changed: (dir: string, files: readonly string[], onPass: (survived: Finding[]) => void): ToolStep => {
    // Vitest finds no test related to a mutated file when the sandbox path passes through a symlink, as /var does on macOS.
    const state = path.join(fs.realpathSync(stateDir(dir)), NAME);
    const reportFile = path.join(state, "mutation.json");
    const configFile = path.join(state, "stryker.config.json");
    fs.mkdirSync(state, { recursive: true });
    fs.rmSync(reportFile, { force: true });
    const config = {
      testRunner: "vitest",
      plugins: ["@stryker-mutator/vitest-runner"],
      mutate: files,
      reporters: ["json", "clear-text"],
      jsonReporter: { fileName: reportFile },
      tempDirName: path.join(state, "tmp"),
      thresholds: { high: THRESHOLD, low: 60, break: THRESHOLD },
      allowEmpty: true,
      allowConsoleColors: false,
    };
    fs.writeFileSync(configFile, `${JSON.stringify(config, null, 2)}\n`);
    return {
      name: NAME,
      command: [bin(dir, NAME), "run", configFile],
      timeoutMs: TEST_TIMEOUT_MS,
      findings: (_stdout, exitCode) => {
        // With allowEmpty, a run in which no test imports a mutated file ends without a report.
        if (exitCode === 0 && !fs.existsSync(reportFile)) return files.map((file) => ({ rule: NAME, file, message: UNTESTED }));
        const survived = survivors(dir, reportFile);
        if (exitCode !== 0) return survived;
        if (survived.length > 0) onPass(survived);
        return [];
      },
      explain: (output) =>
        output.includes("There were failed tests in the initial test run")
          ? "The unit tests fail, so Stryker cannot mutate the changed domain files. Fix the failing tests the vitest step reports."
          : undefined,
    };
  },
};

/**
 * The CI step after the unit tests: Stryker on the workspace's domain files that differ between the merge base with
 * the remote default branch and HEAD. A workspace without Stryker, or a checkout without that merge base, skips it; a
 * shape without domain files has no step.
 */
export async function mutationStep(root: string, { dir, workspace }: WorkspaceTools, note: (line: string) => void): Promise<(ToolStep | SkippedStep)[]> {
  const domain = shapeOf(workspace.shape, sourceRootOf(workspace)).content.domainFile;
  if (domain === undefined) return [];
  if (workspace.test !== undefined) return [{ name: NAME, skipped: "own test script" }];
  if (bin(dir, NAME, root) === undefined) return [{ name: NAME, skipped: "stryker not installed" }];
  const base = mergeBase(root);
  if (base === null) return [{ name: NAME, skipped: "no merge base" }];
  const prefix = workspace.path === "" ? "" : `${workspace.path}/`;
  const changed = (
    git(root, ["diff", "--name-only", "--no-renames", "--diff-filter=d", "-z", base, "HEAD", "--", workspace.path === "" ? "." : workspace.path]) ?? ""
  )
    .split("\0")
    .filter((file) => file.startsWith(prefix))
    .map((file) => file.slice(prefix.length))
    .filter((file) => domain.test(file) && !TEST_FILE.test(file));
  if (changed.length === 0) return [{ name: NAME, skipped: "no changed domain files" }];
  const counted = await withMutants(dir, changed);
  if (counted?.length === 0) return [{ name: NAME, skipped: "no mutants in changed domain files" }];
  const name = workspace.path === "" ? NAME : `${NAME} (${workspace.path})`;
  return [
    stryker.changed(dir, counted ?? changed, (survived) =>
      note(
        `${name}: ${String(survived.length)} surviving mutant${survived.length === 1 ? "" : "s"}, at or above ${String(THRESHOLD)} % killed:\n${formatFindings(survived.map((finding) => ({ ...finding, file: path.posix.join(workspace.path, finding.file) })))}`,
      ),
    ),
  ];
}
