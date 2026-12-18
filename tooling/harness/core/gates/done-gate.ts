import fs from "node:fs";
import path from "node:path";
import { stripVTControlCharacters } from "node:util";
import { audit } from "../audit/audit.ts";
import { isFolderSource } from "../audit/path-rules.ts";
import { splitJudged } from "../audit/split-by-count.ts";
import { formatFindings, type Finding } from "../audit/finding.ts";
import { analysisOf, CONFIG_FILE } from "../../config.ts";
import { ALWAYS_BLOCKS, classify, HARNESS_RULES, legacyInvalidFindings, harnessLinted, readLegacy, type PathClass } from "../classes.ts";
import { realPath } from "../hooks/shell.ts";
import { kitRegisterFindings } from "../kit/kit-register.ts";
import { legacyAppendFindings } from "../legacy.ts";
import { lintConfigFindings } from "../hooks/lint-config-guard.ts";
import { type Applied, migrationFindings, taskApplied } from "../hooks/migration-guard.ts";
import { lockFindings } from "../lock.ts";
import { resolveHarness, type Harness } from "../path-check.ts";
import { git } from "../state/applied-refs.ts";
import { withGateLock } from "../state/run-lock.ts";
import { stateDir } from "../state/state-file.ts";
import { depcruise, jscpd } from "../../tools/analysis.ts";
import { ALL_TOOL_CONFIG_NAMES } from "../../shapes/tool-config-names.ts";
import { toolWorkspaces, workspaceTools, type WorkspaceTools } from "../../tools/index.ts";
import { testScript } from "../../tools/test-script.ts";
import { vitestLists } from "../../tools/analysis/vitest-list.ts";
import { relativePath } from "../../tools/tool-set.ts";
import { typecheckProjects } from "../../tools/typescript.ts";
import { knipStep, lacksSources, LISTED_PER_STEP, skippedLine, skippedTest, summarizePreExisting } from "./ci-steps.ts";
import { runInWorkspace, selectedPaths } from "./fast-gate.ts";
import type { GateResult } from "./gate-result.ts";
import { onAppliedMigration } from "./judged-findings.ts";
import type { ToolStep } from "./run-tool.ts";

// Tool failure output (notably Vitest) can contain timings; they must not reset identical-failure detection.
function stableReport(report: string): string {
  return stripVTControlCharacters(report)
    .replace(/\b\d{1,2}:\d{2}:\d{2}\b/g, "<time>")
    .replace(/\b\d+(?:\.\d+)?\s*(?:ms|s|seconds|milliseconds)\b/g, "<duration>");
}

/**
 * A workspace's effective lint config can change with a tool config in its folder or any folder above it (ESLint looks
 * upward for one), with its package.json, or with the harness config.
 */
function presetInputChanged(changed: ReadonlySet<string>, workspacePath: string): boolean {
  if (changed.has(CONFIG_FILE) || changed.has(workspacePath === "" ? "package.json" : `${workspacePath}/package.json`)) return true;
  const parts = workspacePath === "" ? [] : workspacePath.split("/");
  const folders = parts.map((_, index) => parts.slice(0, index + 1).join("/"));
  return ["", ...folders].some((folder) => ALL_TOOL_CONFIG_NAMES.some((name) => changed.has(folder === "" ? name : `${folder}/${name}`)));
}

/**
 * `applied` holds the task's pinned migration versions; without it, migrations are judged against the refs now, else HEAD.
 * `start` is the tree the turn started from; without it, a folder's membership is judged against HEAD.
 */
export async function doneGate(root: string, changed: string[], applied?: Applied, start = "HEAD"): Promise<GateResult> {
  const directory = realPath(path.resolve(root));
  if (changed.length === 0) {
    // A git-ignored lint config changes no tracked path, yet the linters read it.
    const findings = fs.existsSync(path.join(directory, CONFIG_FILE)) ? lintConfigFindings(directory, resolveHarness(directory)) : [];
    return { passed: findings.length === 0, findings, preExisting: [], report: stableReport(formatFindings(findings)) };
  }
  // Type generation and incremental tsc write shared files; parallel agents in one checkout take turns.
  return withGateLock(directory, () => runDoneGate(directory, changed, applied, start));
}

