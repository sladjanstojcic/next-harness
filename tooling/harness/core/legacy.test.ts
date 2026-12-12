import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadConfig } from "../config.ts";
import { makeRepo } from "../testing/temp-repo.ts";
import * as runner from "./gates/run-tool.ts";
import { initLegacy, legacyAppendFindings, pruneLegacy, untouchedLegacy } from "./legacy.ts";
import { resolveHarness } from "./path-check.ts";

afterEach(() => vi.restoreAllMocks());

const LEGACY = "tooling/harness-legacy.json";
const CONFIG = `export default { workspaces: [{ path: ".", shape: "next-modules" }], owned: ["src/modules/mine/"], legacy: "${LEGACY}" };\n`;
const list = (files: string[]): string => `${JSON.stringify({ version: 1, files })}\n`;
const configuredRepo = (files: Record<string, string> = {}) => makeRepo({ "harness.config.ts": CONFIG, ...files }, { agents: true });

describe("legacy list", () => {
  it("blocks entries added after the list was committed", () => {
    const repo = configuredRepo({ [LEGACY]: list(["src/utils/x.ts"]) });
    repo.write(LEGACY, list(["src/utils/x.ts", "src/utils/y.ts"]));
    const findings = legacyAppendFindings(repo.root, loadConfig(repo.root));
    expect(findings.map(({ rule, file }) => `${file} ${rule}`)).toEqual([`${LEGACY} legacy-append`]);
    expect(findings[0]?.message).toContain("src/utils/y.ts");
    repo.write(LEGACY, list([]));
    expect(legacyAppendFindings(repo.root, loadConfig(repo.root))).toEqual([]);
  });

  it("is inert while the list is not in HEAD, and without a legacy setting", () => {
    const repo = configuredRepo();
    repo.write(LEGACY, list(["src/utils/x.ts"]));
    expect(legacyAppendFindings(repo.root, loadConfig(repo.root))).toEqual([]);
    expect(legacyAppendFindings(makeRepo().root, loadConfig(makeRepo().root))).toEqual([]);
  });

  it.each([
    ["is not JSON", "{ files: ["],
    ["does not match the list's schema", '{ "files": "src/utils/x.ts" }\n'],
  ])("is inert while the committed list %s", (_case, committed) => {
    const repo = configuredRepo({ [LEGACY]: committed });
    repo.write(LEGACY, list(["src/utils/y.ts"]));
    expect(legacyAppendFindings(repo.root, loadConfig(repo.root))).toEqual([]);
  });

  it("writes the list once from the audit and refuses a second time", async () => {
    vi.spyOn(runner, "runTool").mockResolvedValue([]);
    const repo = configuredRepo({ "src/modules/mine/helpers/x.ts": "export {};\n", "src/modules/kit/helpers/y.ts": "export {};\n" });
    const harness = resolveHarness(repo.root);
    expect(await initLegacy(repo.root, harness)).toBe(`Wrote ${LEGACY} with 1 files. Commit it; until then legacy-append is inert.`);
    expect(JSON.parse(repo.read(LEGACY))).toEqual({ version: 1, files: ["src/modules/mine/helpers/x.ts"] });
    await expect(initLegacy(repo.root, harness)).rejects.toThrow("already exists");
    await expect(initLegacy(repo.root, { ...harness, config: { workspaces: harness.config.workspaces } })).rejects.toThrow("legacy");
  });

  it("lists a well-placed file with a tool finding too, from the per-file reports, and names a tool that could not run", async () => {
    const repo = configuredRepo({ "src/modules/mine/index.ts": "export const one = 1;\n", "src/modules/mine/helpers/x.ts": "export {};\n" });
    const steps: string[] = [];
    vi.spyOn(runner, "runTool").mockImplementation(async (_root, step) => {
      steps.push([path.basename(step.command[0] ?? ""), ...step.command.slice(1, 3)].join(" "));
      if (step.name === "eslint") return [{ rule: "no-console", file: "src/modules/mine/index.ts", message: "Unexpected console statement." }];
      return step.name === "knip" ? [{ rule: "knip-failed", file: "", message: "knip crashed\nstack" }] : [];
    });
    expect(await initLegacy(repo.root, resolveHarness(repo.root))).toBe(
      `Wrote ${LEGACY} with 2 files. Commit it; until then legacy-append is inert.\nThese steps did not run to the end, so their findings are not on the list and will fail CI:\nknip-failed: knip crashed`,
    );
    expect(JSON.parse(repo.read(LEGACY))).toEqual({ version: 1, files: ["src/modules/mine/helpers/x.ts", "src/modules/mine/index.ts"] });
    expect(steps).toEqual([
      "prettier --list-different .",
      "eslint . --format",
      "tsc --noEmit --pretty",
      "depcruise src --config",
      "knip --reporter json",
      "jscpd src --config",
    ]);
  });
});

