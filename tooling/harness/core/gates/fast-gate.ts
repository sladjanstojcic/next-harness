import fs from "node:fs";
import path from "node:path";
import { auditChanged } from "../audit/audit.ts";
import { formatFindings, type Finding } from "../audit/finding.ts";
import { dropUnownedHarnessFindings, harnessLinted, readLegacy } from "../classes.ts";
import { isInside, realPath } from "../hooks/shell.ts";
import { isVendoredIn, resolveHarness, type Harness } from "../path-check.ts";
import { isIgnored } from "../state/git-ignore.ts";
import { workspaceTools } from "../../tools/index.ts";
import { placeStep } from "../../tools/tool-set.ts";
import type { GateResult } from "./gate-result.ts";
import { runTool, type ToolStep } from "./run-tool.ts";

export function selectedPaths(root: string, paths: string[], harness: Harness): string[] {
  const selected = new Set<string>();
  for (const file of paths) {
    const absolute = path.resolve(root, file);
    if (!fs.existsSync(absolute)) continue;
    const target = realPath(absolute);
    if (!isInside(root, target) || !fs.statSync(target).isFile()) continue;
    const relative = path.relative(root, target).split(path.sep).join("/");
    const lexical = path.relative(root, absolute).split(path.sep).join("/");
    const vendored = isVendoredIn(harness, relative) || isVendoredIn(harness, lexical);
    if (!vendored && !isIgnored(root, relative) && (!isInside(root, absolute) || !isIgnored(root, lexical))) selected.add(relative);
  }
  return [...selected].sort();
}

/** Runs a step in its workspace folder; a binary found nowhere up to the git root is a finding, or nothing for an optional step. */
export async function runInWorkspace(root: string, workspacePath: string, step: ToolStep, optional = false): Promise<Finding[]> {
  const placed = placeStep(root, workspacePath, step);
  if ("finding" in placed) return optional ? [] : [placed.finding];
  return runTool(root, placed);
}

/**
 * Rules the Done gate and CI judge but the check after a write leaves alone: an edit in several steps passes through an
 * import before its use, and a file grows past the limit before the agent can see how to split it.
 */
const END_OF_TURN_RULES: ReadonlySet<string> = new Set(["@typescript-eslint/no-unused-vars", "no-unused-vars", "max-lines"]);

/**
 * `budgetMs` bounds all tool steps together: each one gets the time left as its timeout, an overrun is a `*-failed`
 * finding, and no step starts once the budget is spent.
 */
export async function fastGate(root: string, paths: string[], budgetMs?: number): Promise<GateResult> {
  const deadline = budgetMs === undefined ? undefined : Date.now() + budgetMs;
  const directory = realPath(path.resolve(root));
  const run = async (workspacePath: string, step: ToolStep): Promise<Finding[]> => {
    if (deadline === undefined) return runInWorkspace(directory, workspacePath, step);
    const left = deadline - Date.now();
    return left <= 0 ? [] : runInWorkspace(directory, workspacePath, { ...step, timeoutMs: left });
  };
  const harness = resolveHarness(directory);
  const files = selectedPaths(directory, paths, harness);
  const findings: Finding[] = [];
  if (files.length > 0) {
    const legacy = readLegacy(directory, harness.config);
    for (const { workspace, tools, dir, files: local } of workspaceTools(directory, harness.workspaces, files)) {
      findings.push(...(await run(workspace.path, tools.format.write(dir, local))));
      const sources = local.filter((file) => /\.tsx?$/.test(file));
      if (sources.length > 0) findings.push(...(await run(workspace.path, tools.lint.files(dir, sources, true))));
      const owned = harnessLinted(harness, legacy, workspace.path, sources);
      if (tools.lint.owned !== undefined && owned.length > 0) findings.push(...(await run(workspace.path, tools.lint.owned(dir, owned))));
    }
    findings.push(...auditChanged(directory, files));
  }
  const scoped = dropUnownedHarnessFindings(directory, findings).filter(
    (finding) => (finding.file === "" || files.includes(finding.file)) && !END_OF_TURN_RULES.has(finding.rule),
  );
  return { passed: scoped.length === 0, findings: scoped, preExisting: [], report: formatFindings(scoped) };
}