async function runDoneGate(directory: string, changed: string[], applied: Applied | undefined, start: string): Promise<GateResult> {
  const changedPaths = new Set(changed.map((file) => relativePath(directory, file)));
  const harness = resolveHarness(directory);
  const legacy = readLegacy(directory, harness.config);
  const groups = workspaceTools(directory, harness.workspaces, [...changedPaths]);
  const affected = new Set(changedPaths);
  const all: Finding[] = [];
  const taskMigrations = (): Applied => applied ?? taskApplied(directory, null);
  const run = async (workspacePath: string, step: ToolStep, optional = false): Promise<void> => {
    all.push(...(await runInWorkspace(directory, workspacePath, step, optional)));
  };
  const gate: GateRun = { directory, harness, legacy, groups, run, skipped: [] };
  await checkPhase(gate, changed, changedPaths);
  all.push(
    ...audit(directory),
    ...lockFindings(directory, changedPaths, harness.config),
    ...migrationFindings(directory, harness, changedPaths, taskMigrations),
    ...lintConfigFindings(directory, harness),
    ...legacyAppendFindings(directory, harness.config),
    ...legacyInvalidFindings(directory, harness.config),
    ...kitRegisterFindings(directory, harness),
  );
  await analysisPhase(gate, affected);
  await testPhase(gate);
  return verdictOf(gate, all, affected, membershipChanges(directory, harness, changedPaths, start), onAppliedMigration(directory, harness, taskMigrations));
}

/** The turn's source files the split rules count that joined or left their folder: on disk but not in the start tree, or in it but gone. */
function membershipChanges(directory: string, harness: Harness, changedPaths: ReadonlySet<string>, start: string): string[] {
  const sources = [...changedPaths].filter((file) => isFolderSource(file) && splitJudged(harness, file));
  if (sources.length === 0) return [];
  const listed = git(directory, ["--literal-pathspecs", "ls-tree", "-r", "--name-only", "-z", start, "--", ...sources]) ?? "";
  const committed = new Set(listed.split("\0"));
  return sources.filter((file) => fs.existsSync(path.join(directory, file)) !== committed.has(file));
}

interface GateRun {
  directory: string;
  harness: Harness;
  legacy: ReadonlySet<string>;
  groups: WorkspaceTools[];
  run: (workspacePath: string, step: ToolStep, optional?: boolean) => Promise<void>;
  skipped: string[];
}

async function checkPhase({ directory, harness, legacy, groups, run }: GateRun, changed: string[], changedPaths: ReadonlySet<string>): Promise<void> {
  const sources = selectedPaths(directory, changed, harness).filter((file) => /\.tsx?$/.test(file));
  const sourceGroups = workspaceTools(directory, harness.workspaces, sources);
  for (const { workspace, tools, dir } of groups) {
    for (const step of tools.typecheck.incremental(dir, workspace.next, typecheckProjects(dir, workspace))) await run(workspace.path, step);
    const files = sourceGroups.find((group) => group.workspace === workspace)?.files ?? [];
    if (files.length > 0) await run(workspace.path, tools.lint.files(dir, files, false));
    const owned = harnessLinted(harness, legacy, workspace.path, files);
    if (tools.lint.owned !== undefined && owned.length > 0) await run(workspace.path, tools.lint.owned(dir, owned));
  }
  for (const { workspace, tools, dir } of toolWorkspaces(directory, harness.workspaces)) {
    if (tools.lint.preset !== undefined && presetInputChanged(changedPaths, workspace.path)) await run(workspace.path, tools.lint.preset(dir, workspace));
  }
}

