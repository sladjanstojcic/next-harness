import vitestPlugin from "@vitest/eslint-plugin";
import { Linter } from "eslint";
import { describe, expect, it } from "vitest";
import type { PresetLayout } from "../presets/eslint-layouts.ts";
import { harnessRuleBlocks, VITEST_PLUGIN, WEAK_MATCHERS } from "../presets/eslint-rules.ts";

describe("tests that cannot fail", () => {
  const WEAK = "Assert the value itself (toBe, toEqual, toMatchObject); this matcher passes for almost any wrong value.";
  const lint = (code: string, file: string, layout: PresetLayout = "app"): string[] => {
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

  it("a type test is judged the same: empty fails, expectTypeOf or assertType passes", () => {
    const empty = 'import { test } from "vitest";\ntest("note type", () => {});\n';
    expect(lint(empty, "src/note.test-d.ts")).toEqual(lint(empty, "src/note.test.ts"));
    expect(lint(empty, "src/note.test-d.ts")).toEqual(["harness-vitest/expect-expect: Test has no assertions"]);
    for (const call of ["expectTypeOf(note).toEqualTypeOf(saved)", "assertType(note)"]) {
      expect(lint(empty.replace("{}", `{\n  ${call};\n}`), "src/note.test-d.ts"), call).toEqual([]);
    }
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
});
