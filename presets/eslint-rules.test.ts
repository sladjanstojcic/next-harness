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
 * function limits came
 */
const BEFORE: Record<string, string> = {
  app: "60d5a0789608010b33c9270f8e4ec79665218e0347513be5f1e7c9d318894149",
  "app with shadcn": "e8fc6da5a477f907b88280ed82264ae1c783917389dc0b933cf0b36d8bcf6bca",
  "app-root": "5fb913c7f57c9e2ead69bc27566ac3721870789cb2ae6a7fe6f95454473ab402",
  "app-root with shadcn": "520e499669ef93083fe6001f9f228b87e00ccd8eacf071b8a765f6641ce931ed",
  package: "09fa1fa298f730fb0b018fb65e79b33e3a87be5ad9d0d09ed8901f208c1718cc",
  "package with shadcn": "09fa1fa298f730fb0b018fb65e79b33e3a87be5ad9d0d09ed8901f208c1718cc",
  electron: "21c2bc2282748189c30672864e383fa7d432a8c801dd3f6dfe3bfcff631d5867",
  "electron with shadcn": "a04e48413af7cd09e7e98b275db6cbae6fda1599fc2b6aad5b2bda562633263c",
  spa: "c43ff936c71a2c6ec545b45737470627c91ece5819ac416748a7b2265d0884d9",
  "spa with shadcn": "0c6fb049b2a325536f711d86a0f3016eb6f0ebabfde10bed507a73d875bf4698",
  pocketbase: "5cf7ebf3d38b017a4e622c85a83fe7b4a5c9496fbeca3cbaaf827dfaded4193b",
  "pocketbase with shadcn": "5cf7ebf3d38b017a4e622c85a83fe7b4a5c9496fbeca3cbaaf827dfaded4193b",
  e2e: "285d028dd6dad09e068b7a8b1b4374b13b44fa464bc663c3f5a986b3c7067d0b",
  "e2e with shadcn": "285d028dd6dad09e068b7a8b1b4374b13b44fa464bc663c3f5a986b3c7067d0b",
  "electron with aliases": "77acdf263462f0a93732bd8949c236ea6f102ebf1a6675202f8885dbef4c219e",
  service: "bac750b34774e9c7d3ed090528f2a1a4af38a7bbdb818bd728d0dd23c6ccdc8f",
  "service with shadcn": "bac750b34774e9c7d3ed090528f2a1a4af38a7bbdb818bd728d0dd23c6ccdc8f",
  "client-server": "e34bb8b24bb06c0afb9bb33ccca8e95c072ece948c810fd95141bc91ecceef51",
  "client-server with shadcn": "e34bb8b24bb06c0afb9bb33ccca8e95c072ece948c810fd95141bc91ecceef51",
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