/** Dependency rules, which add the files that import a changed one to `affected`, unused code and duplicates. */
async function analysisPhase({ directory, harness, groups, run, skipped }: GateRun, affected: Set<string>): Promise<void> {
  for (const group of groups) {
    const { workspace, dir, files } = group;
    const analysis = new Set(analysisOf(harness.config, workspace));
    if (lacksSources(harness, dir, workspace)) {
      for (const name of ["depcruise", "jscpd"] as const) if (analysis.delete(name)) skipped.push(skippedLine(name, workspace.path, "no src/"));
    }
    if (analysis.has("depcruise"))
      await run(
        workspace.path,
        depcruise.report(dir, workspace, new Set(files), (result) => {
          for (const file of result) affected.add(path.posix.join(workspace.path, file));
        }),
      );
    if (analysis.has("knip")) await run(workspace.path, knipStep(directory, group, true));
    if (analysis.has("jscpd")) {
      const output = fs.mkdtempSync(path.join(stateDir(directory), "jscpd-"));
      try {
        await run(workspace.path, jscpd.report(dir, output, workspace));
      } finally {
        fs.rmSync(output, { recursive: true, force: true });
      }
    }
  }
}

async function testPhase({ directory, harness, groups, run, skipped }: GateRun): Promise<void> {
  const lists = vitestLists(directory, harness);
  // A workspace's own test script has no notion of related tests: it runs whole.
  for (const { workspace, tools, dir, files } of groups) {
    const noTests = skippedTest(workspace);
    if (noTests !== undefined) skipped.push(skippedLine(noTests.name, workspace.path, noTests.skipped));
    else await run(workspace.path, workspace.test === undefined ? tools.test.related(dir, files) : testScript(directory, dir, workspace.test), true);
    for (const list of lists.get(workspace.path) ?? []) await run(workspace.path, list, true);
  }
}

function verdictOf(
  { harness, legacy, skipped }: GateRun,
  all: Finding[],
  blockingPaths: ReadonlySet<string>,
  moved: readonly string[],
  migration: (finding: Finding) => boolean,
): GateResult {
  const isHarnessRule = (finding: Finding): boolean => HARNESS_RULES.has(finding.rule);
  const classOf = (finding: Finding): PathClass => classify(finding.file, harness, legacy);
  // A source file added, deleted or moved leaves a split finding on a file the turn did not touch; a test edit does not.
  const changedIn = (folder: string): boolean => moved.some((file) => file.startsWith(`${folder}/`));
  const ours = (finding: Finding): boolean => blockingPaths.has(finding.file) || finding.folders?.some(changedIn) === true;
  const blocks = (finding: Finding): boolean =>
    ALWAYS_BLOCKS(finding) || (ours(finding) && !migration(finding) && (!isHarnessRule(finding) || classOf(finding) === "owned"));
  const findings = all.filter(blocks);
  // Upstream tool findings outside this turn's files are the kit's, not the agent's: dropped rather than reported.
  const preExisting = all.filter((finding) => !blocks(finding) && (isHarnessRule(finding) || classOf(finding) !== "upstream"));
  const outside = (found: Finding[]): string => {
    if (harness.config.legacy === undefined) {
      if (found.length <= LISTED_PER_STEP) return formatFindings(found);
      return summarizePreExisting(
        Map.groupBy(found, (finding) => finding.rule),
        1,
      );
    }
    return summarizePreExisting(
      new Map([
        ["harness rules", found.filter(isHarnessRule)],
        ["tools", found.filter((finding) => !isHarnessRule(finding))],
      ]),
    );
  };
  const report = [
    stableReport(formatFindings(findings)),
    preExisting.length > 0 ? `Outside this turn's files (not blocking):\n${stableReport(outside(preExisting))}` : "",
    skipped.join("\n"),
  ]
    .filter(Boolean)
    .join("\n\n");
  return { passed: findings.length === 0, findings, preExisting, report };
}
