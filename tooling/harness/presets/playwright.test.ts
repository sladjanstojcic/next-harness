import { afterEach, describe, expect, it, vi } from "vitest";
import { harnessPlaywright } from "./playwright.ts";

afterEach(() => vi.unstubAllEnvs());

interface Config {
  testMatch: string | string[];
  testIgnore: string;
  reporter: unknown;
  forbidOnly: boolean;
  use: { baseURL: string };
  webServer: { command: string; reuseExistingServer: boolean };
}

describe("harnessPlaywright", () => {
  it("serves e2e/ from next start on port 3210 by default, reusing a running server outside CI", () => {
    vi.stubEnv("SMOKE_PORT", undefined);
    vi.stubEnv("CI", undefined);
    const config = harnessPlaywright() as Config;
    expect(config.use.baseURL).toBe("http://127.0.0.1:3210");
    expect(config.webServer.command).toBe("pnpm exec next start --hostname 127.0.0.1 --port 3210");
    expect(config.webServer.reuseExistingServer).toBe(true);
    expect(config.forbidOnly).toBe(false);
  });

  it("takes SMOKE_PORT, and in CI starts its own server and forbids test.only", () => {
    vi.stubEnv("SMOKE_PORT", "4321");
    vi.stubEnv("CI", "1");
    const config = harnessPlaywright() as Config;
    expect(config.use.baseURL).toBe("http://127.0.0.1:4321");
    expect(config.webServer.reuseExistingServer).toBe(false);
    expect(config.forbidOnly).toBe(true);
  });

  it("runs every browser test with the list reporter, and in CI also writes the report of the run", () => {
    vi.stubEnv("E2E_ONLY", undefined);
    vi.stubEnv("CI", undefined);
    const local = harnessPlaywright() as Config;
    expect(local.testMatch).toBe("e2e/**/*.test.ts");
    expect(local.testIgnore).toBe("**/.git/**");
    expect(local.reporter).toBe("list");
    vi.stubEnv("CI", "1");
    expect((harnessPlaywright() as Config).reporter).toEqual([["list"], ["json", { outputFile: "test-results/report.json" }]]);
  });

  it.each([
    ["e2e/smoke.test.ts,e2e/sign-in.test.ts", ["e2e/smoke.test.ts", "e2e/sign-in.test.ts"]],
    ["", "e2e/**/*.test.ts"],
  ])("with E2E_ONLY=%j runs %j", (only, testMatch) => {
    vi.stubEnv("E2E_ONLY", only);
    expect((harnessPlaywright() as Config).testMatch).toEqual(testMatch);
  });

  it.each(["0", "70000", "smoke"])("refuses SMOKE_PORT=%s", (port) => {
    vi.stubEnv("SMOKE_PORT", port);
    expect(() => harnessPlaywright()).toThrow("Set SMOKE_PORT to a valid port for the e2e/ smoke server.");
  });
});
