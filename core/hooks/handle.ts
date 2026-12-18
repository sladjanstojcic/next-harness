import { formatFindings, type Finding } from "../audit/finding.ts";
import { legacyInvalidFindings } from "../classes.ts";
import { kitAskReason } from "../kit/kit-code.ts";
import { kitShellFindings } from "../kit/kit-shell.ts";
import type { GateResult } from "../gates/gate-result.ts";
import { decideStop, shellState, startTask, taskState, type ShellState } from "../gates/repair-budget.ts";
import { workingPaths } from "../gates/recover-task.ts";
import { shellLockFindings } from "../lock.ts";
import { resolveHarness } from "../path-check.ts";
import { git } from "../state/applied-refs.ts";
import { changedSince, snapshotTree } from "../state/snapshot.ts";
import { readState, sessionFile, writeState } from "../state/state-file.ts";
import { readTouched, recordTouched } from "../state/touched.ts";
import type { HookEvent } from "./event.ts";
import { checkGuards } from "./guards.ts";
import { lintConfigFindings } from "./lint-config-guard.ts";
import { migrationFindings, taskApplied } from "./migration-guard.ts";
import type { Outcome } from "./respond.ts";

function preTool(event: HookEvent, root: string): Outcome {
  const denial = checkGuards(event, root);
  if (denial) return { kind: "deny", reason: denial.reason, guard: denial.guard };
  if (event.toolName !== "Bash" && event.paths.length > 0) {
    const reason = kitAskReason(resolveHarness(root), event.paths);
    if (reason !== undefined) return { kind: "ask", reason, guard: "kit-code" };
  }
  if (event.toolName === "Bash") {
    const task = readState(root, sessionFile("task", event.sessionId), taskState);
    writeState(root, sessionFile("shell", event.sessionId), {
      tree: snapshotTree(root),
      head: git(root, ["rev-parse", "--verify", "-q", "HEAD^{commit}"]),
      tips: [...new Set((git(root, ["for-each-ref", "--format=%(objectname)"]) ?? "").split("\n").filter(Boolean))],
      task,
    } satisfies ShellState);
  }
  return { kind: "allow" };
}

// Under the 90 s PostToolUse limit init writes: a slow tool ends as a finding beside the lock finding, not as a killed hook.
const SHELL_GATE_MS = 60_000;

/** The changed paths the tools check: not locked ones, which the lock finding covers, and not those equal to HEAD again. */
function checkedPaths(root: string, changed: string[], locked: string[]): string[] {
  // A lock finding may name a whole folder: more than three locked files collapse into one finding.
  const candidates = changed.filter((file) => !locked.some((lock) => file === lock || file.startsWith(`${lock}/`)));
  if (candidates.length === 0) return [];
  // A checkout, pull or merge rewrites many files that end equal to HEAD; only those still differing are checked.
  const differing = new Set(workingPaths(root, git(root, ["rev-parse", "--verify", "-q", "HEAD^{commit}"])));
  return candidates.filter((file) => differing.has(file));
}

async function postShell(event: HookEvent, root: string): Promise<Outcome> {
  const shell = readState(root, sessionFile("shell", event.sessionId), shellState);
  if (!shell) return { kind: "allow" };
  const changed = changedSince(root, shell.tree);
  recordTouched(root, event.sessionId, changed);
  const harness = resolveHarness(root);
  const { config } = harness;
  const before = shell.head === null ? undefined : { head: shell.head, tips: shell.tips };
  const lock = shellLockFindings(root, changed, config, before);
  const findings: Finding[] = [
    ...lock,
    ...kitShellFindings(root, harness, changed, before),
    ...migrationFindings(root, harness, changed, () => taskApplied(root, shell.task)),
    ...lintConfigFindings(root, harness),
    ...legacyInvalidFindings(root, config),
  ];
  const paths = checkedPaths(
    root,
    changed,
    lock.map(({ file }) => file),
  );
  try {
    if (paths.length > 0) {
      const { fastGate } = await import("../gates/fast-gate.ts");
      findings.push(...(await fastGate(root, paths, SHELL_GATE_MS)).findings);
    }
  } catch (error) {
    findings.push({ rule: "audit-failed", file: "", message: error instanceof Error ? error.message : String(error) });
  }
  return findings.length === 0 ? { kind: "allow" } : { kind: "block", reason: formatFindings(findings), findings };
}

async function stop(event: HookEvent, root: string): Promise<Outcome> {
  const task = sessionFile("task", event.sessionId);
  const { doneGate } = await import("../gates/done-gate.ts");
  const own = readState(root, task, taskState);
  // A destroyed task file falls back to the copy the last shell command took: same baseline, pins and budget. The copy
  // is judged unfiltered, because the touched list may lack the destroying command's own changes.
  let state = own ?? readState(root, sessionFile("shell", event.sessionId), shellState)?.task ?? null;
  let result: GateResult;
  if (state) {
    const changed = changedSince(root, state.tree);
    const touched = readTouched(root, event.sessionId);
    result = await doneGate(root, own ? changed.filter((file) => touched.has(file)) : changed, taskApplied(root, state), state.tree);
  } else {
    // No task and no copy: the turn is still judged, over everything that differs from HEAD or its upstream.
    const { recoveryScope } = await import("../gates/recover-task.ts");
    const scope = recoveryScope(root);
    const recovered = scope.changed.length === 0 ? null : await doneGate(root, scope.changed, scope.applied);
    startTask(root, event.sessionId);
    state = readState(root, task, taskState);
    if (recovered === null || state === null) return { kind: "allow" };
    result = recovered;
  }
  const { verdict, next } = decideStop(state, result);
  writeState(root, task, next);
  if (verdict === "block") return { kind: "block", reason: result.report, findings: result.findings };
  if (verdict === "give-up") {
    const reason = state.attempts === 1 ? "Same failure after 1 repair attempt" : "Checks still failing after 2 repairs";
    return { kind: "allow-unresolved", message: `${reason}:\n${result.report}`, findings: result.findings };
  }
  return { kind: "allow" };
}

export async function handleEvent(event: HookEvent, root: string): Promise<Outcome> {
  switch (event.event) {
    case "session-start": {
      const { codeIndex } = await import("../code-index.ts");
      return { kind: "allow", context: codeIndex(root) };
    }
    case "ignored":
      return { kind: "allow" };
    case "user-prompt": {
      startTask(root, event.sessionId);
      return { kind: "allow" };
    }
    case "pre-tool":
      return preTool(event, root);
    case "post-tool": {
      if (event.toolName === "Bash") return postShell(event, root);
      recordTouched(root, event.sessionId, event.paths);
      const { fastGate } = await import("../gates/fast-gate.ts");
      const result = await fastGate(root, event.paths);
      return result.passed ? { kind: "allow" } : { kind: "block", reason: result.report, findings: result.findings };
    }
    case "stop":
      return stop(event, root);
  }
}
