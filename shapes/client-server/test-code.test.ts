import { describe, expect, it } from "vitest";
import { listFiles } from "../../core/audit/list-files.ts";
import { auditPaths } from "../../core/audit/path-rules.ts";
import { checkPath, resolveHarness } from "../../core/path-check.ts";
import { makeRepo } from "../../testing/temp-repo.ts";

const CONFIG = `export default { workspaces: [{ path: ".", shape: "node-client-server" }] };\n`;
const harness = () => resolveHarness(makeRepo({ "harness.config.ts": CONFIG }).root);
const reasonOf = (file: string): string => {
  const verdict = checkPath(file, harness());
  return verdict.ok ? "" : `${verdict.rule}: ${verdict.reason}`;
};

const TEST_GONE =
  "test-place: Put the test beside its source as <name>.test.ts, and a stand-in tests share beside the code it stands in for as <name>.fixture.ts (client-server layout)";
const INTEGRATION_PLACE =
  "test-place: Put a test that starts a program or opens a socket beside the data/ or app/ file it tests, or beside the program's entry at the top of its side, as <name>.int.test.ts (client-server layout)";

describe("a file in test/, which is gone", () => {
  it.each([
    ["test/send.int.test.ts", INTEGRATION_PLACE, "src/client/send.int.test.ts"],
    ["test/note.test-d.ts", "test-place: Put the type test beside its source as <name>.test-d.ts (client-server layout)", "src/shared/note.test-d.ts"],
    ["test/old.js", TEST_GONE, "src/server/lib/old.test.ts"],
    ["test/notebook.test.ts", TEST_GONE, "src/server/modules/notebook/handlers.test.ts"],
    ["test/support/ids.ts", TEST_GONE, "src/server/lib/ids.fixture.ts"],
  ])("sends %s to a place that keeps its kind", (file, reason, destination) => {
    expect(reasonOf(file)).toBe(reason);
    expect(checkPath(destination, harness())).toEqual({ ok: true });
  });

  it("gives a full test/support/ only the move, without the advice for a full folder", () => {
    const files = Object.fromEntries(Array.from({ length: 11 }, (_, index) => [`test/support/stand-in-${String(index)}.ts`, "export {};\n"]));
    const repo = makeRepo({ "harness.config.ts": CONFIG, ...files });
    const findings = auditPaths(
      repo.root,
      listFiles(repo.root).filter((file) => file.startsWith("test/")),
    );
    expect(findings).toHaveLength(11);
    expect(new Set(findings.map(({ rule, message }) => `${rule}: ${message}`))).toEqual(new Set([TEST_GONE]));
  });
});

describe("test code on the wrong side", () => {
  it.each([
    ["src/client/modules/mail/handlers.fixture.ts", "src/server/modules/mail/handlers.fixture.ts"],
    ["src/client/modules/mail/handlers.test.ts", "src/server/modules/mail/handlers.test.ts"],
    ["src/client/modules/mail/handlers.test-d.ts", "src/server/modules/mail/handlers.test-d.ts"],
    ["src/server/modules/mail/commands.fixture.ts", "src/client/modules/mail/commands.fixture.ts"],
  ])("keeps the kind of %s in the advice", (file, destination) => {
    const name = file.split("/").at(-1) ?? "";
    expect(reasonOf(file)).toContain(destination.replace("/mail/", "/<module>/"));
    expect(reasonOf(file)).toContain(`module has no ${name}:`);
    expect(checkPath(destination, harness())).toEqual({ ok: true });
  });

  it("sends a misplaced fixture beside its source for tests alone, and production code through index.ts", () => {
    const fixture = reasonOf("src/client/modules/mail/old/index.fixture.ts");
    expect(fixture).toContain("in the module's domain/ or data/, as <name>.fixture.ts; tests import it directly and index.ts never exports it");
    expect(fixture).not.toContain("expose it through");
    expect(reasonOf("src/client/modules/mail/old/index.ts")).toContain("expose it through index.ts,");
    expect(checkPath("src/client/modules/mail/data/index.fixture.ts", harness())).toEqual({ ok: true });
  });
});
