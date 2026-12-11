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
 * lib/log.ts alone and src/shared/ took five Node built-ins, and again when that message stopped promising no I/O;
 * every layout but client-server again when fixtures (`*.fixture.ts`) took the test exemptions; client-server again when
 * its tests moved beside their source on Vitest, took the other layouts' test exemptions and may import the entry they run;
 * every layout again when type tests (`*.test-d.ts`) took the test exemptions, and client-server again when its tests
 * kept the rule against importing the other side; pocketbase again when its typed require named a module's index.js
 */
const BEFORE: Record<string, string> = {
  app: "a8ec768c0c4b31ecba15f61d35e6a5896a40b3f4e32c4796509417ccc66d8aa7",
  "app with shadcn": "eddcecfe5779ed52b047c96b09621347db1e8c4a9cccfe68a918efab28112f72",
  "app-root": "9bdee425aab4fa346d70ca93c207a9eb7731fa382ba2457625a242681bd9dc4c",
  "app-root with shadcn": "2ed7676b9f75324d3e66708083362b02bae7d20511cb5c5e523e9a62cfc90cd1",
  package: "ff396c3800b284909fbe46f2dd72fdfbb8875e32849a9a771ff73031fc26ebca",
  "package with shadcn": "ff396c3800b284909fbe46f2dd72fdfbb8875e32849a9a771ff73031fc26ebca",
  electron: "d5f9b232bde7619f85e36f19ff6dcaeab252447ac687d0faf98730c9ad0f1fa7",
  "electron with shadcn": "fa06d9147a294880636a42c91c780f207c6edf4002361f335e492077e04dc161",
  spa: "1513d37a2a791ac599b7b10b4d884d293f1b6c889be3c069bb41c068bc0e8ca4",
  "spa with shadcn": "bb2af36e365f8d1bd91711b0659a2d6a3ab4ca68b416d0bfc80be8c70fa4ede4",
  pocketbase: "feb996ac62f459c5450e7c9e92c218df63c020868d937a74cfcb0c9ebf78fef3",
  "pocketbase with shadcn": "feb996ac62f459c5450e7c9e92c218df63c020868d937a74cfcb0c9ebf78fef3",
  e2e: "26e6b76ccb91b89b1944b2850bde3fde886c83b3a20605b98378bc27dc4e8ce3",
  "e2e with shadcn": "26e6b76ccb91b89b1944b2850bde3fde886c83b3a20605b98378bc27dc4e8ce3",
  "electron with aliases": "7a595854a317efdf5d23f282f9b687ceac6ad5a188a93f1e95b395578868bc4c",
  service: "b5cbae934ed609d5c5d00aa588e46ce7739c9533ac8c913f92aac9cb0a574cbd",
  "service with shadcn": "b5cbae934ed609d5c5d00aa588e46ce7739c9533ac8c913f92aac9cb0a574cbd",
  "client-server": "6efe8269c4f77f334ed0d9512d50ecaf696c15e57610c0fd90a13484a3238d9d",
  "client-server with shadcn": "6efe8269c4f77f334ed0d9512d50ecaf696c15e57610c0fd90a13484a3238d9d",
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

  it("the same function in .tsx and in .test.ts passes, and tests and fixtures are exempt from all four", () => {
    expect(lint(long(81), "src/a.tsx")).toEqual([]);
    expect(lint(long(81), "src/a.test.ts")).toEqual([]);
    expect(lint([long(81), nested(5)].join("\n"), "src/a.fixture.ts")).toEqual([]);
    expect(lint([nested(5), params(6), branches(21)].join("\n"), "src/a.test.tsx")).toEqual([]);
    expect(lint(nested(5), "src/server/lib/a.test.ts", "client-server")).toEqual([]);
    expect(lint(nested(5), "src/server/lib/a.fixture.ts", "client-server")).toEqual([]);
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
  const EXTENDED =
    'import { expect, test } from "vitest";\nexport const it = test.extend<{ store: number }>({\n  store: async ({}, use) => {\n    expect(value).toBeTruthy();\n    await use(1);\n  },\n});\n';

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
    expect(lint(EXTENDED, "src/modules/notes/data/store.fixture.ts")).toEqual([`harness-vitest/no-restricted-matchers: ${WEAK}`]);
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

  it("leaves Playwright tests in e2e/ and the e2e layout alone", () => {
    for (const code of [NO_ASSERTION, DEFINED]) {
      expect(lint(code, "e2e/login.test.ts")).toEqual([]);
      expect(lint(code, "tests/login.test.ts", "e2e")).toEqual([]);
      expect(lint(code, "tests/login.fixture.ts", "e2e")).toEqual([]);
    }
  });

  it("judges a client-server test as a Vitest test", () => {
    expect(lint(NO_ASSERTION, "src/server/modules/notebook/domain/order.test.ts", "client-server")).toEqual([
      "harness-vitest/expect-expect: Test has no assertions",
    ]);
    expect(lint(DEFINED, "src/client/notes.int.test.ts", "client-server")).toEqual([`harness-vitest/no-restricted-matchers: ${WEAK}`]);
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
