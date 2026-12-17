import fs from "node:fs";
import path from "node:path";
import type { ToolSetName, WorkspaceEntry } from "../config.ts";
import type { Finding } from "../core/audit/finding.ts";
import type { SkippedStep, ToolStep } from "../core/gates/run-tool.ts";
import { SPLIT_ADVICE } from "../shapes/limits.ts";

/** Formatter, linter, type checker and test runner of one workspace; commands are built for the workspace directory. */
export interface ToolSet {
  name: Exclude<ToolSetName, "none">;
  format: {
    write(dir: string, files: string[]): ToolStep;
    /** `vendored` is the shape's pattern for workspace-relative files the step leaves alone; with no file left it is skipped. */
    check(dir: string, vendored?: RegExp): ToolStep | SkippedStep;
    /** The whole-workspace check with one finding per file, where `check` judges by exit code only. */
    report?(dir: string, vendored?: RegExp): ToolStep;
  };
  lint: {
    files(dir: string, files: string[], fast: boolean): ToolStep;
    /** `vendored` is the shape's pattern for workspace-relative files the step leaves alone. */
    all(dir: string, vendored?: RegExp): ToolStep;
    /** The whole-workspace lint with one finding per message, where `all` judges by exit code only. */
    report?(dir: string): ToolStep;
    /** Checks the harness's rules are active in the workspace's own lint config; the message names the workspace path. */
    preset?(dir: string, workspace: WorkspaceEntry): ToolStep;
    /** Lints owned files with the harness's own rules on top of the project's untouched config; workspace-relative paths. */
    owned?(dir: string, files: string[]): ToolStep;
  };
  typecheck: {
    /** `projects` are the tsconfig files to check, one tsc run each; none means the workspace's tsconfig.json. */
    incremental(dir: string, next: boolean, projects?: readonly string[]): ToolStep[];
    all(dir: string, next: boolean, projects?: readonly string[]): ToolStep[];
    /** The whole-workspace type check with one finding per error, where `all` judges by exit code only. */
    report?(dir: string, next: boolean, projects?: readonly string[]): ToolStep[];
  };
  test: { related(dir: string, files: string[]): ToolStep; all(dir: string): ToolStep };
}

/** A step whose binary is reachable from no folder between its workspace and the git root. */
export interface MissingTool {
  finding: Finding;
}

/** A format, lint, type or analysis step: long enough on a machine busy with other agents, and inside the 300 s a client gives the hook at the end of a turn. */
export const CHECK_TIMEOUT_MS = 240_000;
/** The whole workspace's typed ESLint, run only by `check ci` and its report, never by a hook: one took 457 s on a busy machine. */
export const FULL_LINT_TIMEOUT_MS = 600_000;
/** A whole test run: long enough for a large suite on a machine that is busy with other agents. */
export const TEST_TIMEOUT_MS = 1_200_000;

const BIN_DIR = "node_modules/.bin";

/** Without a git root, the binary in `dir` itself; with one, the first existing binary walking up from `dir` to the git root. */
export function bin(dir: string, tool: string): string;
export function bin(dir: string, tool: string, gitRoot: string): string | undefined;
export function bin(dir: string, tool: string, gitRoot?: string): string | undefined {
  if (gitRoot === undefined) return path.join(dir, BIN_DIR, tool);
  for (let current = path.resolve(dir); ; current = path.dirname(current)) {
    const candidate = path.join(current, BIN_DIR, tool);
    if (fs.existsSync(candidate)) return candidate;
    if (current === path.resolve(gitRoot) || current === path.dirname(current)) return undefined;
  }
}

const SIZE_RULES = new Set(["max-lines", "max-lines-per-function"]);

/** A size finding says how to split, so an agent does not delete comments or join lines to fit. */
export const withSplitAdvice = (finding: Finding): Finding =>
  SIZE_RULES.has(finding.rule) ? { ...finding, message: `${finding.message.replace(/[^.]$/, "$&.")} ${SPLIT_ADVICE}` } : finding;

export function relativePath(root: string, file: string): string {
  return path.relative(root, path.resolve(root, file)).split(path.sep).join("/");
}

/**
 * Moves a step built for a workspace folder into that folder: it runs there, its binaries are looked up
 * from there to the git root, and its findings name git-root paths. A step at the root stays as built.
 */
export function placeStep(gitRoot: string, workspacePath: string, step: ToolStep): ToolStep | MissingTool {
  if (workspacePath === "") return step;
  const dir = path.join(gitRoot, workspacePath);
  const local = path.join(dir, BIN_DIR) + path.sep;
  const command: string[] = [];
  for (const arg of step.command) {
    if (!arg.startsWith(local)) {
      command.push(arg);
      continue;
    }
    const tool = arg.slice(local.length);
    const found = bin(dir, tool, gitRoot);
    if (found === undefined) {
      const manifest = `${workspacePath}/package.json`;
      const message = `${tool} not found from ${workspacePath}. Run the package manager's install (\`pnpm install\`); if ${manifest} does not list the tool, \`node tooling/harness/cli.ts init\` prints what to add.`;
      return { finding: { rule: `${step.name}-failed`, file: manifest, message } };
    }
    command.push(found);
  }
  return {
    ...step,
    command,
    cwd: dir,
    findings: (stdout, exitCode) =>
      step.findings(stdout, exitCode).map((finding) => (finding.file === "" ? finding : { ...finding, file: path.posix.join(workspacePath, finding.file) })),
  };
}
