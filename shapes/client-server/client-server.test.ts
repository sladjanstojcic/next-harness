import { posix } from "node:path";
import { describe, expect, it } from "vitest";
import { checkPath, resolveHarness } from "../../core/path-check.ts";
import { makeRepo } from "../../testing/temp-repo.ts";
import { shapeOf } from "../index.ts";
import type { PathRule } from "../shape.ts";
import { CLIENT_SERVER_PROBES, nodeClientServer } from "./client-server.ts";
import { CLIENT_SERVER_LAYOUT } from "./source-rules.ts";

const TOOL = "apps/tool";
const CONFIG = `export default { workspaces: [{ path: "${TOOL}", shape: "node-client-server" }], root: { entries: ["apps"] } };\n`;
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
  "src/server/modules/notebook/domain/order.test.ts",
  "src/server/modules/notebook/domain/order.test-d.ts",
  "src/server/modules/notebook/handlers.test.ts",
  "src/server/modules/notebook/data/store.int.test.ts",
  "src/server/modules/notebook/data/store.fixture.ts",
  "src/server/app/listeners/socket.int.test.ts",
  "src/client/notes.int.test.ts",
  "src/client/app/cli.test.ts",
  "src/server/lib/clock.fixture.ts",
  "src/shared/protocol.test.ts",
  "src/shared/notes/note.fixture.ts",
  "tsconfig.json",
  "vitest.config.ts",
  "vitest.int.config.ts",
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
  ["src/client/a.test.tsx", "file-name"],
  ["src/a.test.ts", "src-shape"],
  ["src/server/modules/notebook/domain/order.int.test.ts", "test-place"],
  ["src/server/lib/clock.int.test.ts", "test-place"],
  ["src/shared/protocol.int.test.ts", "test-place"],
  ["test/notebook.test.ts", "test-place"],
  ["test/a.ts", "test-place"],
  ["test/support/counting-ids.ts", "test-place"],
  ["test/support/x/y.ts", "test-place"],
  ["test/unit/a.test.ts", "test-place"],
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

  it("sends a file in test/, which is gone, beside its source as a test or a fixture", () => {
    for (const file of ["test/notebook.test.ts", "test/support/counting-ids.ts", "test/store.fixture.ts"]) {
      expect(reasonOf(file)).toBe(
        "Put the test beside its source as <name>.test.ts, and a stand-in tests share beside the code it stands in for as <name>.fixture.ts (client-server layout)",
      );
    }
    for (const destination of ["src/server/modules/notebook/handlers.test.ts", "src/server/modules/notebook/handlers.fixture.ts"])
      expect(verdictOf(destination)).toEqual({ ok: true });
  });

  it("sends an integration test beside a data/ or app/ file, or beside its program's entry", () => {
    expect(reasonOf("src/server/modules/notebook/domain/order.int.test.ts")).toBe(
      "Put a test that starts a program or opens a socket beside the data/ or app/ file it tests, or beside the program's entry at the top of its side, as <name>.int.test.ts (client-server layout)",
    );
    for (const destination of ["src/server/modules/notebook/data/order.int.test.ts", "src/server/app/order.int.test.ts", "src/server/notesd.int.test.ts"])
      expect(verdictOf(destination)).toEqual({ ok: true });
  });

  it("names no test/ folder in the advice for a full folder", () => {
    for (const folder of ["src", "src/client/modules/notes/domain", "src/shared", "src/server/lib"])
      expect(nodeClientServer.folderGuidance(folder)).not.toContain("test/");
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

  it("sends shared code to its side's lib/, or to the contract", () => {
    expect(nodeClientServer.sharedCode?.("src/server/modules/jobs/domain/total.ts")).toBe("src/server/lib/, or src/shared/ when both sides need it");
    expect(nodeClientServer.sharedCode?.("src/shared/job.ts")).toBe("src/shared/");
  });

  it("is the shape the config names, with probes the shape allows", () => {
    expect(shapeOf("node-client-server")).toBe(nodeClientServer);
    for (const probe of CLIENT_SERVER_PROBES) expect(verdictOf(probe.replaceAll("{name}", "probe")), probe).toEqual({ ok: true });
  });
});
