import { explainRun } from "./test-script.ts";
import { bin, TEST_TIMEOUT_MS, type ToolSet } from "./tool-set.ts";

const explain = explainRun("Vitest");

/** Vitest in the workspace folder: related tests in Done, the whole suite in CI. A failing run is reported by its end. */
export const vitest: ToolSet["test"] = {
  related: (dir, files) => ({
    name: "vitest",
    command: [bin(dir, "vitest"), "related", "--run", "--passWithNoTests", ...files],
    timeoutMs: TEST_TIMEOUT_MS,
    findings: () => [],
    explain,
  }),
  all: (dir) => ({ name: "vitest", command: [bin(dir, "vitest"), "run"], timeoutMs: TEST_TIMEOUT_MS, findings: () => [], explain }),
};
