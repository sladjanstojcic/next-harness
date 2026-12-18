import { describe, expect, it } from "vitest";
import { makerkitRepo } from "../../testing/repos/makerkit-repo.ts";
import { initHarness } from "./init.ts";

const LEAD = "Install the tools the CI gate's mutation and coverage steps run (init does not install): ";

const installed = (name: string, version: string): Record<string, string> => ({
  [`node_modules/${name}/package.json`]: `${JSON.stringify({ name, version })}\n`,
});

/** The install lines init prints for the gate's mutation and coverage steps, without their numbers. */
function gateLines(files: Record<string, string>): string[] {
  const repo = makerkitRepo(files);
  repo.git("config", "--unset", "core.hooksPath");
  const { report, ok } = initHarness(repo.root, { force: false, starter: false });
  expect(ok).toBe(true);
  return report
    .split("\n")
    .filter((line) => line.includes(LEAD))
    .map((line) => line.replace(/^ +\d+\. /, ""));
}

describe("init in workspaces on the oxc tools", () => {
  it("asks each feature package for Stryker and the coverage provider at its Vitest's version, and the app only for the provider", () => {
    expect(gateLines(installed("vitest", "5.0.3"))).toEqual([
      `${LEAD}(cd apps/web && pnpm add -D @vitest/coverage-v8@5.0.3)`,
      `${LEAD}(cd packages/features/accounts && pnpm add -D @stryker-mutator/core@10.1.1 @stryker-mutator/vitest-runner@10.1.1 @vitest/coverage-v8@5.0.3)`,
      `${LEAD}(cd packages/features/journal && pnpm add -D @stryker-mutator/core@10.1.1 @stryker-mutator/vitest-runner@10.1.1 @vitest/coverage-v8@5.0.3)`,
    ]);
  });

  it("asks for nothing where the packages are installed", () => {
    expect(
      gateLines({
        ...installed("vitest", "5.0.3"),
        ...installed("@vitest/coverage-v8", "5.0.3"),
        ...installed("@stryker-mutator/core", "10.1.1"),
        ...installed("@stryker-mutator/vitest-runner", "10.1.1"),
      }),
    ).toEqual([]);
  });

  it("asks for nothing where no Vitest is installed, as the gate then runs no unit tests there", () => {
    expect(gateLines({})).toEqual([]);
  });
});
