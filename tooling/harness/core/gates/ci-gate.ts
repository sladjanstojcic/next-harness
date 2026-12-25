import fs from "node:fs";
import path from "node:path";
import { buildsNext, workspaceOf } from "../../config.ts";
import { audit } from "../audit/audit.ts";
import { formatFindings, type Finding } from "../audit/finding.ts";
import { ALWAYS_BLOCKS, harnessLinted, PRE_EXISTING_HEADING, readLegacy, splitLegacy } from "../classes.ts";
import { untouchedLegacy } from "../legacy.ts";
import { listFiles } from "../audit/list-files.ts";
import { lintConfigFindings } from "../hooks/lint-config-guard.ts";
import { type Applied, appliedUnknown, holdsAppliedMigrations, remoteApplied } from "../hooks/migration-guard.ts";
import { resolveHarness, type Harness } from "../path-check.ts";
import { E2E_TESTS } from "../../presets/e2e.ts";
import { repeatFailed } from "../state/e2e-failed.ts";
import { holdsIgnored } from "../state/git-ignore.ts";
import { withGateLock } from "../state/run-lock.ts";
import { stateDir } from "../state/state-file.ts";
import { build, electronBuild, playwright, viteBuild } from "../../tools/analysis.ts";
import { coverageStep } from "../../tools/analysis/coverage.ts";
import { mutationStep } from "../../tools/analysis/stryker.ts";
import { vitestLists } from "../../tools/analysis/vitest-list.ts";
import { toolWorkspaces, workspaceTools, type WorkspaceTools } from "../../tools/index.ts";
import { placeStep } from "../../tools/tool-set.ts";
import { startE2eDatabase, type E2eDatabase } from "./e2e-database.ts";
import { analysisSteps, checkSteps, productionKnip, skippedLine, summarizePreExisting, testStep } from "./ci-steps.ts";
import { runInWorkspace } from "./fast-gate.ts";
import type { GateResult } from "./gate-result.ts";
import { onAppliedMigration } from "./judged-findings.ts";
import { runTool, type FailedStep, type SkippedStep, type ToolStep } from "./run-tool.ts";

const APPLIED_HEADING = "Pre-existing in applied migrations (not blocking):";

/** Longer than a full CI run, builds and browser tests included: a waiting gate never takes the lock over from one. */
const CI_HOLD_MS = 3_600_000;

/** How often a running step says it is still running. */
const HEARTBEAT_MS = 60_000;

/** Receives one line as each step ends or is skipped, and each minute a step runs, while the report waits for the end. */
export type Progress = (line: string) => void;

export function elapsed(ms: number): string {
  return ms < 60_000 ? `${String(Math.round(ms / 1000))} s` : `${String(Math.floor(ms / 60_000))} min`;
}

export async function ciGate(root: string, progress: Progress = () => {}): Promise<GateResult> {
  const directory = path.resolve(root);
  // Two pushes from one checkout share .next, the type files and the browser test port: they take turns, as the Done gate does.
  return withGateLock(directory, () => lockedCiGate(directory, progress), { holdMs: CI_HOLD_MS });
}

async function lockedCiGate(directory: string, progress: Progress): Promise<GateResult> {
  const harness = resolveHarness(directory);
  // A legacy list makes CI judge tool findings file by file; without one every step is judged by its exit code, as before.
  if (harness.config.legacy === undefined) return runCiGate(directory, harness, false, "", progress);
  const output = fs.mkdtempSync(path.join(stateDir(directory), "jscpd-"));
  try {
    return await runCiGate(directory, harness, true, output, progress);
  } finally {
    fs.rmSync(output, { recursive: true, force: true });
  }
}

