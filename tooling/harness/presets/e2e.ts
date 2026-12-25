/** Where a root Next workspace keeps its browser tests; the Playwright preset and the CI browser step read it. */
export const E2E_TESTS = "e2e/**/*.test.ts";

/** The report a CI run of the browser tests writes; the workflow reads there which files failed and whether every test ran. */
export const E2E_REPORT = "test-results/report.json";

/** What the last gate run of the browser tests left: its failed test files, and where and when it ran. The next run reads it. */
export const E2E_FAILED = "test-results/e2e-failed.json";

/** The folders a Playwright run writes beside its tests: reports, traces with a copied trace viewer, and blob reports. */
export const PLAYWRIGHT_OUTPUT: readonly string[] = ["playwright-report", "test-results", "blob-report"];
