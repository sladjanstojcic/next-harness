import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { sourceRootOf } from "../../config.ts";
import { formatFindings, type Finding } from "../../core/audit/finding.ts";
import { childEnvironment, type FailedStep, type SkippedStep, type ToolStep } from "../../core/gates/run-tool.ts";
import { toolInstall } from "../../core/init/peers.ts";
import { changedSinceMergeBase } from "../../core/state/merge-base.ts";
import { snapshotTree } from "../../core/state/snapshot.ts";
import { stateDir } from "../../core/state/state-file.ts";
import { toolLoader } from "../../presets/workspace/load-tool.ts";
import { shapeOf } from "../../shapes/index.ts";
import { TEST_FILE } from "../../shapes/shape.ts";
import type { WorkspaceTools } from "../index.ts";
import { bin, relativePath } from "../tool-set.ts";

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

/** The files Stryker's own instrumenter finds at least one mutant in, and how many it finds; undefined when the instrumenter cannot run. */
async function withMutants(dir: string, files: readonly string[]): Promise<{ files: string[]; mutants: number } | undefined> {
  try {
    const { Instrumenter } = instrumenterModule.parse(toolLoader(dir, "@stryker-mutator/core")("@stryker-mutator/instrumenter"));
    const sources = files.map((name) => ({ name, content: fs.readFileSync(path.join(dir, name), "utf8"), mutate: true }));
    const result = await new Instrumenter(QUIET).instrument(sources, { plugins: null, excludedMutations: [], ignorers: [] });
    const { mutants } = instrumented.parse(result);
    const counted = new Set(mutants.map(({ fileName }) => fileName));
    return { files: files.filter((file) => counted.has(file)), mutants: mutants.length };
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

/**
 * The folder Stryker makes its sandbox in. A nested workspace's sandbox sits where the workspace sits, in a copy of the
 * git root's folders on its path made of links to their other entries, so an import that leaves the workspace, such as
 * the Vitest preset at `../../tooling/`, resolves as it does in the checkout.
 */
function sandboxParent(state: string, root: string, workspacePath: string): string {
  if (workspacePath === "") {
    const parent = path.join(state, "tmp");
    // A run stopped at its deadline leaves its sandbox here.
    fs.rmSync(parent, { recursive: true, force: true });
    return parent;
  }
  let mirror = path.join(state, "root");
  // Removes the links themselves, never what they point to.
  fs.rmSync(mirror, { recursive: true, force: true });
  let real = root;
  for (const segment of workspacePath.split("/")) {
    fs.mkdirSync(mirror, { recursive: true });
    for (const entry of fs.readdirSync(real)) {
      if (entry !== segment && entry !== ".git") fs.symlinkSync(path.join(real, entry), path.join(mirror, entry));
    }
    real = path.join(real, segment);
    mirror = path.join(mirror, segment);
  }
  return path.dirname(mirror);
}

// A process killed during a save can leave a truncated report. Start over rather than treating it as evidence.
function readableReport(file: string): boolean {
  try {
    return mutationReport.safeParse(JSON.parse(fs.readFileSync(file, "utf8"))).success;
  } catch (error) {
    if (error instanceof SyntaxError) return false;
    throw error;
  }
}

// Stryker checks test bodies, but a helper or an imported constant can change what the same test exercises.
// Keep one resumable report per workspace, separate from the final report that decides the gate.
function incrementalFile(state: string, root: string, workspace: string, files: readonly string[]): string {
  const id = createHash("sha256").update(workspace).digest("hex");
  const report = path.join(state, `incremental-${id}.json`);
  const key = `${report}.key`;
  const environment = Object.entries(childEnvironment(root)).sort(([a], [b]) => a.localeCompare(b));
  const fingerprint = createHash("sha256")
    .update(JSON.stringify([snapshotTree(root), process.version, environment, files]))
    .digest("hex");
  if (!fs.existsSync(key) || fs.readFileSync(key, "utf8") !== fingerprint || (fs.existsSync(report) && !readableReport(report))) {
    fs.rmSync(report, { force: true });
    fs.writeFileSync(key, fingerprint);
  }
  return report;
}

// Any change to the tree starts a fresh run, so after a commit every mutant runs again and must fit in one step. On an
// Electron app of 9,500 mutants that took 49 minutes, over the 20 minutes the tests get.
const MUTATION_TIMEOUT_MS = 3_600_000;

/**
 * Above this many mutants a run leaves out the static ones, in code that runs only while its file loads. Each of those
 * runs every related test again, so a large change would not finish in the step's hour.
 */
const STATIC_LIMIT = 1000;

const stryker = {
  /**
   * Stryker on the given workspace-relative files, with its config, report and sandbox in the state dir. Below the
   * threshold every surviving mutant is a finding; at or above it the run passes and `onPass` receives the survivors.
   */
  changed: (
    root: string,
    workspacePath: string,
    { files, ignoreStatic }: { files: readonly string[]; ignoreStatic: boolean },
    onPass: (survived: Finding[]) => void,
  ): ToolStep => {
    const dir = path.join(root, workspacePath);
    // Vitest finds no test related to a mutated file when the sandbox path passes through a symlink, as /var does on macOS.
    const state = path.join(fs.realpathSync(stateDir(dir)), NAME);
    const reportFile = path.join(state, "mutation.json");
    const configFile = path.join(state, "stryker.config.json");
    fs.mkdirSync(state, { recursive: true });
    fs.rmSync(reportFile, { force: true });
    const config = {
      testRunner: "vitest",
      // Each worker loads a separate Vitest instance. Keep small hosts out of swap.
      concurrency: os.totalmem() <= 16 * 1024 ** 3 ? Math.min(3, os.availableParallelism()) : undefined,
      plugins: ["@stryker-mutator/vitest-runner"],
      mutate: files,
      ignoreStatic,
      incremental: true,
      incrementalFile: incrementalFile(state, root, workspacePath, files),
      // Stryker walks the filesystem independently of Git. Packaged macOS apps contain directory links that copyFile cannot copy.
      ignorePatterns: [
        "**/.superpowers",
        "**/.env.local",
        "**/.env.*.local",
        "dist/**/*.app",
        "dist/*.dmg",
        "dist/*-setup.exe",
        "dist/win-unpacked",
        "dist/win-*-unpacked",
      ],
      reporters: ["json", "clear-text"],
      jsonReporter: { fileName: reportFile },
      tempDirName: sandboxParent(state, root, workspacePath),
      // A file outside the project turns off Stryker's rewrite of tsconfig paths: it assumes a sandbox two folders below
      // the workspace, which the mirror is not, and it loads TypeScript's JavaScript API, which TypeScript 7 lacks.
      tsconfigFile: path.join(state, "none.json"),
      // Vitest runs the instrumented baseline on one worker. A large Electron suite can take over five minutes.
      dryRunTimeoutMinutes: 10,
      thresholds: { high: THRESHOLD, low: 60, break: THRESHOLD },
      allowEmpty: true,
      allowConsoleColors: false,
    };
    fs.writeFileSync(configFile, `${JSON.stringify(config, null, 2)}\n`);
    return {
      name: NAME,
      command: [bin(dir, NAME), "run", configFile],
      timeoutMs: MUTATION_TIMEOUT_MS,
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
 * the remote default branch and HEAD. A checkout without that merge base skips it, and a workspace with changed domain
 * files but without Stryker fails it; a shape without domain files has no step.
 */
export async function mutationStep(
  root: string,
  { dir, workspace }: WorkspaceTools,
  note: (line: string) => void,
): Promise<(ToolStep | SkippedStep | FailedStep)[]> {
  const domain = shapeOf(workspace.shape, sourceRootOf(workspace)).content.domainFile;
  if (domain === undefined) return [];
  if (workspace.test !== undefined) return [{ name: NAME, skipped: "own test script" }];
  const changed = changedSinceMergeBase(root, workspace.path, "mutation")?.filter((file) => domain.test(file) && !TEST_FILE.test(file));
  if (changed === undefined) return [{ name: NAME, skipped: "no merge base" }];
  if (changed.length === 0) return [{ name: NAME, skipped: "no changed domain files" }];
  if (bin(dir, NAME, root) === undefined) {
    const command = toolInstall(root, workspace, ["@stryker-mutator/core", "@stryker-mutator/vitest-runner"]);
    const message = `Stryker is not installed, so the changed domain files were not mutation tested. Install it: \`${command}\`. Its Vitest runner works with Vitest 2 and newer.`;
    return [{ name: NAME, finding: { rule: `${NAME}-failed`, file: path.posix.join(workspace.path, "package.json"), message } }];
  }
  const counted = await withMutants(dir, changed);
  if (counted?.mutants === 0) return [{ name: NAME, skipped: "no mutants in changed domain files" }];
  const name = workspace.path === "" ? NAME : `${NAME} (${workspace.path})`;
  const ignoreStatic = counted !== undefined && counted.mutants > STATIC_LIMIT;
  if (ignoreStatic) {
    note(
      `${name}: ${String(counted.mutants)} mutants, more than ${String(STATIC_LIMIT)}, so the ones in code that runs only while its file loads, such as a constant, were not tested.`,
    );
  }
  return [
    stryker.changed(root, workspace.path, { files: counted?.files ?? changed, ignoreStatic }, (survived) =>
      note(
        `${name}: ${String(survived.length)} surviving mutant${survived.length === 1 ? "" : "s"}, at or above ${String(THRESHOLD)} % killed:\n${formatFindings(survived.map((finding) => ({ ...finding, file: path.posix.join(workspace.path, finding.file) })))}`,
      ),
    ),
  ];
}
