import { managerCommands } from "../core/init/bootstrap.ts";
import type { ToolStep } from "../core/gates/run-tool.ts";
import { TEST_TIMEOUT_MS } from "./tool-set.ts";

const TAIL_LINES = 40;

/** The end of a test run's output, where test runners print the failures. */
const lastLines = (output: string): string => `Its last lines:\n${output.trimEnd().split(/\r?\n/).slice(-TAIL_LINES).join("\n")}`;

/** A failed test run by its end. The runner's timeout notice on the first line stays, since the end of a cut-off run names no failure. */
export const explainRun =
  (runner: string) =>
  (output: string): string => {
    if (!output.startsWith("Tool timed out")) return `${runner} failed. ${lastLines(output)}`;
    const end = output.indexOf("\n");
    return `${output.slice(0, end)} ${lastLines(output.slice(end + 1))}`;
  };

/**
 * A workspace's own test script, run whole through the project's package manager in the workspace folder; the shell only
 * joins the two output streams. A failing run is one finding with the end of the output, where test runners print the failures.
 */
export function testScript(root: string, dir: string, script: string): ToolStep {
  return {
    name: "test",
    command: ["/bin/sh", "-c", 'exec "$@" 2>&1', "sh", ...managerCommands(root).run.split(" "), script],
    cwd: dir,
    timeoutMs: TEST_TIMEOUT_MS,
    findings: (stdout, exitCode) => {
      if (exitCode === 0) return [];
      const message = `The "${script}" script exited with ${String(exitCode)}. ${lastLines(stdout)}`;
      return [{ rule: "test-failed", file: "", message }];
    },
  };
}
