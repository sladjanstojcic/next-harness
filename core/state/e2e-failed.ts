import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { E2E_FAILED, E2E_REPORT } from "../../presets/e2e.ts";

/** A record older than this no longer narrows a run: the work it belonged to is over. */
const FRESH_MS = 24 * 3_600_000;

/** No record means that not every test ran, or that no run was made. */
const recordSchema = z.object({ files: z.array(z.string()), branch: z.string(), at: z.number() });

const specSchema = z.object({ ok: z.boolean(), file: z.string(), tests: z.array(z.object({ results: z.array(z.object({ status: z.string() })) })) });
type Spec = z.infer<typeof specSchema>;
interface Suite {
  specs: Spec[];
  suites?: Suite[] | undefined;
}
const suiteSchema: z.ZodType<Suite> = z.object({ specs: z.array(specSchema), suites: z.lazy(() => z.array(suiteSchema)).optional() });
const reportSchema = z.object({ errors: z.array(z.unknown()), suites: z.array(suiteSchema) });

const specsOf = (suites: Suite[]): Spec[] => suites.flatMap((suite) => [...suite.specs, ...specsOf(suite.suites ?? [])]);

/** The test files with a failed test in Playwright's report of the last run; undefined when it is missing or not every test ran. */
export function failedFiles(dir: string): string[] | undefined {
  let report: z.infer<typeof reportSchema>;
  try {
    report = reportSchema.parse(JSON.parse(fs.readFileSync(path.join(dir, E2E_REPORT), "utf8")));
  } catch {
    // no report, or one this reader does not know: the run counts as cut short
    return undefined;
  }
  const specs = specsOf(report.suites);
  // A test that did not run has no result; a run that was stopped leaves an error or an interrupted test.
  const ran = specs.every((spec) => spec.tests.every((test) => test.results.length > 0 && test.results.every((result) => result.status !== "interrupted")));
  if (report.errors.length > 0 || !ran) return undefined;
  return [...new Set(specs.filter((spec) => !spec.ok).map((spec) => spec.file))].sort();
}

function lastRun(dir: string): z.infer<typeof recordSchema> | undefined {
  try {
    return recordSchema.parse(JSON.parse(fs.readFileSync(path.join(dir, E2E_FAILED), "utf8")));
  } catch {
    // no record, or one this reader does not know
    return undefined;
  }
}

const branchOf = (root: string): string => execFileSync("git", ["branch", "--show-current"], { cwd: root, encoding: "utf8" }).trim();

/**
 * Runs the browser tests of one workspace. After a run on this branch, less than a day ago, in which every test ran and
 * some failed, this run takes the failed files alone; once they pass, the next run takes the whole suite again.
 * E2E_ONLY in the environment, even empty, is the caller's own choice of files, and the record is then left unread.
 */
export async function repeatFailed(
  root: string,
  workspace: { path: string; dir: string },
  say: (line: string) => void,
  runTests: (env: Record<string, string>) => Promise<void>,
  now = Date.now(),
): Promise<void> {
  const branch = branchOf(root);
  const last = process.env.E2E_ONLY === undefined ? lastRun(workspace.dir) : undefined;
  const fresh = last !== undefined && last.branch === branch && now - last.at < FRESH_MS;
  const only = fresh ? last.files.filter((file) => fs.existsSync(path.join(workspace.dir, file))) : [];
  if (only.length > 0) {
    const name = workspace.path === "" ? "playwright" : `playwright (${workspace.path})`;
    say(`${name}: repeating only what failed in the last run (${only.join(", ")}); E2E_ONLY= runs the whole suite`);
  }
  fs.rmSync(path.join(workspace.dir, E2E_REPORT), { force: true });
  await runTests(only.length > 0 ? { E2E_ONLY: only.join(",") } : {});
  const files = failedFiles(workspace.dir);
  if (files === undefined) fs.rmSync(path.join(workspace.dir, E2E_FAILED), { force: true });
  else fs.writeFileSync(path.join(workspace.dir, E2E_FAILED), `${JSON.stringify({ files, branch, at: now })}\n`);
}
