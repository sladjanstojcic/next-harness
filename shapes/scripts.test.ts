import { describe, expect, it } from "vitest";
import { checkPath, resolveHarness } from "../core/path-check.ts";
import { makeRepo } from "../testing/temp-repo.ts";

const CONFIG = `export default { workspaces: [{ path: "apps/web", shape: "next-modules" }, { path: "scripts", shape: "scripts", test: "test" }] };\n`;

describe("scripts shape", () => {
  it("takes scripts, their tests and its own configs directly in the folder, and nothing else", () => {
    const repo = makeRepo({ "harness.config.ts": CONFIG });
    const harness = resolveHarness(repo.root);
    const verdict = (file: string): string => {
      const result = checkPath(`scripts/${file}`, harness);
      return result.ok ? "ok" : result.rule;
    };
    const taken = ["release.ts", "release.test.ts", "release.test-d.ts", "fake-registry.fixture.ts", "sync-env-2.ts", "seed-db.sh", "import.py", "verify.sql"];
    const configs = ["package.json", "tsconfig.json", "eslint.config.ts", "prettier.config.ts", ".prettierignore", "vitest.config.ts", "README.md"];
    expect([...taken, ...configs].map(verdict)).toEqual([...taken, ...configs].map(() => "ok"));
    const denied = ["Release.ts", "release_notes.ts", "release.spec.ts", ".hidden.ts", "release/publish.ts", "src/main.ts"];
    expect(denied.map(verdict)).toEqual(denied.map(() => "unknown-root"));
    expect(verdict("release.js")).toBe("js-file");
    const nested = checkPath("scripts/release/publish.ts", harness);
    expect(nested.ok ? "" : nested.reason).toContain("(scripts layout)");
  });
});
