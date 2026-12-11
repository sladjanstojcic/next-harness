import { describe, expect, it } from "vitest";
import { auditSource } from "../../core/audit/content-rules.ts";
import { ts } from "../../tools/typescript.ts";
import { clientServerContent } from "./content.ts";
import { CLIENT_SERVER_LAYOUT, clientServerSourceRules } from "./source-rules.ts";

const findings = (path: string, text: string) => clientServerSourceRules(path, ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true), ts);
const rules = (path: string, text: string): string[] => findings(path, text).map(({ rule }) => rule);
const audit = (path: string, text: string): string[] =>
  auditSource("/nowhere", { file: path, path, profile: clientServerContent }, text).map(({ rule }) => rule);

describe("entry-side", () => {
  it("reports an entry that imports the other side", () => {
    const text = 'import { a } from "./app/a.ts";\nimport { b } from "../server/app/b.ts";\n';
    expect(findings("src/client/notes.ts", text).map(({ rule, line }) => [rule, line])).toEqual([["entry-side", 2]]);
    expect(rules("src/server/notesd.ts", 'import { a } from "../../src/client/app/a.ts";')).toEqual(["entry-side"]);
  });

  it("reports an entry that imports another file at a side's top", () => {
    expect(rules("src/server/notesd.ts", 'import { b } from "./notebook.ts";')).toEqual(["entry-side"]);
    expect(rules("src/client/notes.ts", 'import { b } from "../server/notes-server.ts";')).toEqual(["entry-side", "entry-side"]);
  });

  it("reports an entry that imports test code", () => {
    const text = 'import { cli } from "./app/cli.ts";\nimport { bridge } from "../../test/support/bridge.ts";\n';
    expect(findings("src/client/notes.ts", text).map(({ rule, line }) => [rule, line])).toEqual([["entry-side", 2]]);
  });

  it.each(["../../scripts/title.ts", "../../../outside.ts", "../top.ts"])("reports an entry that imports %s, outside what is delivered", (specifier) => {
    expect(findings("src/client/notes.ts", `import { t } from "${specifier}";`).map(({ message }) => message)).toEqual([
      `An entry imports only src/client/ and src/shared/, the folders delivered with it: move the code it needs into src/client/app/ ${CLIENT_SERVER_LAYOUT}`,
    ]);
  });

  it.each([
    ["src/client/notes.ts", 'import { cli } from "./app/cli.ts";\nimport { n } from "../shared/n.ts";\n'],
    ["src/server/notesd.ts", 'import { s } from "./modules/notebook/index.ts";\nimport { n } from "../shared/notes/n.ts";\n'],
  ])("passes an entry that imports its own side and shared code: %s", (path, text) => {
    expect(rules(path, text)).toEqual([]);
  });

  it("judges a test or a fixture beside an entry as no entry", () => {
    expect(rules("src/client/notes.int.test.ts", 'import { main } from "./notes.ts";\nimport { b } from "../../scripts/b.ts";\n')).toEqual([]);
    expect(rules("src/server/notesd.fixture.ts", 'import { main } from "./notesd.ts";\n')).toEqual([]);
  });

  it("judges only the entries at a side's top", () => {
    expect(rules("src/client/app/cli.ts", 'import { a } from "../notes.ts";\nimport { b } from "../../server/b.ts";\n')).toEqual([]);
  });
});

describe("packages", () => {
  it.each([
    ["src/server/modules/notebook/schemas.ts", 'import { z } from "zod";\n\nexport const note = z.object({ text: z.string() });\n'],
    ["src/client/lib/env.ts", 'import { z } from "zod";\nimport fs from "fs";\n'],
    ["src/shared/protocol.ts", 'import { type Z, z } from "zod";\nexport { z };\n'],
    ["src/client/notes.ts", 'const z = await import("zod");\n'],
  ])("lets %s load a package at run time", (path, text) => {
    expect(rules(path, text)).toEqual([]);
  });

  it.each(["#/shared/note.ts", "@/shared/note.ts"])("sends the alias %s to a relative import, as the layout maps none", (specifier) => {
    expect(findings("src/server/app/a.ts", `import { n } from "${specifier}";`).map(({ rule, message }) => [rule, message])).toEqual([
      ["node-import", `Import src/ code by its relative path with the .ts extension: this layout maps no #/ or @/ alias ${CLIENT_SERVER_LAYOUT}`],
    ]);
  });

  it.each(['import { n } from "#contract";\n', 'import type { Note } from "#/shared/note.ts";\n', 'export type { Note } from "@/shared/note.ts";\n'])(
    "leaves a package.json imports mapping and an erased alias import alone: %s",
    (text) => {
      expect(rules("src/server/app/a.ts", text)).toEqual([]);
    },
  );
});

