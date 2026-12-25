import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeRepo } from "../../testing/temp-repo.ts";
import { failedFiles, repeatFailed } from "./e2e-failed.ts";

afterEach(() => vi.unstubAllEnvs());

const HOUR = 3_600_000;
const spec = (file: string, statuses: string[], ok = true): object => ({ ok, file, tests: [{ results: statuses.map((status) => ({ status })) }] });

/** A report in the shape Playwright 1.64 writes: file suites that nest describe suites. */
function writeReport(dir: string, specs: object[], errors: object[] = []): void {
  fs.mkdirSync(path.join(dir, "test-results"), { recursive: true });
  const [first, ...rest] = specs;
  const suites = [{ specs: first === undefined ? [] : [first], suites: [{ specs: rest }] }];
  fs.writeFileSync(path.join(dir, "test-results/report.json"), JSON.stringify({ errors, suites }));
}

describe("failedFiles", () => {
  it("names each file with a failed test once, also from a nested suite, and none when all passed or were skipped on purpose", () => {
    const { root } = makeRepo();
    writeReport(root, [spec("e2e/b.test.ts", ["failed"], false), spec("e2e/a.test.ts", ["passed"]), spec("e2e/a.test.ts", ["failed"], false)]);
    expect(failedFiles(root)).toEqual(["e2e/a.test.ts", "e2e/b.test.ts"]);
    writeReport(root, [spec("e2e/a.test.ts", ["passed"]), spec("e2e/a.test.ts", ["skipped"])]);
    expect(failedFiles(root)).toEqual([]);
  });

  it.each([
    ["a test that did not run", [spec("e2e/a.test.ts", ["failed"], false), spec("e2e/a.test.ts", [])], []],
    ["an interrupted test", [spec("e2e/a.test.ts", ["interrupted"], false)], []],
    ["an error of the run itself", [spec("e2e/a.test.ts", ["passed"])], [{ message: "Timed out waiting 1500s for the test suite to run" }]],
  ])("counts a run with %s as cut short", (_name, specs, errors) => {
    const { root } = makeRepo();
    writeReport(root, specs, errors);
    expect(failedFiles(root)).toBeUndefined();
  });

  it("counts a missing or unreadable report as cut short", () => {
    const { root } = makeRepo();
    expect(failedFiles(root)).toBeUndefined();
    fs.mkdirSync(path.join(root, "test-results"));
    fs.writeFileSync(path.join(root, "test-results/report.json"), "{");
    expect(failedFiles(root)).toBeUndefined();
  });
});

describe("repeatFailed", () => {
  /** One gate run: says which files Playwright was given, and leaves the report of a run where `failing` failed. */
  async function gateRun(root: string, failing: string[] | "cut short", now: number): Promise<{ only: string | undefined; said: string[] }> {
    const said: string[] = [];
    let only: string | undefined;
    const tests = (env: Record<string, string>): Promise<void> => {
      only = env.E2E_ONLY;
      // Playwright has removed the last report by now, as the gate did before it started.
      expect(fs.existsSync(path.join(root, "test-results/report.json"))).toBe(false);
      if (failing !== "cut short") writeReport(root, [spec("e2e/a.test.ts", ["passed"]), ...failing.map((file) => spec(file, ["failed"], false))]);
      return Promise.resolve();
    };
    await repeatFailed(root, { path: "", dir: root }, (line) => said.push(line), tests, now);
    return { only, said };
  }

  function repoWithTests(): string {
    const { root } = makeRepo();
    fs.mkdirSync(path.join(root, "e2e"));
    for (const name of ["a", "b"]) fs.writeFileSync(path.join(root, `e2e/${name}.test.ts`), "");
    return root;
  }

  it("repeats the failed files alone until they pass, then runs the whole suite again", async () => {
    vi.stubEnv("E2E_ONLY", undefined);
    const root = repoWithTests();
    expect(await gateRun(root, ["e2e/b.test.ts"], 0)).toEqual({ only: undefined, said: [] });
    const second = await gateRun(root, ["e2e/b.test.ts"], HOUR);
    expect(second.only).toBe("e2e/b.test.ts");
    expect(second.said).toEqual(["playwright: repeating only what failed in the last run (e2e/b.test.ts); E2E_ONLY= runs the whole suite"]);
    expect((await gateRun(root, [], 2 * HOUR)).only).toBe("e2e/b.test.ts");
    expect(await gateRun(root, [], 3 * HOUR)).toEqual({ only: undefined, said: [] });
  });

  it("runs the whole suite after a run that was cut short, a day later, on another branch, and when the file is gone", async () => {
    vi.stubEnv("E2E_ONLY", undefined);
    const root = repoWithTests();
    await gateRun(root, ["e2e/b.test.ts"], 0);
    await gateRun(root, "cut short", HOUR);
    expect((await gateRun(root, ["e2e/b.test.ts"], 2 * HOUR)).only).toBeUndefined();
    expect((await gateRun(root, ["e2e/b.test.ts"], 27 * HOUR)).only).toBeUndefined();
    execFileSync("git", ["checkout", "-q", "-b", "other"], { cwd: root });
    expect((await gateRun(root, ["e2e/b.test.ts"], 28 * HOUR)).only).toBeUndefined();
    fs.rmSync(path.join(root, "e2e/b.test.ts"));
    expect((await gateRun(root, [], 29 * HOUR)).only).toBeUndefined();
  });

  it("leaves the choice of files to E2E_ONLY in the environment, even an empty one", async () => {
    const root = repoWithTests();
    vi.stubEnv("E2E_ONLY", undefined);
    await gateRun(root, ["e2e/b.test.ts"], 0);
    vi.stubEnv("E2E_ONLY", "");
    expect(await gateRun(root, ["e2e/b.test.ts"], HOUR)).toEqual({ only: undefined, said: [] });
  });
});
