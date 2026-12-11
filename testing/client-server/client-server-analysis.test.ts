import { describe, expect, it } from "vitest";
import { z } from "zod";
import { analysisOf } from "../../config.ts";
import { runTool } from "../../core/gates/run-tool.ts";
import { harnessKnipClientServer } from "../../presets/knip.ts";
import { depcruise, knip } from "../../tools/analysis.ts";
import { makeRepo } from "../temp-repo.ts";
import { consumerRepo } from "../template-repo.ts";
import { clientServerFiles, clientServerProject } from "../repos/client-server-repo.ts";

const WORKSPACE = { path: "", shape: "node-client-server", tools: "eslint-prettier", next: false } as const;

const NOTEBOOK = "src/server/modules/notebook";
const NOTES = "src/client/modules/notes";

const PASSING: Record<string, string> = {
  "package.json": '{ "name": "ad-tool", "type": "module" }\n',
  "tsconfig.json":
    '{ "compilerOptions": { "strict": true, "module": "nodenext", "noEmit": true, "allowImportingTsExtensions": true, "verbatimModuleSyntax": true }, "include": ["src"] }\n',
  ".dependency-cruiser.json": '{\n  "extends": "./tooling/harness/presets/dependency-cruiser-client-server.json"\n}\n',
  "src/client/tool.ts": 'import { run } from "./app/run.ts";\n\nexport const tool = run;\n',
  "src/server/serve.ts": 'import { serve } from "./app/serve.ts";\n\nexport const main = serve;\n',
  "src/client/app/run.ts":
    'import type { Ad } from "../../shared/ad.ts";\nimport { hash } from "../../shared/hash.ts";\n\nexport const run = (ad: Ad): string => hash(ad.id);\n',
  "src/server/app/serve.ts":
    'import type { Ad } from "../../shared/ad.ts";\nimport { hash } from "../../shared/hash.ts";\n\nexport const serve = (ad: Ad): string => hash(ad.id);\n',
  "src/shared/hash.ts":
    'import { createHash } from "node:crypto";\nimport { PREFIX } from "./prefix.ts";\n\nexport const hash = (id: string): string => createHash("sha256").update(PREFIX + id).digest("hex");\n',
  "src/shared/prefix.ts": 'export const PREFIX = "ad:";\n',
  "src/shared/ad.ts": "export type Ad = { id: string };\n",
  "src/shared/text.ts":
    'import { join } from "node:path";\nimport { format } from "node:util";\nimport { z } from "zod";\n\nexport const text = [join, format, z];\n',
  "src/server/app/register.ts": 'import { order } from "../modules/notebook/index.ts";\n\nexport const register = order;\n',
  [`${NOTEBOOK}/index.ts`]: 'export { order } from "./domain/order.ts";\n',
  [`${NOTEBOOK}/domain/order.ts`]:
    'import { hash } from "../../../../shared/hash.ts";\nimport { rank } from "./rank.ts";\n\nexport const order = [hash, rank];\n',
  [`${NOTEBOOK}/domain/rank.ts`]: "export const rank = (text: string): number => text.length;\n",
  [`${NOTEBOOK}/domain/order.test-d.ts`]: 'import type { Stats } from "node:fs";\n\nexport type Probe = Stats;\n',
  [`${NOTEBOOK}/data/store.ts`]: "export const store = (): string[] => [];\n",
  "src/client/app/show.ts": 'import { request } from "../modules/notes/index.ts";\n\nexport const show = request;\n',
  [`${NOTES}/index.ts`]: 'export { request } from "./data/request.ts";\n',
  [`${NOTES}/data/request.ts`]: 'export const request = (): string => "notes";\n',
  "src/client/app/notes.test.ts": 'import { request } from "../modules/notes/index.ts";\n\nexport const notes = request();\n',
  "src/client/tool.int.test.ts": 'import { tool } from "./tool.ts";\n\nexport const ran = tool;\n',
  [`${NOTEBOOK}/data/store.fixture.ts`]: 'import { store } from "./store.ts";\n\nexport const fakeStore = store;\n',
  "src/server/app/register.test.ts": `import { fakeStore } from "../modules/notebook/data/store.fixture.ts";\n\nexport const registered = fakeStore;\n`,
  [`${NOTEBOOK}/domain/version.ts`]: 'import manifest from "../../../../../package.json" with { type: "json" };\n\nexport const version = manifest.name;\n',
  // domain-pure matches a module's own data/ folder, so a module named data keeps its pure imports.
  "src/server/modules/data/domain/size.ts": "export const size = (text: string): number => text.length;\n",
  "src/server/modules/data/domain/count.ts": 'import { size } from "./size.ts";\n\nexport const count = size;\n',
  "src/server/modules/data/index.ts": 'export { count } from "./domain/count.ts";\n',
  [`${NOTEBOOK}/domain/length.ts`]: 'import { count } from "../../data/index.ts";\n\nexport const length = count;\n',
};

