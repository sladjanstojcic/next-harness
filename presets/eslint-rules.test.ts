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
 * function limits came, again when no-unnecessary-type-assertion joined the typed rules, and again when type tests left
 * the function limits
 */
const BEFORE: Record<string, string> = {
  app: "4a6fe15fc1b4369a1345ed693451bc7f11132553760624e70f0143b3f73879b2",
  "app with shadcn": "7f20b95b18eac91243863d63f7c9c414024922beb4068df173fa6921de79f33a",
  "app-root": "a984b2053b67ce1867738fc9ccb25649dc1683089f0277e029ad65f4fb833d73",
  "app-root with shadcn": "b4cf18d6e601292de7732e95879fdd7d4b69861c408b919e89677ce020650971",
  package: "e17b8b57c20837d33b01bcedf56b9db911a386ff274a0e9a40f41090f334f885",
  "package with shadcn": "e17b8b57c20837d33b01bcedf56b9db911a386ff274a0e9a40f41090f334f885",
  electron: "5391311507050640ec2c3aa9874486af6f51b7348927912d42152ad8615f1770",
  "electron with shadcn": "36b7b8fdae78c6265ff012465b0afa8255b1ab6f97c09e6baff2adc4c86a40b0",
  spa: "cccc7ad0d6682e289ec968899e4935f426ed683bb8b75436c8c8e3254fbd34b5",
  "spa with shadcn": "3a8c5645404470fc67a34080c801faafae6ed42a4ad2e815fb4558461ab142cb",
  pocketbase: "5ce07dd8f5fbf34e0043c8cfd5e4a3f53d701261a63c22dbb9cbbddedb1366d7",
  "pocketbase with shadcn": "5ce07dd8f5fbf34e0043c8cfd5e4a3f53d701261a63c22dbb9cbbddedb1366d7",
  e2e: "e21833a6be3337fd82af3aed89b865c026cf312809927cb40528f7235ef4c54d",
  "e2e with shadcn": "e21833a6be3337fd82af3aed89b865c026cf312809927cb40528f7235ef4c54d",
  "electron with aliases": "06f146e232d78e7f9850c48bfc9540fbea330a40e9e38d3586067f16109eb5db",
  service: "4794f76fa24b1329b689ac36946f2ad32a748214a356b842f6e0e48727095eed",
  "service with shadcn": "4794f76fa24b1329b689ac36946f2ad32a748214a356b842f6e0e48727095eed",
  "client-server": "d5d96f975b24d21c818bd722b0a6d37579d7bdec59430418c46a73120fc072f3",
  "client-server with shadcn": "d5d96f975b24d21c818bd722b0a6d37579d7bdec59430418c46a73120fc072f3",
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
    expect(lint(nested(5), "src/a.test-d.ts")).toEqual([]);
    expect(lint(nested(5), "tests/a.spec.ts", "e2e")).toEqual([]);
    expect(lint(nested(5), "tests/a.setup.ts", "e2e")).toEqual([]);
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
