import { afterEach, describe, expect, it, vi } from "vitest";
import { loadConfig } from "../../config.ts";
import { makeRepo } from "../../testing/temp-repo.ts";
import { ciGate } from "./ci-gate.ts";
import * as runner from "./run-tool.ts";

afterEach(() => vi.restoreAllMocks());

const config = (minutes: number): string =>
  `export default { workspaces: [{ path: ".", shape: "next-modules", tools: "eslint-prettier", next: true }], e2eMinutes: ${String(minutes)} };`;

describe("e2eMinutes", () => {
  it("is parsed from 1 to 30 and refused outside that range", () => {
    expect(loadConfig(makeRepo({ "harness.config.ts": config(25) }).root).e2eMinutes).toBe(25);
    expect(() => loadConfig(makeRepo({ "harness.config.ts": config(0) }).root)).toThrow("harness.config.ts: e2eMinutes");
    expect(() => loadConfig(makeRepo({ "harness.config.ts": config(31) }).root)).toThrow("harness.config.ts: e2eMinutes");
  });

  it("is the limit of the browser tests in the CI gate, which gives them five minutes without it", async () => {
    const run = vi.spyOn(runner, "runTool").mockResolvedValue([]);
    const limit = (): number | undefined => run.mock.calls.findLast(([, step]) => step.name === "playwright")?.[1].timeoutMs;
    await ciGate(makeRepo({ "e2e/smoke.test.ts": "" }).root);
    expect(limit()).toBe(300_000);
    run.mockClear();
    await ciGate(makeRepo({ "e2e/smoke.test.ts": "", "harness.config.ts": config(25) }).root);
    expect(limit()).toBe(1_500_000);
  });
});
