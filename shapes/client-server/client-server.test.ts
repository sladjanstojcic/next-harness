import { posix } from "node:path";
import { describe, expect, it } from "vitest";
import { checkPath, resolveHarness } from "../../core/path-check.ts";
import { makeRepo } from "../../testing/temp-repo.ts";
import { shapeOf } from "../index.ts";
import type { PathRule } from "../shape.ts";
import { CLIENT_SERVER_PROBES, nodeClientServer } from "./client-server.ts";
import { CLIENT_SERVER_LAYOUT } from "./source-rules.ts";

const TOOL = "apps/tool";
const CONFIG = `export default { workspaces: [{ path: "${TOOL}", shape: "node-client-server", test: "test" }], root: { entries: ["apps"] } };\n`;
const harness = () => resolveHarness(makeRepo({ "harness.config.ts": CONFIG }).root);
const verdictOf = (file: string) => checkPath(`${TOOL}/${file}`, harness());

const allowed = [
  "src/server/notesd.ts",
  "src/server/app/listeners/socket.ts",
  "src/server/lib/log.ts",
  "src/server/lib/time/clock.ts",
  ...["index.ts", "handlers.ts", "types.ts", "schemas.ts", "domain/order.ts", "domain/search/rank.ts", "data/store.ts", "data/files/reader.ts"].map(
    (file) => `src/server/modules/notebook/${file}`,
  ),
  "src/client/notes.ts",
  "src/client/app/cli.ts",
  "src/client/modules/notes/commands.ts",
  "src/client/modules/notes/data/request.ts",
  "src/shared/names.ts",
  "src/shared/notes/note.ts",
  "src/server/modules/notebook/data/notes.json",
  "test/names.test.ts",
  "test/socket.int.test.ts",
  "test/store.fixture.ts",
  "test/support/fake-program.ts",
  "tsconfig.json",
  "package.json",
  "pnpm-lock.yaml",
  ".gitattributes",
  "README.md",
];

const denied: [string, PathRule][] = [
  ["bin/notes.ts", "src-shape"],
  ["src/server/notes.json", "src-shape"],
  ["src/server/notebook/x.ts", "src-shape"],
  ["src/server/store/notes.ts", "src-shape"],
  ["src/server/app/listeners/http/x.ts", "nesting"],
  ["src/client/lib/utils/x.ts", "generic-folder"],
  ["src/server/modules/notebook/store.ts", "module-shape"],
  ["src/server/modules/notebook/commands.ts", "module-shape"],
  ["src/server/modules/notebook/server.ts", "module-shape"],
  ["src/client/modules/notes/handlers.ts", "module-shape"],
  ["src/server/modules/notebook/data/helpers/x.ts", "generic-folder"],
  ["src/server/modules/notebook/domain/a/b/c.ts", "nesting"],
  ["src/shared/notes/v1/note.ts", "nesting"],
  ["src/shared/utils/x.ts", "generic-folder"],
  ["src/index.ts", "src-shape"],
  ["src/lib/a.ts", "src-shape"],
  ["src/client/a.tsx", "file-name"],
  ["src/client/a.test.ts", "test-place"],
  ["src/server/modules/notebook/data/store.fixture.ts", "test-place"],
  ["test/a.ts", "test-place"],
  ["test/support/x/y.ts", "nesting"],
  ["test/support/a.test.ts", "test-place"],
  ["test/unit/a.test.ts", "nesting"],
  ["src/client/a.mjs", "js-file"],
  ["src/server/modules/notebook/domain/score.py", "file-name"],
  ["src/server/modules/notebook/domain/search/rank.mts", "file-name"],
  ["src/shared/notes/note.mts", "file-name"],
  ["src/shared/names.json", "file-name"],
  ["src/server/modules/notes.v2/handlers.ts", "file-name"],
  ["src/shared/protocol.v1/note.ts", "file-name"],
  ["src/client/app/set.up/keys.ts", "file-name"],
  ["src/server/modules/notebook.ts", "src-shape"],
  ["public/x.svg", "unknown-root"],
];

