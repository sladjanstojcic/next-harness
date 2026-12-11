import { describe, expect, it } from "vitest";
import { withPresetLines } from "./electron-repo.ts";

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
