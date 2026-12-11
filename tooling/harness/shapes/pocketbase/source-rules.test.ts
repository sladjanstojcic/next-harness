import ts from "typescript";
import { describe, expect, it } from "vitest";
import { pocketbaseSourceRules } from "./source-rules.ts";

const ENTRY = "pb_hooks/sessions.pb.ts";

function rules(name: string, text: string): [string, number][] {
  const source = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true);
  return pocketbaseSourceRules(name, source, ts).map(({ rule, line }) => [rule, line]);
}

describe("pocketbase source rules", () => {
  it.each([
    ['import { end } from "./modules/sessions/handlers.ts";\n', [["pb-entry-module", 1]]],
    ['import type { Session } from "../types/contracts.ts";\n', [["pb-entry-module", 1]]],
    ["export const version = 1;\n", [["pb-entry-module", 1]]],
    ["export type Mode = 'a';\n", [["pb-entry-module", 1]]],
    ["const x = 1;\nexport {};\n", [["pb-entry-module", 2]]],
    ['import api = require("./modules/sessions/index");\n', [["pb-entry-module", 1]]],
    ['import type api = require("./modules/sessions/index");\n', [["pb-entry-module", 1]]],
  ])("reports top-level module syntax in an entry: %s", (text, expected) => {
    expect(rules(ENTRY, text)).toEqual(expected);
  });

  it("accepts an entry that takes its types through import() expressions and requires inside the handler", () => {
    const text =
      'routerAdd("POST", "/x", (e) => {\n  const s: import("./modules/sessions/index.ts").Api = require(`${__hooks}/modules/sessions/index.js`);\n  return s.end(e);\n});\n';
    expect(rules(ENTRY, text)).toEqual([]);
  });

  it("accepts a namespace alias in an entry: it leaves the file a script", () => {
    expect(rules(ENTRY, "namespace Pb { export const n = 1; }\nimport n = Pb.n;\n")).toEqual([]);
  });

  it.each([
    ['const api = require("./a.js");\n', 1],
    ['if (true) {\n  require("./a.js");\n}\n', 2],
    ['function f(x = require("./a.js")) { return x; }\n', 1],
  ])("reports require outside a function body: %s", (text, line) => {
    expect(rules(ENTRY, text)).toEqual([["pb-require-scope", line]]);
  });

  it.each([
    'onBootstrap((e) => { const a = require("./a.js"); e.next(); });\n',
    'function load() { return require("./a.js"); }\n',
    'const o = { run() { return require("./a.js"); } };\n',
  ])("accepts require inside a function body: %s", (text) => {
    expect(rules(ENTRY, text)).toEqual([]);
  });

  it("leaves a required module alone: it is a CommonJS module and may import and export", () => {
    expect(rules("pb_hooks/modules/sessions/handlers.ts", 'import type { A } from "../../../types/contracts.ts";\nexport function end() {}\n')).toEqual([]);
  });

  it.each([
    ['const a = require("./a.js");\n', 1],
    ["export const n = $app.settings();\n", 1],
    ['import fs from "node:fs";\n', 1],
    ['import { join } from "path";\n', 1],
    ["export const u = $http.send({});\n", 1],
    ["export const s = { $app };\n", 1],
    ["export const c = { [$app]: 1 };\n", 1],
    ['export { readFileSync } from "node:fs";\n', 1],
    ['export * from "node:fs";\n', 1],
    ['export const load = () => import("node:fs");\n', 1],
    ['import fs = require("node:fs");\n', 1],
    ["export const pause = () => sleep(5);\n", 1],
    ["export class Problem extends base($app) {}\n", 1],
  ])("reports what makes shared/ unloadable on one side: %s", (text, line) => {
    expect(rules("shared/listing-values.ts", text)).toEqual([["pb-shared-pure", line]]);
  });

  it.each(["export const { $app: value } = data;\n", 'import { $app as value } from "./values.ts";\n'])(
    "accepts a PocketBase global's name as a renamed property key in shared/: %s",
    (text) => {
      expect(rules("shared/listing-values.ts", text)).toEqual([]);
    },
  );

  it.each([
    'export { A } from "./other-values.ts";\n',
    'export const load = () => import("./other-values.ts");\n',
    'import other = require("./other-values");\n',
    'export type Fs = typeof import("node:fs");\n',
    "export class Problem extends Base<typeof $app> implements Shape<typeof sleep> {}\n",
  ])("accepts a relative re-export, dynamic import or import assignment, and an import() type, in shared/: %s", (text) => {
    expect(rules("shared/listing-values.ts", text)).toEqual([]);
  });

  it("accepts plain values, types and a relative import in shared/", () => {
    expect(
      rules("shared/listing-values.ts", 'import { A } from "./other-values.ts";\nexport const LIST = [A] as const;\nexport type L = (typeof LIST)[number];\n'),
    ).toEqual([]);
  });
});