/** One file per rule, and what each breaks. */
const BREAKING: Record<string, string> = {
  "src/shared/first.ts": 'import { second } from "./second.ts";\n\nexport const first = (): number => second() + 1;\n',
  "src/shared/second.ts": 'import { first } from "./first.ts";\n\nexport const second = (): number => (first.length > 2 ? first() : 0);\n',
  "src/client/app/calls-server.ts": 'import { serve } from "../../server/app/serve.ts";\n\nexport const callsServer = serve;\n',
  "src/server/app/calls-client.ts": 'import { run } from "../../client/app/run.ts";\n\nexport const callsClient = run;\n',
  "src/server/app/disk.ts":
    'import { readDisk } from "../../shared/disk.ts";\nimport { onlyServer } from "../../shared/only-server.ts";\n\nexport const disk = [readDisk, onlyServer];\n',
  "src/shared/disk.ts": 'import { readFileSync } from "node:fs";\n\nexport const readDisk = readFileSync;\n',
  "src/shared/only-server.ts": "export const onlyServer = 1;\n",
  "src/client/app/hello.ts": 'import { onlyClient } from "../../shared/only-client.ts";\n\nexport const hello = onlyClient;\n',
  "src/shared/only-client.ts": "export const onlyClient = 2;\n",
  "src/client/app/uses-entry.ts": 'import { tool } from "../tool.ts";\n\nexport const usesEntry = tool;\n',
  "src/client/app/run.test.ts": 'import { run } from "./run.ts";\n\nexport const ran = run({ id: "1" });\n',
  "src/client/app/uses-test.ts": 'import { ran } from "./run.test.ts";\n\nexport const usesTest = ran;\n',
  "src/client/app/run.test-d.ts": "export const probe = 1;\n",
  "src/client/app/uses-type-test.ts": 'import { probe } from "./run.test-d.ts";\n\nexport const usesTypeTest = probe;\n',
  "src/client/app/type-test-user.test.ts": 'import { probe } from "./run.test-d.ts";\n\nexport const typeTestUser = probe;\n',
  "src/server/uses-fixture.ts": `import { fakeStore } from "./modules/notebook/data/store.fixture.ts";\n\nexport const usesFixture = fakeStore;\n`,
  // An entry that imports another entry: depcruise and the source rule entry-side both report it.
  "src/server/uses-entry.ts": 'import { main } from "./serve.ts";\n\nexport const usesEntry = main;\n',
  "src/client/app/left.ts": 'import type { Right } from "./right.ts";\n\nexport type Left = { right?: Right };\n',
  "src/client/app/right.ts": 'import type { Left } from "./left.ts";\n\nexport type Right = { left?: Left };\n',
  // A path that goes up and back down: the ESLint import rules read the path as written and miss it, depcruise resolves it.
  "src/client/app/around.ts": 'import { serve } from "../../client/../server/app/serve.ts";\n\nexport const around = serve;\n',
  "src/server/app/to-store.ts": 'import { store } from "../modules/notebook/data/store.ts";\n\nexport const toStore = store;\n',
  "src/server/modules/tags/domain/tag.ts": "export const tag = (text: string): string => `#${text}`;\n",
  [`${NOTEBOOK}/data/tagged.ts`]: 'import { tag } from "../../tags/domain/tag.ts";\n\nexport const tagged = tag;\n',
  "src/client/app/to-request.ts": 'import { request } from "../modules/notes/data/request.ts";\n\nexport const toRequest = request;\n',
  "src/client/modules/tags/domain/tag.ts": "export const tag = (text: string): string => `#${text}`;\n",
  [`${NOTES}/data/tagged.ts`]: 'import { tag } from "../../tags/domain/tag.ts";\n\nexport const tagged = tag;\n',
  "src/server/lib/log.ts": 'import { order } from "../modules/notebook/index.ts";\n\nexport const log = order;\n',
  "src/client/lib/size.ts": 'import { run } from "../app/run.ts";\n\nexport const size = run;\n',
  [`${NOTEBOOK}/domain/total.ts`]:
    'import { readFileSync } from "node:fs";\nimport { store } from "../data/store.ts";\n\nexport const total = [readFileSync, store];\n',
  "src/shared/logs.ts": 'import { log } from "../server/lib/log.ts";\n\nexport const logs = log;\n',
  "src/server/modules/books/index.ts": 'import { shelves } from "../shelves/index.ts";\n\nexport const books = shelves;\n',
  "src/server/modules/shelves/index.ts": 'import { books } from "../books/index.ts";\n\nexport const shelves = books;\n',
  "src/client/app/to-request.test.ts": 'import { request } from "../modules/notes/data/request.ts";\n\nexport const toRequest = request();\n',
  "src/server/app/to-store.fixture.ts": 'import { store } from "../modules/notebook/data/store.ts";\n\nexport const toStore = store;\n',
};

