import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeRepo } from "../testing/temp-repo.ts";
import { PLAYWRIGHT_OUTPUT } from "./e2e.ts";
import { harnessEslint, type EslintEntry } from "./eslint.ts";
import type { PresetLayout } from "./eslint-rules.ts";
import { isRecord } from "./workspace/load-tool.ts";

afterEach(() => vi.unstubAllEnvs());

/** A workspace with the template's tools and no React of its own; `react` gives it one at that version. */
function workspace(react?: string): string {
  const { root } = makeRepo();
  const template = path.resolve(import.meta.dirname, "../../../node_modules");
  fs.mkdirSync(path.join(root, "node_modules"));
  for (const name of fs.readdirSync(template).filter((entry) => entry !== "react" && entry !== ".bin"))
    fs.symlinkSync(path.join(template, name), path.join(root, "node_modules", name), "dir");
  if (react !== undefined) {
    fs.mkdirSync(path.join(root, "node_modules/react"), { recursive: true });
    fs.writeFileSync(path.join(root, "node_modules/react/package.json"), JSON.stringify({ name: "react", version: react }));
  }
  return root;
}

describe("the React version in the ESLint preset", () => {
  it("states the version of the React the workspace resolves, so eslint-plugin-react does not detect it under ESLint 10", () => {
    expect(harnessEslint({ root: workspace("19.2.0") }).at(-1)).toEqual({ settings: { react: { version: "19.2.0" } } });
  });

  it("states none in a workspace without React", () => {
    expect(harnessEslint({ root: workspace() }).some((entry) => "settings" in entry)).toBe(false);
  });
});

const DISABLE_TYPE_CHECKED = "typescript-eslint/disable-type-checked";
const ignoresOf = (entries: EslintEntry[]): unknown => entries.find((entry) => entry.files === undefined && Array.isArray(entry.ignores))?.ignores;
const parsers = (entries: EslintEntry[]): number =>
  entries.filter((entry) => isRecord(entry.languageOptions) && entry.languageOptions.parser !== undefined).length;

describe("the ESLint preset's options", () => {
  it.each([
    ["app", [], ["dist/**", "pb_data/**"]],
    ["spa", ["dist/**"], ["pb_data/**"]],
    ["pocketbase", ["dist/**", "pb_data/**"], []],
    ["e2e", PLAYWRIGHT_OUTPUT.map((folder) => `${folder}/**`), ["dist/**"]],
  ] as const)("ignores the build output of the %s layout", (layout, ignored, linted) => {
    const root = workspace();
    const ignores = ignoresOf(harnessEslint({ root, layout }));
    expect(ignores).toEqual(expect.arrayContaining([...ignored]));
    for (const folder of linted) expect(ignores).not.toContain(folder);
  });

  it("lints harness.config.ts without types where the tsconfig projects leave it out", () => {
    const root = workspace();
    const untyped = (layout: PresetLayout): unknown => harnessEslint({ root, layout }).find((entry) => entry.name === DISABLE_TYPE_CHECKED)?.files;
    expect(untyped("spa")).toContain("harness.config.ts");
    expect(untyped("app")).not.toContain("harness.config.ts");
  });

  it("lints drizzle.config.ts without types in every layout, since a service's or package's tsconfig names only src/", () => {
    const root = workspace();
    for (const layout of ["app", "service", "package"] as const) {
      expect(harnessEslint({ root, layout }).find((entry) => entry.name === DISABLE_TYPE_CHECKED)?.files).toContain("drizzle.config.ts");
    }
  });

  it("adds no parser of its own when the project's config brings its base", () => {
    const root = workspace();
    expect(parsers(harnessEslint({ root }))).toBe(2);
    expect(parsers(harnessEslint({ root, base: false }))).toBe(0);
    expect(harnessEslint({ root, base: false }).some((entry) => entry.name === "@eslint/js/recommended")).toBe(false);
  });

  it("lints the harness with types in its own repository", () => {
    const root = workspace();
    const entries = harnessEslint({ root, harness: "lint" });
    expect(ignoresOf(entries)).not.toContain("tooling/harness/**");
    expect(entries.some((entry) => entry.name === DISABLE_TYPE_CHECKED)).toBe(false);
    expect(ignoresOf(harnessEslint({ root }))).toContain("tooling/harness/**");
  });

  it("turns the typed rules off for every file in a fast lint", () => {
    const root = workspace();
    const everywhere = (entries: EslintEntry[]): boolean => entries.some((entry) => entry.name === DISABLE_TYPE_CHECKED && entry.files === undefined);
    expect(everywhere(harnessEslint({ root }))).toBe(false);
    vi.stubEnv("HARNESS_FAST_LINT", "1");
    expect(everywhere(harnessEslint({ root }))).toBe(true);
  });
});