const reasonOf = (file: string): string => {
  const verdict = verdictOf(file);
  return verdict.ok ? "" : verdict.reason;
};

describe("the node-client-server shape's paths", () => {
  it.each(allowed)("allows %s", (file) => {
    expect(verdictOf(file)).toEqual({ ok: true });
  });

  it.each(denied)("denies %s as %s, in the client-server layout's words", (file, rule) => {
    const verdict = verdictOf(file);
    expect(verdict).toMatchObject({ ok: false, rule });
    if (!verdict.ok) expect(verdict.reason.endsWith(CLIENT_SERVER_LAYOUT), verdict.reason).toBe(true);
  });

  it("denies JavaScript with the shape's own advice", () => {
    expect(verdictOf("src/client/a.mjs")).toEqual({ ok: false, rule: "js-file", reason: nodeClientServer.jsAdvice });
  });

  it("sends an entry in bin/ to the top of its side", () => {
    expect(reasonOf("bin/notes.ts")).toMatch(
      /^bin\/ is gone: each program's entry belongs at the top of its side, src\/client\/<program>\.ts or src\/server\/<program>\.ts/,
    );
  });

  it("sends code in a side's area folder to a module, in that side's words", () => {
    expect(reasonOf("src/server/store/notes.ts")).toBe(
      "src/server/ takes its entries, app/, modules/<module>/ and lib/: a feature and its request handlers belong in src/server/modules/<module>/ (handlers.ts, domain/, data/), the listeners and the registration of handlers in src/server/app/, and helpers every module uses in src/server/lib/ (client-server layout)",
    );
    expect(reasonOf("src/client/setup/keys.ts")).toBe(
      "src/client/ takes its entries, app/, modules/<module>/ and lib/: a feature and its commands belong in src/client/modules/<module>/ (commands.ts, domain/, data/), the reading of arguments in src/client/app/, and helpers every module uses in src/client/lib/ (client-server layout)",
    );
  });

  it("sends code used across areas of lib/ to lib/ itself, and of app/ to lib/", () => {
    expect(reasonOf("src/client/lib/utils/x.ts")).toMatch(/code used across areas belongs in src\/client\/lib\/ itself \(client-server layout\)$/);
    expect(reasonOf("src/server/app/misc/x.ts")).toMatch(/code used across areas belongs in src\/server\/lib\/ \(client-server layout\)$/);
  });

  it("sends a side's own module file to that side", () => {
    expect(reasonOf("src/client/modules/notes/handlers.ts")).toBe(
      "A command module has no handlers.ts: the service's handlers belong in src/server/modules/<module>/handlers.ts (client-server layout)",
    );
    expect(reasonOf("src/server/modules/notebook/commands.ts")).toBe(
      "A service module has no commands.ts: the command's code belongs in src/client/modules/<module>/commands.ts (client-server layout)",
    );
  });

  it.each([
    ["src/server/modules/notebook/domain", "Use one area subfolder, or split a new src/server/modules/<module>/", "search/rank.ts"],
    [
      "src/client/modules/notes/data/files",
      "An area permits no subfolder: move part of it into a second area beside it in data/, or split a new src/client/modules/<module>/",
      "../uploads/reader.ts",
    ],
    ["src/server/app", "Move feature code into src/server/modules/<module>/", "../modules/notebook/domain/order.ts"],
    ["src/client/lib/time", "Move feature code into src/client/modules/<module>/", "../../modules/notes/domain/clock.ts"],
    ["src/client", "src/client/ holds only the entries: move start-up code into src/client/app/", "app/start.ts"],
  ])("tells a full %s how to split, and where shared code goes", (folder, start, destination) => {
    const guidance = nodeClientServer.folderGuidance(folder);
    expect(guidance.startsWith(start), guidance).toBe(true);
    const side = /src\/(client|server)/.exec(folder)?.[1] ?? "";
    expect(guidance).toContain(`src/${side}/lib/`);
    expect(guidance).toContain("src/shared/");
    expect(guidance.endsWith(CLIENT_SERVER_LAYOUT)).toBe(true);
    expect(verdictOf(posix.join(folder, destination))).toEqual({ ok: true });
  });

  it.each([
    ["src/shared", "Use one area subfolder", "notes/note.ts"],
    ["src/shared/notes", "An area permits no subfolder: move part of it into a second area beside it in src/shared/", "../tags/tag.ts"],
  ])("tells a full %s how to split", (folder, start, destination) => {
    const guidance = nodeClientServer.folderGuidance(folder);
    expect(guidance.startsWith(start), guidance).toBe(true);
    expect(guidance.endsWith(CLIENT_SERVER_LAYOUT)).toBe(true);
    expect(verdictOf(posix.join(folder, destination))).toEqual({ ok: true });
  });

  it("names a full area of a workspace below the root by its side", () => {
    expect(nodeClientServer.folderGuidance("tools/kit/src/client/modules/notes/data/files")).toBe(
      nodeClientServer.folderGuidance("src/client/modules/notes/data/files"),
    );
  });

  it("sends a file at the top of test/ that is not a test to test/support/", () => {
    const verdict = verdictOf("test/a.ts");
    expect(verdict.ok ? "" : verdict.reason).toMatch(/only <name>\.test\.ts and <name>\.fixture\.ts files at the top of test\/.*test\/support\//);
  });

  it("sends a fixture in test/support/ to the top of test/, where the tests that use it are", () => {
    const verdict = verdictOf("test/support/store.fixture.ts");
    expect(verdict).toMatchObject({ ok: false, rule: "test-place" });
    expect(verdict.ok ? "" : verdict.reason).toMatch(/^Put a fixture at the top of test\/ as <name>\.fixture\.ts, beside the tests that use it/);
  });

  it("sends a test in test/support/ to the top of test/", () => {
    const verdict = verdictOf("test/support/a.test.ts");
    expect(verdict.ok ? "" : verdict.reason).toMatch(/^Put the test at the top of test\/ as <name>\.test\.ts/);
  });

  it("lists the contract's area folders and each side's entries in the code index", () => {
    const files = {
      "src/shared/protocol.ts": "export const encode = 1;\n",
      "src/shared/notes/note.ts": "export const isNote = 1;\n",
      "src/client/notes.ts": "export const notes = 1;\n",
      "src/server/notesd.ts": "export const notesd = 1;\n",
    };
    const index = nodeClientServer.codeIndex?.(makeRepo(files).root).join("\n") ?? "";
    expect(index).toContain("- `notes/note.ts`: `isNote`");
    expect(index).toContain("- `protocol.ts`: `encode`");
    expect(index).toContain("## src/client\n\n- `notes.ts`: `notes`");
    expect(index).toContain("## src/server\n\n- `notesd.ts`: `notesd`");
  });

  it("lists each side's modules by their index.ts after src/shared/ in the code index", () => {
    const files = {
      "src/shared/protocol.ts": "export const encode = 1;\n",
      "src/server/modules/notebook/index.ts": 'export { order } from "./domain/order.ts";\n',
      "src/server/modules/notebook/domain/order.ts": "export const order = 1;\nexport const hidden = 2;\n",
      "src/client/modules/notes/index.ts": "export const showNotes = 1;\n",
    };
    const index = nodeClientServer.codeIndex?.(makeRepo(files).root).join("\n") ?? "";
    expect(index).toContain("## server notebook\n\n- `index.ts`: `order`");
    expect(index).toContain("## client notes\n\n- `index.ts`: `showNotes`");
    expect(index).not.toContain("hidden");
    expect(index.indexOf("## src/shared")).toBeLessThan(index.indexOf("## client notes"));
  });

  it("is the shape the config names, with probes the shape allows", () => {
    expect(shapeOf("node-client-server")).toBe(nodeClientServer);
    for (const probe of CLIENT_SERVER_PROBES) expect(verdictOf(probe.replaceAll("{name}", "probe")), probe).toEqual({ ok: true });
  });
});
