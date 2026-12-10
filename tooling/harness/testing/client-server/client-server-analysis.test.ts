import { describe, expect, it } from "vitest";
import { analysisOf } from "../../config.ts";
import { runTool } from "../../core/gates/run-tool.ts";
import { harnessKnipClientServer } from "../../presets/knip.ts";
import { depcruise } from "../../tools/analysis.ts";
import { makeRepo } from "../temp-repo.ts";
import { consumerRepo } from "../template-repo.ts";

const WORKSPACE = { path: "", shape: "node-client-server", tools: "eslint-prettier", next: false, test: "test" } as const;

/** A command and a service that share two files, one reached only through the other, with node:crypto in shared code. */
const PASSING: Record<string, string> = {
  "package.json": '{ "name": "ad-tool", "type": "module" }\n',
  "tsconfig.json":
    '{ "compilerOptions": { "strict": true, "module": "nodenext", "noEmit": true, "allowImportingTsExtensions": true, "verbatimModuleSyntax": true }, "include": ["bin", "src", "test"] }\n',
  ".dependency-cruiser.json": '{\n  "extends": "./tooling/harness/presets/dependency-cruiser-client-server.json"\n}\n',
  "bin/tool.ts": 'import { run } from "../src/client/run.ts";\n\nexport const tool = run;\n',
  "bin/serve.ts": 'import { serve } from "../src/server/serve.ts";\n\nexport const main = serve;\n',
  "src/client/run.ts":
    'import type { Ad } from "../shared/ad.ts";\nimport { hash } from "../shared/hash.ts";\n\nexport const run = (ad: Ad): string => hash(ad.id);\n',
  "src/server/serve.ts":
    'import type { Ad } from "../shared/ad.ts";\nimport { hash } from "../shared/hash.ts";\n\nexport const serve = (ad: Ad): string => hash(ad.id);\n',
  "src/shared/hash.ts":
    'import { createHash } from "node:crypto";\nimport { PREFIX } from "./prefix.ts";\n\nexport const hash = (id: string): string => createHash("sha256").update(PREFIX + id).digest("hex");\n',
  "src/shared/prefix.ts": 'export const PREFIX = "ad:";\n',
  "src/shared/ad.ts": "export type Ad = { id: string };\n",
};

/** One file per rule, and what each breaks. */
const BREAKING: Record<string, string> = {
  "src/shared/first.ts": 'import { second } from "./second.ts";\n\nexport const first = (): number => second() + 1;\n',
  "src/shared/second.ts": 'import { first } from "./first.ts";\n\nexport const second = (): number => (first.length > 2 ? first() : 0);\n',
  "src/client/calls-server.ts": 'import { serve } from "../server/serve.ts";\n\nexport const callsServer = serve;\n',
  "src/server/calls-client.ts": 'import { run } from "../client/run.ts";\n\nexport const callsClient = run;\n',
  "src/server/disk.ts":
    'import { readDisk } from "../shared/disk.ts";\nimport { onlyServer } from "../shared/only-server.ts";\n\nexport const disk = [readDisk, onlyServer];\n',
  "src/shared/disk.ts": 'import { readFileSync } from "node:fs";\n\nexport const readDisk = readFileSync;\n',
  "src/shared/only-server.ts": "export const onlyServer = 1;\n",
  "src/client/hello.ts": 'import { onlyClient } from "../shared/only-client.ts";\n\nexport const hello = onlyClient;\n',
  "src/shared/only-client.ts": "export const onlyClient = 2;\n",
  "src/client/uses-entry.ts": 'import { tool } from "../../bin/tool.ts";\n\nexport const usesEntry = tool;\n',
  "test/run.test.ts": 'import { run } from "../src/client/run.ts";\n\nexport const ran = run({ id: "1" });\n',
  "src/client/uses-test.ts": 'import { ran } from "../../test/run.test.ts";\n\nexport const usesTest = ran;\n',
  "test/support/fake.ts": 'import { ran } from "../run.test.ts";\n\nexport const fake = ran;\n',
  "bin/uses-test.ts": 'import { fake } from "../test/support/fake.ts";\n\nexport const usesTest = fake;\n',
  // An entry that imports another entry is the source rule entry-side's, not depcruise's.
  "bin/uses-entry.ts": 'import { tool } from "./tool.ts";\n\nexport const usesEntry = tool;\n',
  "src/client/left.ts": 'import type { Right } from "./right.ts";\n\nexport type Left = { right?: Right };\n',
  "src/client/right.ts": 'import type { Left } from "./left.ts";\n\nexport type Right = { left?: Left };\n',
  // A path that goes up and back down: the ESLint import rules read the path as written and miss it, depcruise resolves it.
  "src/client/around.ts": 'import { serve } from "../client/../server/serve.ts";\n\nexport const around = serve;\n',
};

