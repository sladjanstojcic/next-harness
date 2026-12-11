import { describe, expect, it } from "vitest";
import { checkPath, resolveHarness } from "../core/path-check.ts";
import { doubleCast, harnessRuleBlocks, workarounds } from "../presets/eslint-rules.ts";
import { PACKAGE_PROBES } from "../shapes/package.ts";
import { eslintPreset, eslintPresetLines, expectedRules } from "../tools/eslint/eslint-preset.ts";
import { turboRepo } from "./repos/turbo-repo.ts";

const PKG = "packages/billing";
const WORKSPACE = { path: PKG, shape: "package", next: false } as const;

describe("the package ESLint preset", () => {
  it("probes each folder and extension, an area level, a test and the entry files", () => {
    expect(PACKAGE_PROBES.map((probe) => probe.replaceAll("{name}", "N"))).toEqual([
      "src/components/N.ts",
      "src/components/N.tsx",
      "src/server/N.ts",
      "src/domain/N.ts",
      "src/components/N/N.tsx",
      "src/server/N/N.ts",
      "src/domain/N/N.ts",
      "src/domain/N.test.ts",
      "src/hooks/use-N.ts",
      "src/hooks/use-N.tsx",
      "src/hooks/N/use-N.ts",
      "src/lib/N.ts",
      "src/lib/N/N.ts",
      "src/index.ts",
      "src/server.ts",
      "src/schemas.ts",
      "src/types.ts",
    ]);
    const probes = eslintPreset("/repo/packages/billing", WORKSPACE, () => "n").command.slice(3);
    expect(probes).toEqual(PACKAGE_PROBES.map((probe) => probe.replaceAll("{name}", "n")));
    const harness = resolveHarness(turboRepo().root);
    for (const probe of probes) expect(checkPath(`${PKG}/${probe}`, harness), probe).toEqual({ ok: true });
  });

  it("holds the general rules everywhere, allows adapter casts in src/server/ and keeps src/domain/ pure", () => {
    const settings = (probe: string) => expectedRules(probe, "package");
    const selectors = (rule: unknown) => (Array.isArray(rule) ? rule.slice(1).map((entry: { selector: string }) => entry.selector) : []);
    expect(settings("src/lib/a.ts")["@typescript-eslint/no-explicit-any"]).toBe("error");
    expect(selectors(settings("src/lib/a.ts")["no-restricted-syntax"])).toEqual(selectors(["error", ...workarounds, doubleCast]));
    expect(settings("src/lib/a.ts")["@typescript-eslint/no-unsafe-type-assertion"]).toBe("error");
    expect(settings("src/server/a.ts")["@typescript-eslint/no-unsafe-type-assertion"]).toBeUndefined();
    expect(settings("src/server.ts")["@typescript-eslint/no-unsafe-type-assertion"]).toBe("error");
    for (const probe of ["src/domain/a.ts", "src/domain/a/a.ts"]) {
      const imports = JSON.stringify(settings(probe)["no-restricted-imports"]);
      expect(imports, probe).toMatch(/^\["error",\{"paths":\["[^\]]*"fs"[^\]]*"server-only"\],"patterns":\[.*Keep src\/domain\/ pure/);
    }
    expect(settings("src/domain/a.test.ts")["no-restricted-imports"]).toBeUndefined();
    expect(settings("src/components/a.tsx")["no-restricted-imports"]).toBeUndefined();
    expect(expectedRules("src/domain/a.ts")["no-restricted-imports"]).toBeUndefined();
    expect(JSON.stringify(harnessRuleBlocks("package"))).not.toContain("src/modules");
  });

  it("prints the package layout in the lines for a kept config", () => {
    expect(eslintPresetLines(WORKSPACE, "export default [];\n")).toEqual([
      'import { harnessEslint } from "../../tooling/harness/presets/eslint.ts";',
      '...harnessEslint({ root: import.meta.dirname, layout: "package" }),',
    ]);
    expect(eslintPresetLines(WORKSPACE, 'import tseslint from "typescript-eslint";\n')[1]).toContain('layout: "package", base: false');
  });
});