async function runCiGate(directory: string, harness: Harness, ratchet: boolean, output: string, progress: Progress): Promise<GateResult> {
  const legacy = readLegacy(directory, harness.config);
  const base = ratchet ? untouchedLegacy(directory, legacy) : { files: new Set<string>(), findings: [] };
  const ci = ciRun(directory, harness, base.files, progress);
  const { findings, reports, old, migrations, record, run, skip } = ci;
  if (base.findings.length > 0) await record("legacy-base", () => base.findings);
  const groups = toolWorkspaces(directory, harness.workspaces);
  await checkPhase(ci, groups, legacy, ratchet);
  await record("audit", () => {
    const split = splitLegacy(directory, audit(directory));
    if (split.preExisting.length > 0) old.set("audit", split.preExisting);
    return [...split.blocking, ...lintConfigFindings(directory, harness)];
  });
  for (const group of groups) {
    await run(group.workspace.path, [...analysisSteps(directory, harness, group, ratchet, output), ...productionKnip(directory, harness, group)]);
  }
  for (const group of groups) await run(group.workspace.path, [testStep(directory, group)], true);
  for (const group of groups) await run(group.workspace.path, await mutationStep(directory, group, skip));
  for (const group of groups) await run(group.workspace.path, coverageStep(directory, group, ci.lists.get(group.workspace.path)?.[0]?.included));
  await nextBuildPhase(ci, groups);
  for (const { workspace, dir } of groups) {
    if (workspace.shape === "electron-vite") await run(workspace.path, [electronBuild(dir)]);
    if (workspace.shape === "vite-spa") await run(workspace.path, [viteBuild(dir)]);
  }
  const preExisting = [...old.values(), ...migrations.values()].flat();
  if (old.size > 0) reports.push(PRE_EXISTING_HEADING, summarizePreExisting(old));
  if (migrations.size > 0) reports.push(APPLIED_HEADING, summarizePreExisting(migrations));
  return { passed: findings.length === 0, findings, preExisting, report: reports.join("\n") };
}

interface CiRun {
  lists: ReturnType<typeof vitestLists>;
  directory: string;
  harness: Harness;
  findings: Finding[];
  reports: string[];
  old: Map<string, Finding[]>;
  migrations: Map<string, Finding[]>;
  applied: () => Applied;
  record: (name: string, check: () => Finding[] | Promise<Finding[]>, workspacePath?: string) => Promise<void>;
  skip: (line: string) => void;
  run: (workspacePath: string, steps: (ToolStep | SkippedStep | FailedStep)[], optional?: boolean) => Promise<void>;
}

/** The shape's advice when every finding (or the step's workspace) has one shape; none when they span shapes. */
function shapeAdvice(harness: Harness, result: Finding[], workspacePath: string | undefined): string[] {
  const files = result.map((finding) => finding.file).filter((file) => file !== "");
  let entries: (Harness["workspaces"][number] | undefined)[] = harness.workspaces;
  if (workspacePath !== undefined) entries = harness.workspaces.filter((entry) => entry.path === workspacePath);
  else if (files.length > 0) entries = files.map((file) => workspaceOf(harness.workspaces, file)?.entry);
  const texts = new Set(entries.map((entry) => entry?.shapeImpl.ciAdvice));
  const [text] = texts;
  return texts.size === 1 && text !== undefined ? [text] : [];
}

function ciRun(directory: string, harness: Harness, untouched: ReadonlySet<string>, progress: Progress): CiRun {
  let pinned: Applied | undefined;
  const applied = (): Applied => (pinned ??= remoteApplied(directory));
  const migration = onAppliedMigration(directory, harness, applied);
  const ci: CiRun = {
    lists: vitestLists(directory, harness),
    directory,
    harness,
    findings: [],
    reports: [],
    old: new Map(),
    migrations: new Map(),
    applied,
    record: async (name, check, workspacePath) => {
      let result: Finding[];
      const started = Date.now();
      const heartbeat = setInterval(() => progress(`${name}: running, ${elapsed(Date.now() - started)}`), HEARTBEAT_MS);
      try {
        result = await check();
      } catch (error) {
        result = [{ rule: `${name}-failed`, file: "", message: error instanceof Error ? error.message : String(error) }];
      } finally {
        clearInterval(heartbeat);
      }
      // The ratchet: a tool finding on a legacy file nobody touched is old debt, reported once at the end.
      const tolerated = result.filter((finding) => untouched.has(finding.file) && !ALWAYS_BLOCKS(finding));
      if (tolerated.length > 0) {
        ci.old.set(name, [...(ci.old.get(name) ?? []), ...tolerated]);
        result = result.filter((finding) => !tolerated.includes(finding));
      }
      const forgiven = result.filter(migration);
      if (forgiven.length > 0) {
        ci.migrations.set(name, [...(ci.migrations.get(name) ?? []), ...forgiven]);
        result = result.filter((finding) => !forgiven.includes(finding));
      }
      ci.findings.push(...result);
      ci.reports.push(`${name}: ${result.length === 0 ? "passed" : "failed"}`);
      progress(`${name}: ${result.length === 0 ? "passed" : "failed"} (${elapsed(Date.now() - started)})`);
      if (result.length > 0) ci.reports.push(formatFindings(result), ...shapeAdvice(harness, result, workspacePath));
    },
    skip: (line) => {
      ci.reports.push(line);
      progress(line);
    },
    run: async (workspacePath, steps, optional = false) => {
      for (const step of steps) {
        if ("skipped" in step) {
          ci.skip(skippedLine(step.name, workspacePath, step.skipped));
          continue;
        }
        const placed = "finding" in step ? step : placeStep(directory, workspacePath, step);
        const name = workspacePath === "" ? step.name : `${step.name} (${workspacePath})`;
        if ("finding" in placed) {
          if (step.name === "vitest") ci.lists.delete(workspacePath);
          if (optional) ci.skip(`${name}: skipped`);
          else await ci.record(name, () => [placed.finding], workspacePath);
          continue;
        }
        const check = async (): Promise<Finding[]> => {
          const result = await runTool(directory, placed);
          const lists = step.name === "vitest" ? ci.lists.get(workspacePath) : undefined;
          for (const list of lists ?? []) result.push(...(await runInWorkspace(directory, workspacePath, list)));
          return result;
        };
        await ci.record(name, check, workspacePath);
      }
    },
  };
  return ci;
}