describe("the other source rules", () => {
  it.each([
    ["src/client/notes.ts", "../shared/a"],
    ["src/client/a.ts", "./a"],
    ["src/shared/a.ts", "./a"],
    ["src/server/lib/clock.test.ts", "./a"],
    ["src/server/lib/clock.fixture.ts", "./a"],
  ])("reports node-import in %s", (path, file) => {
    expect(rules(path, `import { a } from "${file}.js";`)).toEqual(["node-import"]);
    expect(rules(path, `import { a } from "${file}";`)).toEqual(["node-import"]);
    expect(rules(path, `import rows from "${file}.json" with { type: "json" };`)).toEqual([]);
  });

  it("reports server-only, and the core rules report Next directives", () => {
    expect(rules("src/server/a.ts", 'import "server-only";')).toEqual(["server-only"]);
    expect(audit("src/client/a.ts", '"use client";\nexport const a = 1;\n')).toEqual(["use-client-placement"]);
    expect(audit("src/server/a.ts", '"use server";\nexport const a = 1;\n')).toEqual(["use-server-placement"]);
  });

  it("judges only src/", () => {
    expect(rules("eslint.config.ts", 'import { a } from "./a";\nimport x from "eslint";\n')).toEqual([]);
  });

  it("ends every message with the layout", () => {
    const text = 'import { a } from "./app/a";\nimport { b } from "../server/app/b.ts";\nimport { c } from "#/c.ts";\nimport "server-only";\n';
    const found = findings("src/client/notes.ts", text);
    expect(found.map(({ rule }) => rule).sort()).toEqual(["entry-side", "node-import", "node-import", "server-only"]);
    for (const { message } of found) expect(message.endsWith(CLIENT_SERVER_LAYOUT)).toBe(true);
  });
});

describe("the core content rules with the client-server profile", () => {
  it.each(["src/client/app/cli.ts", "src/shared/a.ts", "src/client/notes.ts", "src/server/notesd.ts", "src/server/modules/notebook/data/env.ts"])(
    "reports process.env in %s",
    (path) => {
      expect(audit(path, "export const x = process.env.X;\n")).toEqual(["env-access"]);
    },
  );

  it("reads process.env in each side's lib/env.ts only, and tells shared code to take the value as an argument", () => {
    expect(audit("src/client/lib/env.ts", "export const x = process.env.X;\n")).toEqual([]);
    expect(audit("src/server/lib/env.ts", "export const x = process.env.X;\n")).toEqual([]);
    for (const file of ["src/client/app/cli.ts", "src/shared/protocol.ts"]) {
      const [found] = auditSource("/nowhere", { file, path: file, profile: clientServerContent }, "process.env.X;\n");
      expect(found?.message).toBe(
        `Read process.env in your side's src/client/lib/env.ts or src/server/lib/env.ts and import the value from there; src/shared/ imports neither side, so its function takes the value as an argument from the side that calls it ${CLIENT_SERVER_LAYOUT}`,
      );
    }
  });

  it("leaves the clock of an integration test alone, not of a unit test", () => {
    expect(audit("src/server/lib/a.test.ts", "export const now = Date.now();\n")).toEqual(["test-determinism"]);
    expect(audit("src/server/lib/a.int.test.ts", "export const now = Date.now();\n")).toEqual([]);
  });

  it("advises a fixed clock or seed, or an integration test's name", () => {
    const file = "src/server/lib/a.test.ts";
    const [found] = auditSource("/nowhere", { file, path: file, profile: clientServerContent }, "Math.random();\n");
    expect(found?.message).toBe(
      `Math.random() needs a fixed clock or seed; a test that starts a program or opens a socket is <name>.int.test.ts, beside the data/ or app/ file it tests or beside the program's entry ${CLIENT_SERVER_LAYOUT}`,
    );
  });

  it("asks for a test beside each domain rule of either side", () => {
    const file = "src/server/modules/notebook/domain/order.ts";
    const [found] = auditSource("/nowhere", { file, path: file, profile: clientServerContent }, "export const order = 1;\n");
    expect(found).toMatchObject({
      rule: "domain-test",
      message: `Put the domain rule's test beside it at ${file.replace(/\.ts$/, ".test.ts")} ${CLIENT_SERVER_LAYOUT}`,
    });
    expect(audit("src/client/modules/notes/domain/search/rank.ts", "export const rank = 1;\n")).toEqual(["domain-test"]);
    expect(audit("src/server/modules/notebook/domain/order.test.ts", "export const order = 1;\n")).toEqual([]);
    expect(audit("src/server/modules/notebook/data/store.ts", "export const store = 1;\n")).toEqual([]);
  });
});
