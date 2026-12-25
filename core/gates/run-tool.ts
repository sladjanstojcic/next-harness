import { spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { setPriority } from "node:os";
import { join } from "node:path";
import { parseEnv } from "node:util";
import type { Finding } from "../audit/finding.ts";
import { judgedFindings } from "./judged-findings.ts";

/** A step a gate names in its report without running it. */
export interface SkippedStep {
  name: string;
  skipped: string;
}

/** A step a gate fails with its finding without running it, such as one whose tool is not installed. */
export interface FailedStep {
  name: string;
  finding: Finding;
}

export interface ToolStep {
  name: string;
  command: string[];
  cwd?: string;
  /** Values set over the allowlisted environment, such as the browser test database's URL and keys. */
  env?: Record<string, string>;
  timeoutMs?: number;
  /** A temporary machine-readable report instead of stdout. Only a successful command can supply it. */
  reportFile?: string;
  findings(output: string, exitCode: number): Finding[];
  /** Keeps findings on git-ignored files: tsc reports a route's type error in Next's ignored .next/types/. */
  keepIgnored?: boolean;
  /** One line for a failure the tool's own output explains at length, such as a missing config; undefined keeps that output. */
  explain?(output: string): string | undefined;
  /** A failure is told from stdout alone when the tool printed any: Playwright's report is there, and its stderr is the web server's log. */
  reportsOnStdout?: boolean;
}

interface Execution {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

/** The environment a tool runs in: the process's own, cut to an allowlist and the names `.env.example` declares. */
export function childEnvironment(root: string): NodeJS.ProcessEnv {
  const example = join(root, ".env.example");
  const declared = existsSync(example) ? Object.keys(parseEnv(readFileSync(example, "utf8"))) : [];
  const keys = new Set([
    "PATH",
    "HOME",
    "TMPDIR",
    "LANG",
    "LC_ALL",
    "TZ",
    "USER",
    "SMOKE_PORT",
    "E2E_ONLY",
    ...declared,
    ...Object.keys(process.env).filter((key) => key.startsWith("NEXT_PUBLIC_")),
  ]);
  // Start from the typed process environment and keep only the allowlist, so no cast is needed for spawn.
  const env: NodeJS.ProcessEnv = { ...process.env, CI: "1" };
  for (const key of Object.keys(env)) {
    if (key !== "CI" && !keys.has(key)) delete env[key];
  }
  return env;
}

/** The niceness a check runs at, so lint, types and tests leave the editor and the dev server responsive. */
export const CHECK_PRIORITY = 10;

function lowerPriority(pid: number | undefined): void {
  if (pid === undefined) return;
  try {
    setPriority(pid, CHECK_PRIORITY);
  } catch {
    // The child already exited or the platform refuses; the check still runs at normal priority.
  }
}

/** How long a timed-out tool has to stop after SIGINT before its process group is killed. */
const INTERRUPT_GRACE_MS = 15_000;

// Port of 0.2.2 run/exec: argv only, an allowlisted environment and a process-group deadline.
function execute(root: string, step: ToolStep): Promise<Execution> {
  return new Promise((resolve) => {
    const [file, ...args] = step.command;
    if (!file) {
      resolve({ code: null, stdout: "", stderr: "empty command", timedOut: false });
      return;
    }
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;
    const child = spawn(file, args, {
      cwd: step.cwd ?? root,
      env: { ...childEnvironment(root), ...step.env },
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    lowerPriority(child.pid);
    const signal = (name: NodeJS.Signals): void => {
      if (child.pid === undefined) return;
      try {
        process.kill(-child.pid, name);
      } catch {
        // the process group is gone or was never made, so signal the child alone
        child.kill(name);
      }
    };
    let grace: NodeJS.Timeout | undefined;
    // SIGINT first, as Ctrl-C would: Playwright then stops its web server, which runs in a process group of its own.
    const timer = setTimeout(() => {
      timedOut = true;
      signal("SIGINT");
      grace = setTimeout(() => signal("SIGKILL"), INTERRUPT_GRACE_MS);
    }, step.timeoutMs ?? 120_000);
    const finish = (result: Execution): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(grace);
      resolve(result);
    };
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", (error) => finish({ code: null, stdout, stderr: `${stderr}${error.message}\n`, timedOut }));
    child.on("close", (code) => finish({ code: timedOut ? null : code, stdout, stderr, timedOut }));
  });
}

/** The part of a failed tool's output a finding carries. */
export const firstLines = (output: string): string => output.split(/\r?\n/).slice(0, 40).join("\n");

export async function runTool(root: string, step: ToolStep): Promise<Finding[]> {
  const result = await execute(root, step);
  let output = step.reportsOnStdout === true && result.stdout.trim() !== "" ? result.stdout : result.stdout + result.stderr;
  if (result.timedOut) output = `Tool timed out after ${step.timeoutMs ?? 120_000} ms.\n${output}`;
  const failure = (): Finding[] => [{ rule: `${step.name}-failed`, file: "", message: step.explain?.(output) ?? firstLines(output) }];
  try {
    if (result.code === null || (step.reportFile !== undefined && result.code !== 0)) return failure();
    // A random report path must not make the same Done failure look new.
    if (step.reportFile !== undefined && !existsSync(step.reportFile)) throw new Error("The tool did not write its report.");
    const report = step.reportFile === undefined ? result.stdout : readFileSync(step.reportFile, "utf8");
    const findings = step.findings(report, result.code);
    // Judged after the exit code: a format or lint step whose only findings are on git-ignored files passes.
    if (findings.length === 0 && result.code !== 0) return failure();
    return step.keepIgnored === true ? findings : judgedFindings(root, findings);
  } catch (error) {
    // A tool that died before it printed its report says why on stderr: that line leads, not the parser's.
    const lines = result.code === 0 ? [] : result.stderr.split(/\r?\n/).filter((line) => line.trim() !== "");
    const cause = lines.find((line) => /^\s*\w*Error\b/.test(line)) ?? lines[0];
    output = `${cause === undefined ? "" : `${cause.trim()}\n`}Cannot parse ${step.name} output: ${error instanceof Error ? error.message : String(error)}\n${output}`;
    return failure();
  } finally {
    if (step.reportFile !== undefined) rmSync(step.reportFile, { force: true });
  }
}
