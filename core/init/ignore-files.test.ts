import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { WorkspaceEntry } from "../../config.ts";
import { makeRepo } from "../../testing/temp-repo.ts";
import { rootIgnoreSteps } from "./ignore-files.ts";
import { initHarness } from "./init.ts";

const APP: WorkspaceEntry = { path: "", shape: "next-modules", tools: "eslint-prettier", next: true };
const pocketbaseAt = (folder: string): WorkspaceEntry => ({ path: folder, shape: "pocketbase", tools: "oxc", next: false });
const APP_LINES = "pnpm-lock.yaml\nsrc/shared/ui\nsrc/backend/*.types.ts\nsrc/backend/*-types.ts\n.next\n";
const HARNESS_LINES = "tooling/harness\nharness.config.ts\n";

/** The root .prettierignore step for an app at the root with pocketbase folders, applied to a project holding `existing`. */
function prettierStep(existing: string | undefined, folders: readonly string[] = ["pocketbase"]) {
  const repo = makeRepo({ "package.json": "{}\n", ...(existing === undefined ? {} : { ".prettierignore": existing }) });
  const step = rootIgnoreSteps(repo.root, [APP, ...folders.map(pocketbaseAt)]).find((each) => each.target === ".prettierignore");
  step?.apply?.();
  return { step, text: repo.read(".prettierignore") };
}

describe("a pocketbase folder is ignored at the root only", () => {
  it("writes the folder anchored, so a nested folder of the same name is still formatted", () => {
    const { step, text } = prettierStep(undefined);
    expect(step?.status).toBe("created");
    expect(text).toBe(`${APP_LINES}/pocketbase\n${HARNESS_LINES}`);
  });

  it("anchors the unanchored line an older init wrote, in place, and names the change", () => {
    const { step, text } = prettierStep(`build\n${APP_LINES}pocketbase\n${HARNESS_LINES}`);
    expect(step?.status).toBe("updated");
    expect(step?.detail).toBe("pocketbase → /pocketbase");
    expect(text).toBe(`build\n${APP_LINES}/pocketbase\n${HARNESS_LINES}`);
  });

  it("keeps `pocketbase/`, a line no init wrote, unchanged", () => {
    const existing = `${APP_LINES}pocketbase/\n${HARNESS_LINES}`;
    const { step, text } = prettierStep(existing);
    expect(step?.status).toBe("unchanged");
    expect(text).toBe(existing);
  });

  it("keeps a bare line beside the anchored one: then the bare line is the user's", () => {
    const existing = `${APP_LINES}/pocketbase\npocketbase\n${HARNESS_LINES}`;
    const { step, text } = prettierStep(existing);
    expect(step?.status).toBe("unchanged");
    expect(text).toBe(existing);
  });

  it("leaves an anchored line, and a user's own unanchored line, as they are", () => {
    for (const existing of [`build\n${APP_LINES}/pocketbase\n${HARNESS_LINES}`, `build\n${APP_LINES}/pocketbase/\n${HARNESS_LINES}`]) {
      const { step, text } = prettierStep(existing);
      expect(step?.status).toBe("unchanged");
      expect(text).toBe(existing);
    }
  });

  it("keeps a nested folder's line, which gitignore syntax already anchors, without rewriting it", () => {
    const existing = `${APP_LINES}apps/pocketbase\n${HARNESS_LINES}`;
    const { step, text } = prettierStep(existing, ["apps/pocketbase"]);
    expect(step?.status).toBe("unchanged");
    expect(text).toBe(existing);
    expect(prettierStep(undefined, ["apps/pocketbase"]).text).toBe(`${APP_LINES}/apps/pocketbase\n${HARNESS_LINES}`);
  });
});

describe("a project from the template stops checking the harness as its own code", () => {
  const template = (file: string): string => fs.readFileSync(path.resolve(import.meta.dirname, "../../../..", file), "utf8");
  /** The template's ESLint, Knip and Vitest configs, which check and test the harness, in a repository with or without the subtree record. */
  function fromTemplate(subtree: boolean) {
    const repo = makeRepo({
      "package.json": '{\n  "name": "product"\n}\n',
      "tsconfig.json": '{\n  "compilerOptions": { "allowImportingTsExtensions": true, "paths": { "@/*": ["./src/*"] } }\n}\n',
      "eslint.config.ts": template("eslint.config.ts"),
      "knip.config.ts": template("knip.config.ts"),
      "vitest.config.ts": template("vitest.config.ts"),
    });
    repo.git("config", "--unset", "core.hooksPath");
    if (subtree)
      repo.git("commit", "-q", "--allow-empty", "-m", "Squashed 'tooling/harness/' content\n\ngit-subtree-dir: tooling/harness\ngit-subtree-split: 0123abc");
    const result = initHarness(repo.root, { force: false, starter: false });
    expect(result.ok, result.report).toBe(true);
    return { repo, exclude: (JSON.parse(repo.read("tsconfig.json")) as { exclude?: string[] }).exclude ?? [] };
  }

  it("gives a project with the harness as its subtree the presets' defaults, and leaves the harness out of its type check", () => {
    const { repo, exclude } = fromTemplate(true);
    expect(repo.read("eslint.config.ts")).toBe(template("eslint.config.ts").replace(', harness: "lint"', ""));
    expect(repo.read("knip.config.ts")).toBe(
      template("knip.config.ts")
        .replace('{ harness: "analyse" }', "")
        .replace(/^ {4}"tooling\/harness\/.*\n/gm, ""),
    );
    expect(repo.read("vitest.config.ts")).toBe(
      'import { harnessVitest } from "./tooling/harness/presets/vitest.ts";\n\nexport default harnessVitest({ passWithNoTests: false });\n',
    );
    expect(exclude).toEqual([
      "node_modules",
      "tooling/harness",
      "eslint.config.ts",
      "prettier.config.ts",
      "vitest.config.ts",
      "knip.config.ts",
      "playwright.config.ts",
    ]);
    expect(repo.read(".prettierignore")).toContain(HARNESS_LINES);
  });

  it("leaves the harness's own repository checking the harness, with no subtree record", () => {
    const { repo, exclude } = fromTemplate(false);
    expect(repo.read("eslint.config.ts")).toBe(template("eslint.config.ts"));
    expect(repo.read("knip.config.ts")).toBe(template("knip.config.ts"));
    expect(repo.read("vitest.config.ts")).toBe(template("vitest.config.ts"));
    expect(exclude).toEqual([]);
  });
});
