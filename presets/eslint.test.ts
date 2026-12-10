import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeRepo } from "../testing/temp-repo.ts";
import { harnessEslint } from "./eslint.ts";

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
