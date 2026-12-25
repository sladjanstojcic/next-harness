import { E2E_REPORT, E2E_TESTS } from "./e2e.ts";
import { call, member, toolLoader } from "./workspace/load-tool.ts";

/**
 * Playwright for a root Next workspace, run from its folder: the browser tests in e2e/ against `next start` on SMOKE_PORT.
 * E2E_ONLY, a comma-separated list of test files, runs those alone: the gate names there the files that failed in its
 * last run. Under the gate, which sets CI, the run also writes E2E_REPORT, where the gate reads which files failed.
 */
export function harnessPlaywright(dir = process.cwd()): unknown {
  const playwright = toolLoader(dir)("@playwright/test");
  const port = Number(process.env.SMOKE_PORT ?? 3210);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Set SMOKE_PORT to a valid port for the e2e/ smoke server.");
  const baseURL = `http://127.0.0.1:${port}`;
  const only = (process.env.E2E_ONLY ?? "").split(",").filter(Boolean);
  return call(member(playwright, "defineConfig"), [
    {
      testMatch: only.length > 0 ? only : E2E_TESTS,
      // An interrupted mutation run leaves a copy of the project, its browser tests included, in the harness's state folder there.
      testIgnore: "**/.git/**",
      forbidOnly: Boolean(process.env.CI),
      reporter: process.env.CI ? [["list"], ["json", { outputFile: E2E_REPORT }]] : "list",
      use: { baseURL, trace: "retain-on-failure" },
      projects: [{ name: "chromium", use: member(member(playwright, "devices"), "Desktop Chrome") }],
      webServer: {
        command: `pnpm exec next start --hostname 127.0.0.1 --port ${port}`,
        url: baseURL,
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
    },
  ]);
}
