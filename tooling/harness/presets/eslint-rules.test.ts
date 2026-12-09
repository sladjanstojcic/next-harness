import { createHash } from "node:crypto";
import { Linter } from "eslint";
import { describe, expect, it } from "vitest";
import { harnessRuleBlocks } from "./eslint-rules.ts";

const LAYOUTS = ["app", "app-root", "package", "electron", "spa", "pocketbase", "e2e", "service", "client-server"] as const;
const ALIASES = { renderer: ["@/", "@renderer/"], contract: ["@shared/", "@contract/"], paths: {} };

/**
 * The sha256 of each layout's JSON-encoded rule blocks: the first five from the code at 5602b2b, before the pocketbase
 * layout; pocketbase and e2e from 5db9446, before the service layout. Each was re-hashed when the type-test
 * (`*.test-d.ts`) block was added, the only change to any of them. service from d7a79f3, before the client-server
 * layout, and client-server as that layout was added, re-hashed when no-console was limited to src/client/ and src/shared/,
 * again when its test exemptions moved to test/** and node:test's calls became known safe, and again when it lost its
 * folder for adapter casts, and every layout re-hashed when max-lines stopped counting comments and again when the
 * function limits came, and again when no-unnecessary-type-assertion joined the typed rules
 */
const BEFORE: Record<string, string> = {
  app: "cc6cefe81e181bf7eae110ce628d26c2161b82bf0f2384f4248d7039baff90c7",
  "app with shadcn": "8959f3d046581d712100ef9e1c7ece52df9118d86898323b6691cc2a5421d354",
  "app-root": "4417e16428816fba6be056195f8b5b0bae26acdf26c00cf7038671886a86cc5f",
  "app-root with shadcn": "0710b396b19e854a7484f0cc3c719edb21ca325d8fe09b9645d207e1c6929074",
  package: "5508894d0f43da4f180ff18102cf98a59d8bb0ae8c28d2cd39389ea7f1ae824d",
  "package with shadcn": "5508894d0f43da4f180ff18102cf98a59d8bb0ae8c28d2cd39389ea7f1ae824d",
  electron: "f74f76c58500229be9e2bcbcd2b1d6c0384f5e3892317d8fdbaf64c32c8f6519",
  "electron with shadcn": "d40e3937dff115cddfd07907cb31f1adbaff517037b7cbb015927f4254f8584a",
  spa: "78b33b009c8ac5db59ca52a7baceaa7e63b27fec3a523e1e9734d3201b47884f",
  "spa with shadcn": "390e47785d36c146e0e89e37c94cf32272a5d86477a76f2fc2505ddeaa70518f",
  pocketbase: "ea9bd54887a535979063d9d3ad533d7d732fe679de2b0fdf3de136b739adb48f",
  "pocketbase with shadcn": "ea9bd54887a535979063d9d3ad533d7d732fe679de2b0fdf3de136b739adb48f",
  e2e: "f43c194644110c03b898029b7ad644eb510606a44405affbd05ad7d73aa1d317",
  "e2e with shadcn": "f43c194644110c03b898029b7ad644eb510606a44405affbd05ad7d73aa1d317",
  "electron with aliases": "5b3aeb74b5866e463f9a8866558ef824c0498aaf14e41fe0099d2707e8f15724",
  service: "24be0da42fbe2eb92b9746d99a80caa0aeeac070d65f297d2a9ba0f47474bb36",
  "service with shadcn": "24be0da42fbe2eb92b9746d99a80caa0aeeac070d65f297d2a9ba0f47474bb36",
  "client-server": "15d0fb7cfebfb440735a0d0af82101fc7592d17c9ce5c9f9c2314b07797a11b3",
  "client-server with shadcn": "15d0fb7cfebfb440735a0d0af82101fc7592d17c9ce5c9f9c2314b07797a11b3",
};

const sha = (value: unknown): string => createHash("sha256").update(JSON.stringify(value)).digest("hex");

describe("the rule blocks of each layout", () => {
  const now: Record<string, string> = {
    ...Object.fromEntries(
      LAYOUTS.flatMap((layout) => [
        [layout, sha(harnessRuleBlocks(layout))],
        [`${layout} with shadcn`, sha(harnessRuleBlocks(layout, undefined, true))],
      ]),
    ),
    "electron with aliases": sha(harnessRuleBlocks("electron", ALIASES)),
  };

  it.each(Object.keys(BEFORE))("%s stays exactly as it was", (layout) => {
    expect(now[layout], `the rule blocks of ${layout} changed`).toBe(BEFORE[layout]);
  });

  it("covers every case it hashes", () => {
    expect(Object.keys(now).sort()).toEqual(Object.keys(BEFORE).sort());
  });
});

