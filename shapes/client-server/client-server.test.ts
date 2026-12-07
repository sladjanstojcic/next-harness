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
  "bin/tool.ts",
  "bin/tool-server.ts",
  "src/client/cli.ts",
  "src/client/setup/keys.ts",
  "src/server/service.ts",
  "src/server/listeners/socket.ts",
  "src/shared/names.ts",
  "test/names.test.ts",
  "test/socket.int.test.ts",
  "test/support/fake-program.ts",
  "tsconfig.json",
  "package.json",
  "pnpm-lock.yaml",
  ".gitattributes",
  "README.md",
];

const denied: [string, PathRule][] = [
  ["src/index.ts", "src-shape"],
  ["src/lib/a.ts", "src-shape"],
  ["src/client/a/b/c.ts", "nesting"],
  ["src/server/utils/x.ts", "generic-folder"],
  ["src/shared/a/b.ts", "nesting"],
  ["src/client/a.tsx", "file-name"],
  ["src/client/a.test.ts", "test-place"],
  ["bin/a.test.ts", "test-place"],
  ["bin/sub/a.ts", "nesting"],
  ["bin/a.mjs", "js-file"],
  ["test/a.ts", "test-place"],
  ["test/support/x/y.ts", "nesting"],
  ["test/support/a.test.ts", "test-place"],
  ["test/unit/a.test.ts", "nesting"],
  ["public/x.svg", "unknown-root"],
];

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
    expect(verdictOf("bin/a.mjs")).toEqual({ ok: false, rule: "js-file", reason: nodeClientServer.jsAdvice });
  });

  it("sends a file at the top of test/ that is not a test to test/support/", () => {
    const verdict = verdictOf("test/a.ts");
    expect(verdict.ok ? "" : verdict.reason).toMatch(/only <name>\.test\.ts files at the top of test\/.*test\/support\//);
  });

  it("sends a test in test/support/ to the top of test/", () => {
    const verdict = verdictOf("test/support/a.test.ts");
    expect(verdict.ok ? "" : verdict.reason).toMatch(/^Put the test at the top of test\/ as <name>\.test\.ts/);
  });

  it("is the shape the config names, with probes the shape allows", () => {
    expect(shapeOf("node-client-server")).toBe(nodeClientServer);
    for (const probe of CLIENT_SERVER_PROBES) expect(verdictOf(probe.replaceAll("{name}", "probe")), probe).toEqual({ ok: true });
  });
});
