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

  it("judges only the entries at a side's top", () => {
    expect(rules("src/client/app/cli.ts", 'import { a } from "../notes.ts";\nimport { b } from "../../server/b.ts";\n')).toEqual([]);
  });
});

describe("runtime-package", () => {
  it("reports a package import in src/", () => {
    expect(rules("src/client/a.ts", 'import { z } from "zod";')).toEqual(["runtime-package"]);
    expect(rules("src/client/notes.ts", 'import "zod";')).toEqual(["runtime-package"]);
    expect(rules("src/server/a.ts", 'export { z } from "zod";')).toEqual(["runtime-package"]);
    expect(rules("src/server/a.ts", 'const z = await import("zod");')).toEqual(["runtime-package"]);
  });

  it.each(["fs", "path", "fs/promises", "child_process"])("advises node: for the built-in %s", (name) => {
    const found = findings("src/client/app/a.ts", `import fs from "${name}";`);
    expect(found.map(({ rule }) => rule)).toEqual(["runtime-package"]);
    expect(found[0]?.message).toContain(`node:${name}`);
  });

  it.each(['import type { Z } from "zod";', 'export type { Z } from "zod";', 'import fs from "node:fs";', 'import { b } from "./b.ts";'])(
    "passes %s",
    (text) => {
      expect(rules("src/client/app/a.ts", text)).toEqual([]);
    },
  );

  it.each(['import { type Z, z } from "zod";', 'import { type Z, type Y } from "zod";', 'export { type Z } from "zod";'])(
    "reports %s, which Node still loads after it strips the types",
    (text) => {
      expect(rules("src/client/app/a.ts", text)).toEqual(["runtime-package"]);
    },
  );

  it("lets tests import packages", () => {
    expect(rules("test/a.test.ts", 'import { z } from "zod";\nimport fs from "fs";\n')).toEqual([]);
  });
});

describe("the other source rules", () => {
  it.each([
    ["src/client/notes.ts", "../shared/a"],
    ["src/client/a.ts", "./a"],
    ["src/shared/a.ts", "./a"],
    ["test/a.test.ts", "./a"],
    ["test/support/fake.ts", "./a"],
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

  it("judges only src/ and test/", () => {
    expect(rules("eslint.config.ts", 'import { a } from "./a";\nimport x from "eslint";\n')).toEqual([]);
  });

  it("ends every message with the layout", () => {
    const text = 'import { a } from "./app/a";\nimport { b } from "../server/app/b.ts";\nimport fs from "fs";\nimport "server-only";\n';
    const found = findings("src/client/notes.ts", text);
    expect(found.map(({ rule }) => rule).sort()).toEqual(["entry-side", "node-import", "runtime-package", "server-only"]);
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
    expect(audit("test/a.test.ts", "export const now = Date.now();\n")).toEqual(["test-determinism"]);
    expect(audit("test/a.int.test.ts", "export const now = Date.now();\n")).toEqual([]);
  });

  it("advises a fixed clock or seed, or an integration test's name", () => {
    const [found] = auditSource("/nowhere", { file: "test/a.test.ts", path: "test/a.test.ts", profile: clientServerContent }, "Math.random();\n");
    expect(found?.message).toBe(
      `Math.random() needs a fixed clock or seed; a test that starts a program or opens a socket is test/<name>.int.test.ts ${CLIENT_SERVER_LAYOUT}`,
    );
  });
});
