import ts from "typescript";
import { posix } from "node:path";
import { describe, expect, it } from "vitest";
import { pocketbaseModuleRules } from "./module-rules.ts";
import { pocketbaseSourceRules } from "./source-rules.ts";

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
    "const tags = require(`${__hooks}/modules/tags/index.js`);\n",
    'import { a } from "./data/notes.ts";\n',
  ])("accepts a module that imports its own files, a helper or another module's index: %s", (text) => {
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
    ['routerAdd("GET", "/api/notes", () => undefined);\n', 1],
    ["export const boot = (): void => onBootstrap(() => undefined);\n", 1],
    ["export const hook = onRecordAfterCreateSuccess;\n", 1],
    ['export const at = (): void => cronAdd("notes", "* * * * *", () => undefined);\n', 1],
    ["export const hook = onRecordAuthWithOAuth2Request;\n", 1],
    ["export const wait = (): void => sleep(5);\n", 1],
    ["export const mail = (): unknown => new MailerMessage();\n", 1],
    ["export const fail = (): Error => new ValidationError({});\n", 1],
    ["export const record = (): unknown => Record;\n", 1],
    ["export class Problem extends baseFor($app) {}\n", 1],
  ])("reports what makes a domain/ rule impure: %s", (text, count) => {
    expect(rules(DOMAIN, text).filter(([rule]) => rule === "domain-pure")).toHaveLength(1);
    expect(rules(DOMAIN, text)).toHaveLength(count);
  });

  it.each([
    'import { stamp } from "../../../lib/stamp.ts";\nexport const title = (n: string): string => stamp(n);\n',
    'import { tag } from "./tag.ts";\nexport type Tag = typeof tag;\n',
    "export const { $app: alias } = { $app: 1 };\n",
    "export type Host = typeof $app;\n",
    "export type Hook = typeof routerAdd;\n",
    "export const run = (onRecord: () => void): void => onRecord();\n",
    "export type Counts = Record<string, number>;\n",
    "export class Problem extends Base<typeof $app> implements Shape<typeof $app> {}\n",
    "export interface Hooked extends Shape<typeof $app> {}\n",
    'import { ValidationError } from "./errors.ts";\nexport const fail = (): Error => new ValidationError();\n',
    "export const wait = (sleep: (ms: number) => void): void => sleep(5);\n",
    "class Field {}\nexport const field = (): Field => new Field();\n",
  ])("accepts a pure domain/ rule: %s", (text) => {
    expect(rules(DOMAIN, text)).toEqual([]);
  });

  it.each(["pb_hooks/modules/notes/domain/title.test.ts", "pb_hooks/modules/notes/domain/title.fixture.ts"])(
    "leaves the test code beside a domain/ rule to the data it stands in for: %s",
    (file) => {
      expect(rules(file, 'import { notes } from "../data/notes.ts";\nexport const n = $app;\n')).toEqual([]);
    },
  );

  it.each([
    ["shared/values.ts", 'export { endNote } from "../pb_hooks/modules/notes/handlers.js";\n'],
    ["types/host.d.ts", 'type Handlers = import("../pb_hooks/modules/notes/handlers.js").Handlers;\n'],
    ["tests/notes/end.test.ts", 'import { h } from "../../pb_hooks/modules/notes/handlers.ts";\n'],
  ])("reports the rest of the workspace reaching past a module's index: %s", (file, text) => {
    expect(rules(file, text)).toEqual([["module-public-api", 1]]);
  });

  it("accepts the rest of the workspace reaching a module through its index", () => {
    expect(rules("shared/values.ts", 'export type { Note } from "../pb_hooks/modules/notes/index.js";\n')).toEqual([]);
  });

  it.each([
    [HANDLERS, 'import { a } from "../tags/domain/tag.fixture.ts";\n'],
    [HANDLERS, 'import { a } from "./domain/title.fixture.ts";\n'],
    [DOMAIN, 'import { a } from "./title.test.ts";\n'],
    [LIB, "const f = require(`${__hooks}/lib/stamp.fixture.js`);\n"],
    ["pb_hooks/modules/notes/schemas.ts", 'export { session } from "../../../tests/sessions/data.ts";\n'],
    ["shared/values.ts", 'import { session } from "../tests/sessions/data.ts";\n'],
  ])("reports production code that loads a test, a fixture or a file in tests/: %s %s", (file, text) => {
    expect(rules(file, text)).toEqual([["pb-not-to-test", 1]]);
  });

  it.each([
    "pb_hooks/modules/notes/domain/title.test.ts",
    "pb_hooks/modules/notes/handlers.test.ts",
    "pb_hooks/modules/notes/domain/title.fixture.ts",
    "tests/notes/end.test.ts",
  ])("lets test code load another module's fixture: %s", (file) => {
    const fixture = file.startsWith("tests/") ? "../../pb_hooks/modules/tags/domain/tag.fixture.ts" : "../../tags/domain/tag.fixture.ts";
    const from = file.endsWith("handlers.test.ts") ? fixture.replace("../../", "../") : fixture;
    expect(rules(file, `import { a } from "${from}";\n`)).toEqual([]);
  });

  it.each([
    ["tests/notes/end.test.ts", 'import { session } from "../sessions/data.ts";\n'],
    ["tests/sessions/data.ts", 'export { tag } from "../../pb_hooks/modules/tags/domain/tag.fixture.ts";\n'],
  ])("lets test code load a helper in tests/: %s", (file, text) => {
    expect(rules(file, text)).toEqual([]);
  });

  it("gives code outside pb_hooks/ advice it can follow, which then passes every PocketBase rule", () => {
    const all = (file: string, text: string): string[] => {
      const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
      return [...pocketbaseSourceRules(file, source, ts), ...pocketbaseModuleRules(file, source, ts)].map(({ rule, message }) => `${rule} ${message}`);
    };
    const outside =
      'module-public-api Outside pb_hooks/, reach a module only through its index, as in `import type { Note } from "../pb_hooks/modules/<module>/index.js"`; a value the app and a module both need goes in shared/<name>.ts (PocketBase layout).';
    expect(all("shared/values.ts", 'export { endNote } from "../pb_hooks/modules/notes/handlers.js";\n')).toEqual([outside]);
    expect(all("types/host.d.ts", 'type Handlers = import("../pb_hooks/modules/notes/handlers.js").Handlers;\n')).toEqual([outside]);
    expect(all("shared/values.ts", 'export type { Note } from "../pb_hooks/modules/notes/index.js";\n')).toEqual([]);
    expect(all("shared/values.ts", "export const endNote = (title: string): string => `${title} (ended)`;\n")).toEqual([]);
    expect(all(HANDLERS, 'import { endNote } from "../../../shared/values.ts";\nexport const end = endNote;\n')).toEqual([]);
  });

  it.each([
    [HANDLERS, "the module's domain/ or data/", "./domain/session.ts", DOMAIN.replace("title", "session")],
    [LIB, "pb_hooks/lib/", "./session.ts", "pb_hooks/lib/session.ts"],
    [ENTRY, "pb_hooks/lib/", "${__hooks}/lib/session.js", "pb_hooks/lib/session.ts"],
    ["shared/read.ts", "shared/", "./session.ts", "shared/session.ts"],
  ])("tells %s that loads a tests/ helper to move it into %s, which then passes every PocketBase rule", (file, place, specifier, moved) => {
    const all = (path: string, text: string): string[] => {
      const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
      return [...pocketbaseSourceRules(path, source, ts), ...pocketbaseModuleRules(path, source, ts)].map(({ rule, message }) => `${rule} ${message}`);
    };
    const load = (from: string): string =>
      file === ENTRY ? handler(`const s = require(\`${from}\`).session;`) : `import { session } from "${from}";\nexport const s = session;\n`;
    const helper = posix.relative(posix.dirname(file), "tests/sessions/data.ts");
    const [finding, ...rest] = all(file, load(file === ENTRY ? "${__hooks}/../tests/sessions/data.js" : helper));
    expect(rest).toEqual([]);
    expect(finding).toMatch(/^pb-not-to-test /);
    expect(finding).toContain(place);
    expect(all(file, load(specifier))).toEqual([]);
    expect(all(moved, 'export const session = "s1";\n')).toEqual([]);
  });

  it.each([
    handler('const notes = require("./modules/notes/index.js");'),
    handler('const tags = require<typeof import("./modules/tags/index.js")>("./dist/pb_hooks/modules/tags/handlers.js");'),
    handler('const stamp = require("../lib/stamp.js");'),
  ])("reports an entry's relative require, which PocketBase resolves from its working folder: %s", (text) => {
    expect(rules(ENTRY, text)).toEqual([["pb-require-path", 2]]);
  });

  it("keeps a module's relative require file-relative", () => {
    expect(rules(HANDLERS, 'const t = require("./domain/title.js");\n')).toEqual([]);
    expect(rules(HANDLERS, 'const t = require("../tags/handlers.js");\n')).toEqual([["module-public-api", 1]]);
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
    expect(messages(ENTRY, handler('require("./modules/notes/index.js");'))).toEqual([
      "Require from an entry through the hooks folder, as in `${__hooks}/modules/<module>/index.js`: PocketBase resolves a relative path from the folder it was started in, not from the entry (PocketBase layout).",
    ]);
    expect(messages(HANDLERS, 'import { a } from "./domain/title.fixture.ts";\n')).toEqual([
      "Only test code loads a test, a fixture or a file in tests/: move the value production needs into the module's domain/ or data/, as in pb_hooks/modules/<module>/domain/<name>.ts (PocketBase layout).",
    ]);
    expect(messages(DOMAIN, "export const a = $app;\n")).toEqual([
      "Keep a module's domain/ rule plain TypeScript: require, PocketBase globals ($app, $http, $os and the rest) and the module's data/ belong in data/ or handlers.ts (PocketBase layout).",
    ]);
  });
});
