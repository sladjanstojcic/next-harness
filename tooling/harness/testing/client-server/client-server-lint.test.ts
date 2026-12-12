import { describe, expect, it } from "vitest";
import { runTool } from "../../core/gates/run-tool.ts";
import { CLIENT_SERVER_PROBES } from "../../shapes/client-server/client-server.ts";
import { eslintPreset, presetCall } from "../../tools/eslint/eslint-preset.ts";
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
  include: ["scripts", "src"],
});
const TARGET = "export const value = 1;\n";
/** The files the rows import, so every import resolves and only the boundaries speak. */
const TARGETS = {
  "package.json": JSON.stringify({ name: "ad-tool", type: "module" }),
  "tsconfig.json": TSCONFIG,
  "src/server/notesd.ts": TARGET,
  "src/client/lib/b.ts": TARGET,
  "src/server/lib/b.ts": TARGET,
  "src/shared/b.ts": TARGET,
};

const importing = (specifier: string): string => `import { value } from "${specifier}";\n\nexport const used = value;\n`;
const builtin = (name: string): string => `import * as module from "${name}";\n\nexport const used = module;\n`;
const RESTRICTED = ["no-restricted-imports"];
const FLOATING = ["@typescript-eslint/no-floating-promises"];
const CONSOLE = ["no-restricted-properties"];
const WORK = "export const work = async (): Promise<void> => {};\n\n";
const BANG = "export const first = [1].at(0)!;\n";
const OBJECT_CAST = "type Ad = { id: string };\n\nexport const ad = {} as Ad;\n";
const DOUBLE_CAST = "type Ad = { id: string };\n\nexport const ad = 1 as unknown as Ad;\n";
const OBJECT_CAST_RULES = ["@typescript-eslint/consistent-type-assertions", "@typescript-eslint/no-unsafe-type-assertion"];
const DOUBLE_CAST_RULES = ["@typescript-eslint/no-unsafe-type-assertion", "no-restricted-syntax"];

/** One file per row, and the rules expected there. */
const ROWS: [file: string, code: string, expected: string[]][] = [
  ["src/client/to-server.ts", importing("../server/lib/b.ts"), RESTRICTED],
  ["src/client/app/to-server.ts", importing("../../server/lib/b.ts"), RESTRICTED],
  ["src/client/modules/notes/data/to-server.ts", importing("../../../../server/lib/b.ts"), RESTRICTED],
  ["src/client/to-src-server.ts", importing("../../src/server/lib/b.ts"), RESTRICTED],
  ["src/client/to-shared.ts", importing("../shared/b.ts"), []],
  ["src/client/app/own.ts", importing("../lib/b.ts"), []],
  ["src/client/modules/notes/domain/own.ts", importing("../../../lib/b.ts"), []],
  ["src/server/to-client.ts", importing("../client/lib/b.ts"), RESTRICTED],
  ["src/server/app/to-client.ts", importing("../../client/lib/b.ts"), RESTRICTED],
  ["src/server/to-shared.ts", importing("../shared/b.ts"), []],
  ["src/server/to-entry.ts", importing("./notesd.ts"), RESTRICTED],
  ["src/server/app/to-entry.ts", importing("../notesd.ts"), RESTRICTED],
  ["src/server/modules/notes/data/to-entry.ts", importing("../../../notesd.ts"), RESTRICTED],
  ["src/server/notesd.int.test.ts", importing("./notesd.ts"), []],
  ["src/server/modules/notes/data/to-entry.int.test.ts", importing("../../../notesd.ts"), []],
  ["src/server/app/to-entry.fixture.ts", importing("../notesd.ts"), []],
  ["src/client/to-server.test.ts", importing("../server/lib/b.ts"), RESTRICTED],
  ["src/client/app/to-server.fixture.ts", importing("../../server/lib/b.ts"), RESTRICTED],
  ["src/server/app/to-client.test-d.ts", importing("../../client/lib/b.ts"), RESTRICTED],
  ["src/server/files.ts", builtin("node:fs"), []],
  ["src/shared/to-client.ts", importing("../client/lib/b.ts"), RESTRICTED],
  ["src/shared/to-server.ts", importing("../server/lib/b.ts"), RESTRICTED],
  ["src/shared/to-entry.ts", importing("../server/notesd.ts"), RESTRICTED],
  ["src/shared/notes/to-client.ts", importing("../../client/lib/b.ts"), RESTRICTED],
  ["src/shared/to-client-top.ts", importing("../../src/client/lib/b.ts"), RESTRICTED],
  ["src/server/app/to-client-top.ts", importing("../../../src/client/lib/b.ts"), RESTRICTED],
  ["src/client/re-export.ts", 'export { value } from "../server/lib/b.ts";\n', RESTRICTED],
  ["src/shared/to-shared.ts", importing("./b.ts"), []],
  ["src/shared/files.ts", builtin("node:fs"), RESTRICTED],
  ["src/shared/hash.ts", builtin("node:crypto"), []],
  ...["util", "buffer", "path", "url", "path/posix"].map((name): [string, string, string[]] => [
    `src/shared/${name.replace("/", "-")}.ts`,
    builtin(`node:${name}`),
    [],
  ]),
  ["src/shared/streams.ts", builtin("node:stream"), RESTRICTED],
  ["src/server/serve.ts", importing("./lib/b.ts"), []],
  ["src/client/app/log.ts", "console.log(1);\n", CONSOLE],
  ["src/shared/log.ts", "console.log(1);\n", CONSOLE],
  ["src/server/log.ts", "console.log(1);\n", CONSOLE],
  ["src/client/notes.ts", "console.log(1);\n", CONSOLE],
  ["src/server/modules/notebook/data/log.ts", "console.log(1);\n", CONSOLE],
  ["src/server/lib/time/log.ts", "console.log(1);\n", CONSOLE],
  ["src/server/lib/log.ts", "console.log(1);\n", []],
  ["src/client/lib/log.ts", "console.log(1);\n", []],
  ["src/server/modules/notebook/data/log.test.ts", "console.log(1);\n", CONSOLE],
  ["scripts/install.ts", "console.log(1);\n", []],
  ["vitest.config.ts", "console.log(1);\n", CONSOLE],
  ["src/server/floats.test.ts", `import { test } from "vitest";\n\n${WORK}test("x", () => {\n  work();\n});\n`, ["harness-vitest/expect-expect", ...FLOATING]],
  ["src/server/floats.ts", `${WORK}work();\n`, FLOATING],
  ["src/server/lib/fake.fixture.ts", BANG, []],
  ["src/server/lib/fake.test-d.ts", BANG, []],
  ["src/server/bang.ts", BANG, ["@typescript-eslint/no-non-null-assertion"]],
  // No folder holds adapter casts: the two sides are nearly all the code. Tests keep their exemption from no-unsafe-type-assertion.
  ["src/server/object-cast.ts", OBJECT_CAST, OBJECT_CAST_RULES],
  ["src/server/double-cast.ts", DOUBLE_CAST, DOUBLE_CAST_RULES],
  ["src/client/object-cast.ts", OBJECT_CAST, OBJECT_CAST_RULES],
  ["src/client/double-cast.ts", DOUBLE_CAST, DOUBLE_CAST_RULES],
  ["src/server/object-cast.test.ts", OBJECT_CAST, ["@typescript-eslint/consistent-type-assertions"]],
  ["src/server/double-cast.test.ts", DOUBLE_CAST, ["no-restricted-syntax"]],
];