async function checkPhase(
  { directory, harness, reports, applied, run }: CiRun,
  groups: WorkspaceTools[],
  legacy: ReadonlySet<string>,
  ratchet: boolean,
): Promise<void> {
  const ownedLint = groups.some(({ tools }) => tools.lint.owned !== undefined);
  const sources = ownedLint
    ? workspaceTools(
        directory,
        harness.workspaces,
        listFiles(directory).filter((file) => /\.tsx?$/.test(file)),
      )
    : [];
  for (const group of groups) {
    const { workspace, tools, dir } = group;
    const owned = harnessLinted(harness, legacy, workspace.path, sources.find((found) => found.workspace === workspace)?.files ?? []);
    // A tool in a nested folder reads no ignore file above it; with git-ignored files there it is judged file by file.
    const nestedIgnored = workspace.path !== "" && holdsIgnored(directory, workspace.path);
    // An applied migration's finding is forgiven file by file, which an exit code cannot do.
    const perFile = ratchet || nestedIgnored || holdsAppliedMigrations(directory, harness, workspace.path, applied);
    const { format, lint } = checkSteps(group, perFile);
    const { types } = checkSteps(group, ratchet);
    // Typed lint reads Next's generated route types (PageProps, RouteContext), which a fresh clone lacks until typegen runs.
    const generated = types.filter((step) => step.name !== "tsc");
    const unknown = appliedUnknown(harness, workspace.path, applied);
    if (unknown !== undefined) reports.push(unknown);
    await run(workspace.path, [
      format,
      ...generated,
      lint,
      ...(tools.lint.owned === undefined || owned.length === 0 ? [] : [tools.lint.owned(dir, owned)]),
      ...(tools.lint.preset === undefined ? [] : [tools.lint.preset(dir, workspace)]),
      ...types.filter((step) => !generated.includes(step)),
    ]);
  }
}

async function nextBuildPhase({ directory, harness, record, run, skip }: CiRun, groups: WorkspaceTools[]): Promise<void> {
  for (const { workspace, dir } of groups.filter((group) => buildsNext(group.workspace))) {
    const tested = fs.globSync(E2E_TESTS, { cwd: dir }).length > 0;
    let database: E2eDatabase | undefined;
    if (tested && harness.config.e2eDatabase !== undefined) {
      try {
        database = await startE2eDatabase(directory, harness.config.e2eDatabase);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await record(workspace.path === "" ? "e2e-database" : `e2e-database (${workspace.path})`, () => [{ rule: "e2e-database-failed", file: "", message }]);
        continue;
      }
    }
    // The build reads the same database as the browser tests, since a prerendered page holds its data.
    const tests = (only = {}): ToolStep => ({ ...playwright(dir, harness.config.e2eMinutes), env: { ...database?.env, ...only } });
    try {
      await run(workspace.path, [{ ...build(dir), env: { ...database?.env } }]);
      if (tested) await repeatFailed(directory, { path: workspace.path, dir }, skip, (only) => run(workspace.path, [tests(only)]));
      else skip(`${workspace.path === "" ? "playwright" : `playwright (${workspace.path})`}: skipped`);
    } finally {
      await database?.stop();
    }
  }
}
