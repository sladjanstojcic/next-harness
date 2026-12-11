import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { run } from "../preset-fixture.ts";
import { adoptedElectron, DESK_APP, ELECTRON_CONFIG, electronProject, withPresetLines } from "./electron-repo.ts";

const IMPORT = 'import { harnessEslint } from "./tooling/harness/presets/eslint.ts";';
const REPORT = `Add to eslint.config.mjs:\n  ${IMPORT}\n  ...harnessEslint(),\n`;

describe("withPresetLines", () => {
  it("adds the spread as the last argument of the exported call, after a comma it adds", () => {
    expect(withPresetLines("export default defineConfig(\n  base\n);\n", REPORT)).toBe(
      `${IMPORT}\nexport default defineConfig(\n  base,\n  ...harnessEslint(),\n);\n`,
    );
  });

  it("keeps a trailing comma the config already has", () => {
    expect(withPresetLines("export default defineConfig(\n  base,\n);\n", REPORT)).toBe(
      `${IMPORT}\nexport default defineConfig(\n  base,\n  ...harnessEslint(),\n);\n`,
    );
  });

  it("fails when init printed no ESLint lines", () => {
    expect(() => withPresetLines("export default defineConfig();\n", "Nothing to add.")).toThrow("init printed no ESLint lines");
  });
});

describe("electronProject", () => {
  it("installs the template's packages, the transitive ones and the stubs, and git ignores node_modules", () => {
    const repo = electronProject({ ...DESK_APP, ".gitignore": "out\n" });
    expect(repo.read("harness.config.ts")).toBe(ELECTRON_CONFIG);
    for (const name of ["typescript", "@types/node", "vite", "electron/package.json"])
      expect(fs.existsSync(path.join(repo.root, "node_modules", name)), name).toBe(true);
    const build = spawnSync(path.join(repo.root, "node_modules/.bin/electron-vite"), ["build"], { cwd: repo.root, encoding: "utf8" });
    expect(build.status, build.stderr).toBe(0);
    expect(fs.existsSync(path.join(repo.root, "out/main/index.js"))).toBe(true);
    expect(repo.git("status", "--porcelain")).not.toContain("node_modules");
  });
});

describe("adoptedElectron", () => {
  it("adds init's tools to package.json beside the project's own versions and the preset lines to its ESLint config, formatted", () => {
    const repo = adoptedElectron(DESK_APP);
    const manifest = JSON.parse(repo.read("package.json")) as { devDependencies: Record<string, string> };
    expect(manifest.devDependencies).toMatchObject({ "dependency-cruiser": "18.7.2", jscpd: "5.4.2", knip: "6.44.1", vitest: "^5.1.0" });
    const eslint = repo.read("eslint.config.mjs");
    expect(eslint.startsWith("import { harnessEslint } from './tooling/harness/presets/eslint.ts'\n")).toBe(true);
    expect(eslint).toMatch(/ {2}eslintConfigPrettier,\n {2}\.\.\.harnessEslint\(\{[^\n]*\}\)\n\)\n$/);
    const check = run(repo.root, "prettier", ["--check", "eslint.config.mjs", "package.json"]);
    expect(check.status, check.output).toBe(0);
  }, 120_000);
});