interface Result {
  filePath: string;
  messages: { ruleId: string | null; message: string }[];
}

const project = (config = THIN) => consumerRepo({ ...TARGETS, ...Object.fromEntries(ROWS.map(([file, code]) => [file, code])), "eslint.config.ts": config });

describe("the ESLint boundaries of a node-client-server workspace", () => {
  it("keep the two sides apart, src/shared/ to itself and Node built-ins without I/O, src/ off the entries but for a test beside one, console in src/<side>/lib/log.ts alone, and casts out of all code", () => {
    const { root } = project();
    const results = JSON.parse(run(root, "eslint", ["-f", "json", ...ROWS.map(([file]) => file)]).output) as Result[];
    const found = (file: string) => results.find(({ filePath }) => filePath.endsWith(file))?.messages ?? [{ ruleId: "not linted", message: "" }];
    expect(ROWS.map(([file]) => [file, [...new Set(found(file).map(({ ruleId }) => ruleId))]])).toEqual(ROWS.map(([file, , expected]) => [file, expected]));
    for (const [file] of ROWS)
      for (const { ruleId, message } of found(file))
        if (ruleId?.startsWith("no-restricted-") === true) {
          expect(message, message).toMatch(/\(client-server layout\)\.?$/);
          expect(message, message).not.toContain("adapter");
        }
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

describe("the console messages of a node-client-server workspace", () => {
  it("send a side to its log helper and src/shared/ back to its caller", () => {
    const { root } = project();
    const results = JSON.parse(run(root, "eslint", ["-f", "json", "src/server/log.ts", "src/shared/log.ts"]).output) as Result[];
    const messages = (file: string) => results.find(({ filePath }) => filePath.endsWith(file))?.messages.map(({ message }) => message);
    expect([messages("src/server/log.ts"), messages("src/shared/log.ts")]).toEqual([
      [
        "'console.log' is restricted from being used. Log through src/client/lib/log.ts or src/server/lib/log.ts, its side's one place console is allowed (client-server layout).",
      ],
      [
        "'console.log' is restricted from being used. Do not log here: return or throw the error so its caller can log it; console is allowed only in src/client/lib/log.ts and src/server/lib/log.ts (client-server layout).",
      ],
    ]);
  }, 120_000);
});
