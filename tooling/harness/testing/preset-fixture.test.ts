import { describe, expect, it } from "vitest";
import { normaliseProbes, run, withPresetLines } from "./preset-fixture.ts";

const IMPORT = 'import { harnessEslint } from "./tooling/harness/presets/eslint.ts";';

describe("withPresetLines", () => {
  it("puts the import first and the spread as the last entry of the exported array", () => {
    const report = `Add to eslint.config.mjs:\n  ${IMPORT}\n  ...harnessEslint(),\n`;
    expect(withPresetLines("export default [\n  base,\n];\n", report)).toBe(`${IMPORT}\nexport default [\n  base,\n  ...harnessEslint(),\n];\n`);
  });

  it("puts the two printed lines in place of the config's own export of a variable", () => {
    const report = `  ${IMPORT}\n  const config = [...eslintConfig, ...harnessEslint()];\n  export default config;\n`;
    expect(withPresetLines("const eslintConfig = [base];\nexport default eslintConfig;\n", report)).toBe(
      `${IMPORT}\nconst eslintConfig = [base];\nconst config = [...eslintConfig, ...harnessEslint()];\nexport default config;\n`,
    );
  });

  it("fails when init printed no ESLint lines", () => {
    expect(() => withPresetLines("export default [];\n", "Nothing to add.")).toThrow("init printed no ESLint lines");
  });
});

describe("normaliseProbes", () => {
  it("names each random probe of the config runner by its template and keeps any other argument", () => {
    const text = 'node eslint-config-runner.ts src/modules/x7k2/x7k2.ts src/app/q9/q9.tsx other/path.ts"';
    expect(normaliseProbes(text)).toBe('node eslint-config-runner.ts src/modules/<probe>/<probe>.ts src/app/<probe>/<probe>.tsx other/path.ts"');
  });
});

describe("run", () => {
  it("throws when the tool is not installed", () => {
    expect(() => run(import.meta.dirname, "no-such-tool", [])).toThrow("ENOENT");
  });
});
