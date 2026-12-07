import { describe, expect, it } from "vitest";
import { runTool } from "../../core/gates/run-tool.ts";
import { CLIENT_SERVER_PROBES } from "../../shapes/client-server/client-server.ts";
import { eslintPreset, presetCall } from "../../tools/eslint-preset.ts";
import { run } from "../preset-fixture.ts";
import { consumerRepo } from "../template-repo.ts";

const WORKSPACE = { path: "", shape: "node-client-server", next: false } as const;
const THIN =
  'import { harnessEslint } from "./tooling/harness/presets/eslint.ts";\n\nexport default harnessEslint({ root: import.meta.dirname, layout: "client-server" });\n';
const TSCONFIG = JSON.stringify({
  compilerOptions: {
    target: "esnext",
    strict: true,
    noEmit: true,
    module: "nodenext",
    allowImportingTsExtensions: true,
    erasableSyntaxOnly: true,
    verbatimModuleSyntax: true,
    types: ["node"],
  },
  include: ["bin", "scripts", "src", "test"],
});
const TARGET = "export const value = 1;\n";
/** The files the rows import, so every import resolves and only the boundaries speak. */
const TARGETS = {
  "package.json": JSON.stringify({ name: "ad-tool", type: "module" }),
  "tsconfig.json": TSCONFIG,
  "bin/tool.ts": TARGET,
  "src/client/b.ts": TARGET,
  "src/server/b.ts": TARGET,
  "src/shared/b.ts": TARGET,
  "test/support/b.ts": TARGET,
};

const importing = (specifier: string): string => `import { value } from "${specifier}";\n\nexport const used = value;\n`;
const builtin = (name: string): string => `import * as module from "${name}";\n\nexport const used = module;\n`;
const RESTRICTED = ["no-restricted-imports"];
const FLOATING = ["@typescript-eslint/no-floating-promises"];
const NODE_TESTS =
  'import { describe, it, suite, test } from "node:test";\n\ntest("x", () => {});\ntest.skip("y", () => {});\ndescribe("z", () => {\n  it("w", () => {});\n});\nsuite("v", () => {});\n';
const WORK = "export const work = async (): Promise<void> => {};\n\n";
const BANG = "export const first = [1].at(0)!;\n";

/** One file per row, and the rules expected there. */
const ROWS: [file: string, code: string, expected: string[]][] = [
  ["src/client/to-server.ts", importing("../server/b.ts"), RESTRICTED],
  ["src/client/area/to-server.ts", importing("../../server/b.ts"), RESTRICTED],
  ["src/client/to-src-server.ts", importing("../../src/server/b.ts"), RESTRICTED],
  ["src/client/to-shared.ts", importing("../shared/b.ts"), []],
  ["src/client/area/own.ts", importing("../b.ts"), []],
  ["src/server/to-client.ts", importing("../client/b.ts"), RESTRICTED],
  ["src/server/area/to-client.ts", importing("../../client/b.ts"), RESTRICTED],
  ["src/server/to-shared.ts", importing("../shared/b.ts"), []],
  ["src/server/to-bin.ts", importing("../../bin/tool.ts"), RESTRICTED],
  ["src/server/area/to-bin.ts", importing("../../../bin/tool.ts"), RESTRICTED],
  ["src/client/to-test.ts", importing("../../test/support/b.ts"), RESTRICTED],
  ["src/server/files.ts", builtin("node:fs"), []],
  ["src/shared/to-client.ts", importing("../client/b.ts"), RESTRICTED],
  ["src/shared/to-server.ts", importing("../server/b.ts"), RESTRICTED],
  ["src/shared/to-bin.ts", importing("../../bin/tool.ts"), RESTRICTED],
  ["src/shared/to-client-top.ts", importing("../../src/client/b.ts"), RESTRICTED],
  ["src/server/area/to-client-top.ts", importing("../../../src/client/b.ts"), RESTRICTED],
  ["src/client/re-export.ts", 'export { value } from "../server/b.ts";\n', RESTRICTED],
  ["src/shared/to-shared.ts", importing("./b.ts"), []],
  ["src/shared/files.ts", builtin("node:fs"), RESTRICTED],
  ["src/shared/hash.ts", builtin("node:crypto"), []],
  ["bin/server.ts", importing("../src/server/b.ts"), []],
  ["src/client/log.ts", "console.log(1);\n", ["no-console"]],
  ["src/shared/log.ts", "console.log(1);\n", ["no-console"]],
  ["src/server/log.ts", "console.log(1);\n", []],
  ["bin/log.ts", "console.log(1);\n", []],
  ["test/log.test.ts", "console.log(1);\n", []],
  ["scripts/install.ts", "console.log(1);\n", []],
  ["vitest.config.ts", "console.log(1);\n", []],
  ["test/calls.test.ts", NODE_TESTS, []],
  ["test/floats.test.ts", `import { test } from "node:test";\n\n${WORK}test("x", () => {\n  work();\n});\n`, FLOATING],
  ["src/server/floats.ts", `${WORK}work();\n`, FLOATING],
  ["test/support/fake.ts", BANG, []],
  ["src/server/bang.ts", BANG, ["@typescript-eslint/no-non-null-assertion"]],
];

interface Result {
  filePath: string;
  messages: { ruleId: string | null; message: string }[];
}

const project = (config = THIN) => consumerRepo({ ...TARGETS, ...Object.fromEntries(ROWS.map(([file, code]) => [file, code])), "eslint.config.ts": config });

describe("the ESLint boundaries of a node-client-server workspace", () => {
  it("keep the two sides apart, src/shared/ to itself and node:crypto, src/ off bin/ and test/, and console out of the command's code", () => {
    const { root } = project();
    const results = JSON.parse(run(root, "eslint", ["-f", "json", ...ROWS.map(([file]) => file)]).output) as Result[];
    const found = (file: string) => results.find(({ filePath }) => filePath.endsWith(file))?.messages ?? [{ ruleId: "not linted", message: "" }];
    expect(ROWS.map(([file]) => [file, [...new Set(found(file).map(({ ruleId }) => ruleId))]])).toEqual(ROWS.map(([file, , expected]) => [file, expected]));
    for (const [file] of ROWS)
      for (const { ruleId, message } of found(file))
        if (ruleId === "no-restricted-imports") expect(message.endsWith("(client-server layout)"), message).toBe(true);
  }, 120_000);
});

describe("the preset presence check of a node-client-server workspace", () => {
  it("probes the shape's own paths and reports a config without the preset", async () => {
    const step = eslintPreset("/project", WORKSPACE, () => "probe");
    expect(step.command.slice(3)).toEqual(CLIENT_SERVER_PROBES.map((probe) => probe.replaceAll("{name}", "probe")));
    expect(presetCall(WORKSPACE)).toBe('harnessEslint({ root: import.meta.dirname, layout: "client-server" })');
    const { root } = project();
    expect(await runTool(root, eslintPreset(root, WORKSPACE))).toEqual([]);
  }, 240_000);
});
