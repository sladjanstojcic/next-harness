import { createHash } from "node:crypto";
import path from "node:path";
import vitestPlugin from "@vitest/eslint-plugin";
import { Linter } from "eslint";
import { describe, expect, it } from "vitest";
import { makeRepo } from "../testing/temp-repo.ts";
import { harnessRuleBlocks, usesVitestPlugin, VITEST_PLUGIN, WEAK_MATCHERS } from "./eslint-rules.ts";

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
 * the function limits, and again when preserve-caught-error and no-nested-ternary joined the first block; electron
 * again when console output was allowed in src/main/lib/log.ts alone, and electron
 * again when the contract in src/shared/ got a console message of its own; client-server again when its entries moved
 * from bin/ to the top of src/client/ and src/server/, and again when console output was allowed in each side's
 * lib/log.ts alone and src/shared/ took five Node built-ins, and again when that message stopped promising no I/O
 */
const BEFORE: Record<string, string> = {
  app: "2802c5017f8df307b567808f84c63b028e1bb1c5b7586fa1a128a3d6db0bacb1",
  "app with shadcn": "47d8830b18bc34c1db84a074082b8fb90675193ab3cfa486fee0c8c53241bfff",
  "app-root": "9846fbe9fc749fc388b6fc93ac9d93f2be37a28c2081dd3660178971685bad7e",
  "app-root with shadcn": "5fd225dd3622b5574d437fa6c898cfc3f1e9a9ae6e4e6122b27db3adc176f529",
  package: "abb32575786220a00816cee46ce13392a6275b4e8d26de6f0cf31a578eac6ca2",
  "package with shadcn": "abb32575786220a00816cee46ce13392a6275b4e8d26de6f0cf31a578eac6ca2",
  electron: "1832ad6d62756d6c60df0e6568d1243143cbd044566139fa94aa50aa9086af62",
  "electron with shadcn": "174034b5b9c362c32eb416ec64e39e801125ec6c98fe329d379220a0b746d0d1",
  spa: "acc51f2cba0addbdc4147630e770af32a9a1f76e1606f550cb1429bbf2242201",
  "spa with shadcn": "2c2b9f0faaad9103376692b2864fa4038cc74bef44ddb7218fad88ac766bba66",
  pocketbase: "96cfc1cfc3c705867a66955e45627c7be08c76f79bbca5f09c92cd68b7043d46",
  "pocketbase with shadcn": "96cfc1cfc3c705867a66955e45627c7be08c76f79bbca5f09c92cd68b7043d46",
  e2e: "ae361d856f1d60c8940bd99d77fbf8728f7f6a5db6518088207c00a225bcc470",
  "e2e with shadcn": "ae361d856f1d60c8940bd99d77fbf8728f7f6a5db6518088207c00a225bcc470",
  "electron with aliases": "6b84d68f683688698875902d67a8e5a22eb6e5ba679c564723758690ecea0cb6",
  service: "b3d5e0a9ba4e69a4ae3256a61162396ce57b26e3d7b3165a809d141a6c320422",
  "service with shadcn": "b3d5e0a9ba4e69a4ae3256a61162396ce57b26e3d7b3165a809d141a6c320422",
  "client-server": "b0ee673ff4926a44058ca5556290b56d1d340cf540b068db66054c922ec28ddb",
  "client-server with shadcn": "b0ee673ff4926a44058ca5556290b56d1d340cf540b068db66054c922ec28ddb",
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

describe("an error's cause and nested ternaries", () => {
  const OWN = ["preserve-caught-error", "no-nested-ternary"];
  const lint = (code: string, file: string, layout: (typeof LAYOUTS)[number] = "app"): string[] => {
    const blocks = harnessRuleBlocks(layout).map(({ files, ignores = [], rules }) => ({
      files,
      ignores,
      rules: Object.fromEntries(Object.entries(rules).filter(([rule]) => OWN.includes(rule))),
    }));
    const jsx = { files: ["**/*.{ts,tsx}"], languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } } };
    return new Linter().verify(code, [jsx, ...blocks], file).map((message) => message.ruleId ?? message.message);
  };
  const rethrow = (options: string): string => `try {\n  run();\n} catch (error) {\n  throw new Error("x"${options});\n}`;

  it("a rethrow without the caught error fails preserve-caught-error, in every layout and in tests", () => {
    for (const layout of LAYOUTS) expect(lint(rethrow(""), "src/a.ts", layout), layout).toEqual(["preserve-caught-error"]);
    expect(lint(rethrow(""), "src/a.test.ts")).toEqual(["preserve-caught-error"]);
    expect(lint(rethrow(", { cause: error }"), "src/a.ts")).toEqual([]);
  });

  it("a nested ternary fails no-nested-ternary, in .ts, inside JSX and in tests", () => {
    expect(lint("const v = a ? b : c ? d : e;", "src/a.ts")).toEqual(["no-nested-ternary"]);
    expect(lint("const v = <div>{a ? b : c ? d : e}</div>;", "src/a.tsx")).toEqual(["no-nested-ternary"]);
    expect(lint("const v = a ? b : c ? d : e;", "src/a.test.ts")).toEqual(["no-nested-ternary"]);
    expect(lint("const v = a ? b : c;", "src/a.ts")).toEqual([]);
  });
});