const cruise = async (root: string) =>
  runTool(
    root,
    depcruise.report(root, WORKSPACE, new Set(), () => undefined),
  );
const named = async (root: string): Promise<string[]> => (await cruise(root)).map(({ rule, file }) => `${rule} ${file}`);

describe("dependency-cruiser for a node-client-server workspace", () => {
  it("passes a command and a service that share code, modules reached through their index.ts, a module named data, Node built-ins without I/O, packages in src/shared/, a test beside an entry and another module's fixture", async () => {
    expect(await named(consumerRepo(PASSING).root)).toEqual([]);
  }, 120_000);

  it("finds each boundary, and names the layout in the advice", async () => {
    const repo = consumerRepo({ ...PASSING, ...BREAKING });
    const found = await named(repo.root);
    expect(found.filter((entry) => entry.startsWith("no-circular src/shared/")).length).toBeGreaterThan(0);
    expect(found.filter((entry) => entry.startsWith("no-circular src/client/")).length).toBeGreaterThan(0);
    expect(found.filter((entry) => /^no-circular src\/server\/modules\/(?:books|shelves)\/index\.ts$/.test(entry)).length).toBeGreaterThan(0);
    expect([...new Set(found.filter((entry) => !entry.startsWith("no-circular")))].sort()).toEqual(
      [
        "client-not-server src/client/app/around.ts",
        "client-not-server src/client/app/calls-server.ts",
        "server-not-client src/server/app/calls-client.ts",
        "shared-alone src/shared/disk.ts",
        "shared-alone src/shared/logs.ts",
        "module-public-api src/server/app/to-store.ts",
        `module-public-api ${NOTEBOOK}/data/tagged.ts`,
        "module-public-api src/client/app/to-request.ts",
        "module-public-api src/client/app/to-request.test.ts",
        "module-public-api src/server/app/to-store.fixture.ts",
        `module-public-api ${NOTES}/data/tagged.ts`,
        "lib-not-modules src/server/lib/log.ts",
        "lib-not-modules src/client/lib/size.ts",
        `domain-no-node ${NOTEBOOK}/domain/total.ts`,
        `domain-pure ${NOTEBOOK}/domain/total.ts`,
        "src-not-entry src/server/uses-entry.ts",
        "src-not-entry src/client/app/uses-entry.ts",
        "not-to-test src/client/app/uses-test.ts",
        "not-to-test src/client/app/uses-type-test.ts",
        "not-to-test src/server/uses-fixture.ts",
      ].sort(),
    );
    for (const { message, rule } of await cruise(repo.root)) expect(message, rule).toMatch(/\(client-server layout\)\.?$/);
  }, 120_000);

  it("runs in a node-client-server workspace by default", () => {
    expect(analysisOf({ workspaces: [] }, WORKSPACE)).toEqual(["depcruise", "knip", "jscpd"]);
  });
});

describe("the knip preset for a node-client-server workspace", () => {
  it("counts a Vitest config of the project's own as test code, in ordinary and production knip", async () => {
    const files = clientServerFiles();
    const manifest = JSON.stringify({
      ...z.record(z.string(), z.unknown()).parse(JSON.parse(files["package.json"] ?? "")),
      scripts: { test: "vitest run", "test:int": "vitest run --config vitest.int.config.ts" },
      devDependencies: { vitest: "5.1.0" },
    });
    const integration = 'import { defineConfig } from "vitest/config";\n\nexport default defineConfig({ test: { include: ["src/**/*.int.test.ts"] } });\n';
    const config = 'import { harnessKnipClientServer } from "./tooling/harness/presets/knip.ts";\n\nexport default harnessKnipClientServer();\n';
    const { root } = clientServerProject(true, { ...files, "package.json": manifest, "vitest.int.config.ts": integration, "knip.config.ts": config });
    for (const step of [knip.report(root), knip.production(root)]) expect(await runTool(root, step), step.name).toEqual([]);
    expect(harnessKnipClientServer(root)).toMatchObject({ entry: expect.arrayContaining(["vitest.*.config.ts"]) as unknown });
  }, 240_000);

  it("starts from the entries at each side's top and the fixtures, and ignores harness.config.ts", () => {
    const files = {
      "src/client/tool.ts": "",
      "src/client/tool.int.test.ts": "",
      "src/server/serve.ts": "",
      "src/server/modules/notebook/data/store.fixture.ts": "",
      "harness.config.ts": "",
    };
    const fixtures = "**/*.fixture.{ts,tsx}";
    expect(harnessKnipClientServer(makeRepo(files).root)).toEqual({
      entry: ["src/client/*.ts!", "src/server/*.ts!", fixtures],
      ignore: ["harness.config.ts", "tooling/harness/**"],
      ignoreDependencies: [],
    });
  });
});