describe("max-lines", () => {
  const [first] = harnessRuleBlocks("app");
  const lint = (code: string): string[] =>
    new Linter().verify(code, [{ rules: { "max-lines": first?.rules?.["max-lines"] ?? "off" } }]).map((message) => message.ruleId ?? "parse");
  const code = (lines: number, name = "value"): string[] =>
    Array.from({ length: lines }, (_, index) => `export const ${name}${String(index)} = ${String(index)};`);

  it("max-lines skips comments", () => {
    const commented = [...code(240), ...Array.from({ length: 20 }, () => "// why this value holds")];
    expect(lint(commented.join("\n"))).toEqual([]);
    expect(lint(code(251).join("\n"))).toEqual(["max-lines"]);
    expect(lint([...code(120), ...Array.from({ length: 11 }, () => ""), ...code(120, "total")].join("\n"))).toEqual(["max-lines"]);
  });
});

describe("function size and nesting", () => {
  const STRUCTURE = ["max-depth", "max-params", "complexity", "max-lines-per-function"];
  const lint = (code: string, file: string, layout: (typeof LAYOUTS)[number] = "app"): string[] => {
    const blocks = harnessRuleBlocks(layout).filter(({ rules }) => STRUCTURE.some((rule) => rules[rule] !== undefined));
    return new Linter().verify(code, [{ files: ["**/*.{ts,tsx}"] }, ...blocks], file).map((message) => message.ruleId ?? message.message);
  };
  const nested = (depth: number): string => `function nested(a) {\n${"if (a) {\n".repeat(depth)}${"}\n".repeat(depth)}}`;
  const params = (count: number): string => `function many(${Array.from({ length: count }, (_, index) => `p${String(index)}`).join(", ")}) {}`;
  const branches = (complexity: number): string =>
    `function pick(a) {\n${Array.from({ length: complexity - 1 }, (_, index) => `  if (a === ${String(index)}) return ${String(index)};`).join("\n")}\n  return -1;\n}`;
  /** A function of `lines` counted lines, with a blank line and a comment after each, which the rule skips. */
  const long = (lines: number): string =>
    `function long() {\n${Array.from({ length: lines - 2 }, (_, index) => `  const v${String(index)} = ${String(index)};\n\n  // why\n`).join("")}}`;

  it("5-deep nesting fails max-depth", () => {
    expect(lint(nested(5), "src/a.ts")).toEqual(["max-depth"]);
    expect(lint(nested(4), "src/a.tsx")).toEqual([]);
  });

  it("6 parameters fail max-params", () => {
    expect(lint(params(6), "src/a.tsx")).toEqual(["max-params"]);
    expect(lint(params(5), "src/a.ts")).toEqual([]);
  });

  it("complexity 21 fails complexity", () => {
    expect(lint(branches(21), "src/a.ts")).toEqual(["complexity"]);
    expect(lint(branches(20), "src/a.ts")).toEqual([]);
  });

  it("an 81-line .ts function fails max-lines-per-function, blank lines and comments skipped", () => {
    expect(lint(long(81), "src/a.ts")).toEqual(["max-lines-per-function"]);
    expect(lint(long(80), "src/a.ts")).toEqual([]);
    for (const layout of LAYOUTS) expect(lint(long(81), "src/b.ts", layout), layout).toEqual(["max-lines-per-function"]);
  });

  it("the same function in .tsx and in .test.ts passes, and tests are exempt from all four", () => {
    expect(lint(long(81), "src/a.tsx")).toEqual([]);
    expect(lint(long(81), "src/a.test.ts")).toEqual([]);
    expect(lint([nested(5), params(6), branches(21)].join("\n"), "src/a.test.tsx")).toEqual([]);
    expect(lint(nested(5), "test/a.ts", "client-server")).toEqual([]);
  });
});

describe("no-unnecessary-type-assertion", () => {
  it("every layout sets no-unnecessary-type-assertion with the typed rules", () => {
    for (const layout of LAYOUTS) {
      const [typed] = harnessRuleBlocks(layout);
      expect(typed?.rules["@typescript-eslint/no-floating-promises"], layout).toBe("error");
      expect(typed?.rules["@typescript-eslint/no-unnecessary-type-assertion"], layout).toBe("error");
    }
  });
});