describe("tests that cannot fail", () => {
  const WEAK = "Assert the value itself (toBe, toEqual, toMatchObject); this matcher passes for almost any wrong value.";
  const lint = (code: string, file: string, layout: (typeof LAYOUTS)[number] = "app"): string[] => {
    const blocks = harnessRuleBlocks(layout, undefined, false, true).map(({ files, ignores = [], rules }) => ({
      files,
      ignores,
      rules: Object.fromEntries(Object.entries(rules).filter(([rule]) => rule.startsWith(`${VITEST_PLUGIN}/`))),
    }));
    const config = [{ files: ["**/*.{ts,tsx}"], plugins: { [VITEST_PLUGIN]: vitestPlugin } }, ...blocks];
    return new Linter().verify(code, config, file).map((message) => `${message.ruleId ?? "parse"}: ${message.message}`);
  };
  const NO_ASSERTION = 'import { it } from "vitest";\nit("runs", () => {\n  run();\n});\n';
  const HELPER = 'import { it } from "vitest";\nit("finds", () => {\n  expectFindings(result);\n});\n';
  const DEFINED = 'import { expect, it } from "vitest";\nit("is set", () => {\n  expect(value).toBeDefined();\n});\n';

  it("names the weak matchers and their modifier chains with one message", () => {
    expect(Object.keys(WEAK_MATCHERS).sort()).toEqual([
      "not.toBeDefined",
      "not.toBeFalsy",
      "not.toBeTruthy",
      "not.toBeUndefined",
      "rejects.not.toBeDefined",
      "rejects.not.toBeFalsy",
      "rejects.not.toBeTruthy",
      "rejects.not.toBeUndefined",
      "rejects.toBeDefined",
      "rejects.toBeFalsy",
      "rejects.toBeTruthy",
      "resolves.not.toBeDefined",
      "resolves.not.toBeFalsy",
      "resolves.not.toBeTruthy",
      "resolves.not.toBeUndefined",
      "resolves.toBeDefined",
      "resolves.toBeFalsy",
      "resolves.toBeTruthy",
      "toBeDefined",
      "toBeFalsy",
      "toBeTruthy",
    ]);
    expect(new Set(Object.values(WEAK_MATCHERS))).toEqual(new Set([WEAK]));
  });

  it("a test without an assertion fails expect-expect; one that asserts through a helper passes", () => {
    expect(lint(NO_ASSERTION, "src/a.test.ts")).toEqual(["harness-vitest/expect-expect: Test has no assertions"]);
    expect(lint(HELPER, "src/a.test.ts")).toEqual([]);
  });

  it("toBeDefined fails no-restricted-matchers with the message", () => {
    expect(lint(DEFINED, "src/modules/notes/domain/a.test.ts")).toEqual([`harness-vitest/no-restricted-matchers: ${WEAK}`]);
    expect(lint(DEFINED.replace("toBeDefined()", "toBe(1)"), "src/a.test.ts")).toEqual([]);
  });

  it("a weak matcher behind not, resolves or rejects fails too; not.toBeNull, which narrows a type, passes", () => {
    const flagged = ["expect(value).not.toBeTruthy()", "await expect(load()).resolves.toBeDefined()", "expect(value).not.toBeUndefined()"];
    for (const call of flagged) {
      expect(lint(DEFINED.replace("expect(value).toBeDefined()", call).replace("() =>", "async () =>"), "src/a.test.ts"), call).toEqual([
        `harness-vitest/no-restricted-matchers: ${WEAK}`,
      ]);
    }
    expect(lint(DEFINED.replace("toBeDefined()", "not.toBeNull()"), "src/a.test.ts")).toEqual([]);
  });

  it("leaves Playwright tests in e2e/ and the e2e and client-server layouts alone", () => {
    for (const code of [NO_ASSERTION, DEFINED]) {
      expect(lint(code, "e2e/login.test.ts")).toEqual([]);
      expect(lint(code, "tests/login.test.ts", "e2e")).toEqual([]);
      expect(lint(code, "test/unit.test.ts", "client-server")).toEqual([]);
    }
  });

  it("sets no rule of the plugin when the workspace has not installed it", () => {
    for (const layout of LAYOUTS) {
      const rules = harnessRuleBlocks(layout).flatMap((block) => Object.keys(block.rules));
      expect(
        rules.filter((rule) => rule.startsWith(`${VITEST_PLUGIN}/`)),
        layout,
      ).toEqual([]);
    }
  });

  it("asks the workspace whether the plugin resolves", () => {
    expect(usesVitestPlugin(path.resolve(import.meta.dirname, "../../.."))).toBe(true);
    expect(usesVitestPlugin(makeRepo().root)).toBe(false);
  });
});