const cruise = async (root: string) =>
  runTool(
    root,
    depcruise.report(root, WORKSPACE, new Set(), () => undefined),
  );
const named = async (root: string): Promise<string[]> => (await cruise(root)).map(({ rule, file }) => `${rule} ${file}`);

describe("dependency-cruiser for a node-client-server workspace", () => {
  it("passes a command and a service that share code, node:crypto and type-only imports included", async () => {
    expect(await named(consumerRepo(PASSING).root)).toEqual([]);
  }, 120_000);

  it("finds each boundary, and names the layout in the advice", async () => {
    const repo = consumerRepo({ ...PASSING, ...BREAKING });
    const found = await named(repo.root);
    expect(found.filter((entry) => entry.startsWith("no-circular src/shared/")).length).toBeGreaterThan(0);
    expect(found.filter((entry) => entry.startsWith("no-circular src/client/")).length).toBeGreaterThan(0);
    expect([...new Set(found.filter((entry) => !entry.startsWith("no-circular")))].sort()).toEqual(
      [
        "client-not-server src/client/around.ts",
        "client-not-server src/client/calls-server.ts",
        "server-not-client src/server/calls-client.ts",
        "shared-alone src/shared/disk.ts",
        // A shared file one side alone reaches, once for each side, and the cycle's files no side reaches.
        "shared-both-sides-client src/shared/disk.ts",
        "shared-both-sides-client src/shared/only-server.ts",
        "shared-both-sides-server src/shared/only-client.ts",
        "shared-both-sides-client src/shared/first.ts",
        "shared-both-sides-client src/shared/second.ts",
        "shared-both-sides-server src/shared/first.ts",
        "shared-both-sides-server src/shared/second.ts",
        "src-not-entry bin/uses-test.ts",
        "src-not-entry src/client/uses-entry.ts",
        "src-not-entry src/client/uses-test.ts",
        "not-to-test src/client/uses-test.ts",
        "not-to-test test/support/fake.ts",
      ].sort(),
    );
    for (const { message, rule } of await cruise(repo.root)) expect(message, rule).toMatch(/\(client-server layout\)\.?$/);
  }, 120_000);

  it("runs in a node-client-server workspace by default", () => {
    expect(analysisOf({ workspaces: [] }, WORKSPACE)).toEqual(["depcruise", "knip", "jscpd"]);
  });
});

describe("the knip preset for a node-client-server workspace", () => {
  it("starts from the entries, the tests and their support files, and judges bin/, src/ and test/, so it ignores no harness.config.ts", () => {
    const files = { "bin/tool.ts": "", "src/client/run.ts": "", "test/run.test.ts": "", "test/support/fake.ts": "", "harness.config.ts": "" };
    expect(harnessKnipClientServer(makeRepo(files).root)).toMatchObject({
      entry: ["bin/*.ts!", "test/*.test.ts", "test/support/*.ts"],
      project: ["bin/**/*.ts!", "src/**/*.ts!", "test/**/*.ts"],
      ignore: ["tooling/harness/**"],
    });
  });
});
