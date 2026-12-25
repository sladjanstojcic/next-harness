import path from "node:path";
import type { RepoFixture } from "../../testing/temp-repo.ts";

export const PRICE = "src/modules/pricing/domain/price.ts";
export const PRICE_TEST = "src/modules/pricing/domain/price.test.ts";
export const KILLING_CASES = "  expect(isAbove(10, 5)).toBe(true);\n  expect(isAbove(1, 5)).toBe(false);\n  expect(isAbove(5, 5)).toBe(false);\n";
export const isAbove = "export const isAbove = (price: number, limit: number): boolean => price > limit;\n";
export const priceTest = (cases: string): string =>
  `import { expect, it } from "vitest";\nimport { isAbove } from "./price";\n\nit("compares a price with the limit", () => {\n${cases}});\n`;

/** A remote whose main is the fixture's first commit, and a feature branch on top that holds `files`. */
export function onFeature(repo: RepoFixture, files: Record<string, string>): void {
  const remote = path.join(path.dirname(repo.root), "origin.git");
  repo.git("init", "-q", "--bare", remote);
  repo.git("remote", "add", "origin", remote);
  repo.git("push", "-q", "origin", "HEAD:refs/heads/main");
  repo.git("fetch", "-q", "origin");
  repo.git("checkout", "-q", "-b", "feature");
  for (const [file, text] of Object.entries(files)) repo.write(file, text);
  repo.git("add", "-A");
  repo.git("commit", "-q", "-m", "feature");
}

export function sandboxFiles(repo: RepoFixture): void {
  const body = priceTest(
    KILLING_CASES +
      `
      const here = (file: string) => existsSync(path.join(import.meta.dirname, "../../../..", file));
      expect(here(".env.example")).toBe(true);
      expect(here("dist/mac-arm64/Sample.app/Contents/Info.plist")).toBe(false);
      expect(here("dist/Sample.dmg")).toBe(false);
      expect(here("dist/Sample-setup.exe")).toBe(false);
      expect(here("dist/win-unpacked/resources/app.asar")).toBe(false);
      expect(here("dist/win-arm64-unpacked/resources/app.asar")).toBe(false);
      expect(here("dist/library.js")).toBe(true);
      expect(here(".env.local")).toBe(false);
      expect(here("nested/.env.test.local")).toBe(false);
      expect(here(".superpowers/session/notes.txt")).toBe(false);
      expect(here("nested/.superpowers/notes.txt")).toBe(false);
    `,
  );
  onFeature(repo, { [PRICE]: isAbove, [PRICE_TEST]: 'import { existsSync } from "node:fs";\nimport path from "node:path";\n' + body });
  for (const file of [
    "mac-arm64/Sample.app/Contents/Info.plist",
    "Sample.dmg",
    "Sample-setup.exe",
    "win-unpacked/resources/app.asar",
    "win-arm64-unpacked/resources/app.asar",
  ]) {
    repo.write(`dist/${file}`, "sample");
  }
  repo.write("dist/library.js", "export const sample = 1;");
  for (const file of [".env.example", ".env.local", "nested/.env.test.local", ".superpowers/session/notes.txt", "nested/.superpowers/notes.txt"]) {
    repo.write(file, "SAMPLE=1\n");
  }
}

/** The files of a project whose installed Stryker instrumenter is `source`. */
export function withInstrumenter(source: string): Record<string, string> {
  const instrumenter = "node_modules/@stryker-mutator/instrumenter";
  return {
    "package.json": '{ "name": "notes" }\n',
    "node_modules/.bin/stryker": "",
    [`${instrumenter}/package.json`]: '{ "name": "@stryker-mutator/instrumenter", "main": "index.js" }\n',
    [`${instrumenter}/index.js`]: source,
  };
}

/** An instrumenter that finds `count` mutants in the first file it gets. */
export const countingInstrumenter = (count: number): string =>
  `exports.Instrumenter = class { async instrument([{ name }]) { return { mutants: Array(${String(count)}).fill({ fileName: name }) }; } };\n`;
