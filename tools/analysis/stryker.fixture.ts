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
