import ts from "typescript";
import { describe, expect, it } from "vitest";
import { pocketbaseModuleRules } from "./module-rules.ts";

const ENTRY = "pb_hooks/notes.pb.ts";
const HANDLERS = "pb_hooks/modules/notes/handlers.ts";
const DOMAIN = "pb_hooks/modules/notes/domain/title.ts";
const LIB = "pb_hooks/lib/stamp.ts";

function rules(name: string, text: string): [string, number][] {
  const source = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true);
  return pocketbaseModuleRules(name, source, ts).map(({ rule, line }) => [rule, line]);
}

const handler = (body: string): string => `routerAdd("POST", "/api/notes", (event) => {\n  ${body}\n});\n`;

describe("pocketbase module boundaries", () => {
  it.each([
    handler('const notes = require<typeof import("./modules/notes/index.js")>(`${__hooks}/modules/notes/index.js`);'),
    handler("const notes = require(`${__hooks}/modules/notes/index.ts`);"),
    handler("const notes = require(`${__hooks}/modules/notes`);"),
    handler("const stamp = require(`${__hooks}/lib/stamp.js`);"),
    handler('let n: import("./modules/notes/index.js").Notes;'),
  ])("accepts an entry that requires a module through its index or a helper in lib/: %s", (text) => {
    expect(rules(ENTRY, text)).toEqual([]);
  });

  it.each([
    [handler("const h = require(`${__hooks}/modules/notes/handlers.js`);"), 2],
    [handler('let h: import("./modules/notes/handlers.js").Handlers;'), 2],
    [handler('const h = require<typeof import("./modules/notes/index.js")>(`${__hooks}/modules/notes/data/notes.js`);'), 2],
  ])("reports an entry that reaches past a module's index: %s", (text, line) => {
    expect(rules(ENTRY, text)).toEqual([["module-public-api", line]]);
  });

  it.each([
    'import { a } from "./domain/title.ts";\n',
    'import { a } from "../../lib/stamp.ts";\n',
    'import type { Tags } from "../tags/index.ts";\n',
    'import { a } from "../tags/domain/tag.fixture.ts";\n',
    "const tags = require(`${__hooks}/modules/tags/index.js`);\n",
    'import { a } from "./data/notes.ts";\n',
  ])("accepts a module that imports its own files, a helper, another module's index or a fixture: %s", (text) => {
    expect(rules(HANDLERS, text)).toEqual([]);
  });

  it.each([
    'import { tag } from "../tags/domain/tag.ts";\n',
    'import type { Tag } from "../tags/types.ts";\n',
    "const tags = require(`${__hooks}/modules/tags/handlers.js`);\n",
    'let t: import("../tags/data/tags.js").Tags;\n',
  ])("reports a module that reaches into another module: %s", (text) => {
    expect(rules(HANDLERS, text)).toEqual([["module-public-api", 1]]);
  });

  it.each([
    'import { notes } from "../modules/notes/index.ts";\n',
    "const notes = require(`${__hooks}/modules/notes/index.js`);\n",
    'let n: import("../modules/notes/index.js").Notes;\n',
  ])("reports lib/ requiring a module: %s", (text) => {
    expect(rules(LIB, text)).toEqual([["lib-not-modules", 1]]);
  });

  it("reports a lib/ file that reaches past a module's index once per rule", () => {
    expect(rules(LIB, 'import { h } from "../modules/notes/handlers.ts";\n')).toEqual([
      ["module-public-api", 1],
      ["lib-not-modules", 1],
    ]);
  });

  it.each([
    ['const fs = require("./other.js");\n', 1],
    ["export const name = (): string => $app.settings().meta.appName;\n", 1],
    ['export const at = (): unknown => $os.getenv("TZ");\n', 1],
    ['import { notes } from "../data/notes.ts";\n', 1],
    ['import type { Note } from "../data/notes.ts";\n', 1],
    ['import { tags } from "../../tags/data/tags.ts";\n', 2],
  ])("reports what makes a domain/ rule impure: %s", (text, count) => {
    expect(rules(DOMAIN, text).filter(([rule]) => rule === "domain-pure")).toHaveLength(1);
    expect(rules(DOMAIN, text)).toHaveLength(count);
  });

  it.each([
    'import { stamp } from "../../../lib/stamp.ts";\nexport const title = (n: string): string => stamp(n);\n',
    'import { tag } from "./tag.ts";\nexport type Tag = typeof tag;\n',
    "export const { $app: alias } = { $app: 1 };\n",
  ])("accepts a pure domain/ rule: %s", (text) => {
    expect(rules(DOMAIN, text)).toEqual([]);
  });

  it.each(["pb_hooks/modules/notes/domain/title.test.ts", "pb_hooks/modules/notes/domain/title.fixture.ts"])(
    "leaves the test code beside a domain/ rule to the data it stands in for: %s",
    (file) => {
      expect(rules(file, 'import { notes } from "../data/notes.ts";\nexport const n = $app;\n')).toEqual([]);
    },
  );

  it("judges nothing outside pb_hooks/", () => {
    expect(rules("tests/notes/end.test.ts", 'import { h } from "../../pb_hooks/modules/notes/handlers.ts";\n')).toEqual([]);
    expect(rules("shared/values.ts", 'import { h } from "../pb_hooks/modules/notes/handlers.ts";\n')).toEqual([]);
  });

  it("gives each rule a message that names the place the code belongs", () => {
    const messages = (file: string, text: string) =>
      pocketbaseModuleRules(file, ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true), ts).map(({ message }) => message);
    expect(messages(ENTRY, handler("require(`${__hooks}/modules/notes/handlers.js`);"))).toEqual([
      "Require a module through its index.js, as in `${__hooks}/modules/<module>/index.js`; keep a module's other files to the module itself (PocketBase layout).",
    ]);
    expect(messages(LIB, "require(`${__hooks}/modules/notes/index.js`);\n")).toEqual([
      "pb_hooks/lib/ holds the helpers every module uses and requires no module; code that needs a module belongs in pb_hooks/modules/<module>/ (PocketBase layout).",
    ]);
    expect(messages(DOMAIN, "export const a = $app;\n")).toEqual([
      "Keep a module's domain/ rule plain TypeScript: require, PocketBase globals ($app, $http, $os and the rest) and the module's data/ belong in data/ or handlers.ts (PocketBase layout).",
    ]);
  });
});