describe("legacy prune", () => {
  it("prunes the list to the files that still have a finding, and leaves it alone while a tool cannot run", async () => {
    const run = vi.spyOn(runner, "runTool").mockResolvedValue([{ rule: "knip-failed", file: "", message: "knip crashed\nstack" }]);
    const repo = configuredRepo({ "src/modules/mine/helpers/x.ts": "export {};\n", "src/modules/mine/index.ts": "export const one = 1;\n" });
    const all = ["src/modules/mine/gone.ts", "src/modules/mine/helpers/x.ts", "src/modules/mine/index.ts"];
    repo.write(LEGACY, list(all));
    const harness = resolveHarness(repo.root);
    await expect(pruneLegacy(repo.root, harness)).rejects.toThrow(
      `${LEGACY} is unchanged, because these steps did not run to the end:\nknip-failed: knip crashed`,
    );
    expect(JSON.parse(repo.read(LEGACY))).toEqual({ version: 1, files: all });
    run.mockResolvedValue([]);
    expect(await pruneLegacy(repo.root, harness)).toBe(
      `Removed 2 of 3 files from ${LEGACY}; they have no finding left:\nsrc/modules/mine/gone.ts\nsrc/modules/mine/index.ts\nCommit the list.`,
    );
    expect(JSON.parse(repo.read(LEGACY))).toEqual({ version: 1, files: ["src/modules/mine/helpers/x.ts"] });
    expect(await pruneLegacy(repo.root, harness)).toBe(`${LEGACY} is unchanged: all 1 files still have a finding.`);
    await expect(pruneLegacy(repo.root, { ...harness, config: { workspaces: harness.config.workspaces } })).rejects.toThrow("no list to prune");
  });

  it("asks for legacy init while the list does not exist", async () => {
    const repo = configuredRepo();
    await expect(pruneLegacy(repo.root, resolveHarness(repo.root))).rejects.toThrow(`${LEGACY} does not exist; write it with \`legacy init\` first.`);
  });
});

describe("untouched legacy files", () => {
  const files = { "src/utils/a.ts": "export {};\n", "src/utils/b.ts": "export {};\n" };
  const legacy = new Set(["src/utils/a.ts", "src/utils/b.ts", "src/utils/c.ts"]);

  it("keeps the files equal to HEAD when the repository has no remote", () => {
    const repo = makeRepo(files);
    repo.write("src/utils/a.ts", "export const a = 1;\n");
    repo.write("src/utils/c.ts", "export {};\n");
    expect(untouchedLegacy(repo.root, legacy)).toEqual({ files: new Set(["src/utils/b.ts"]), findings: [] });
    expect(untouchedLegacy(repo.root, new Set())).toEqual({ files: new Set(), findings: [] });
  });

  it("judges against the merge base with the remote default branch, so a committed change still counts as touched", () => {
    const repo = makeRepo(files);
    repo.git("update-ref", "refs/remotes/origin/main", "HEAD");
    repo.write("src/utils/a.ts", "export const a = 1;\n");
    repo.git("commit", "-q", "-am", "Change a");
    expect(untouchedLegacy(repo.root, legacy)).toEqual({ files: new Set(["src/utils/b.ts", "src/utils/c.ts"]), findings: [] });
  });

  it("asks for the default branch's history when a remote exists but the merge base does not", () => {
    const repo = makeRepo(files);
    repo.git("remote", "add", "origin", "https://example.invalid/notes.git");
    const { files: untouched, findings } = untouchedLegacy(repo.root, legacy);
    expect(untouched).toEqual(new Set());
    expect(findings).toEqual([expect.objectContaining({ rule: "legacy-base-failed", file: "" })]);
    expect(findings[0]?.message).toContain("git fetch --unshallow origin");
  });
});
