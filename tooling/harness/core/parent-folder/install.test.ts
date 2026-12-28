import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeRepo } from "../../testing/temp-repo.ts";
import { installParentHooks } from "./install.ts";

describe("parent folder hooks", () => {
  it("writes both clients' hooks into the folder above, keeps what is there, and is idempotent", () => {
    const repo = makeRepo();
    const parent = path.dirname(repo.root);
    const own = { matcher: "Bash", hooks: [{ type: "command", command: "echo mine" }] };
    fs.mkdirSync(path.join(parent, ".claude"));
    fs.writeFileSync(path.join(parent, ".claude/settings.json"), JSON.stringify({ model: "kept", hooks: { PreToolUse: [own] } }));
    const read = (file: string): unknown => JSON.parse(fs.readFileSync(path.join(parent, file), "utf8"));
    const relay = { hooks: [{ command: 'node "$CLAUDE_PROJECT_DIR/repo/tooling/harness/cli.ts" hook claude --parent-folder' }] };
    expect(installParentHooks(repo.root)).toEqual({ written: [path.join(parent, ".claude/settings.json"), path.join(parent, ".codex/hooks.json")], kept: 1 });
    const claude = read(".claude/settings.json");
    expect(claude).toMatchObject({ model: "kept", hooks: { PreToolUse: [relay, relay, own] } });
    const codex = `node "${repo.root}/tooling/harness/cli.ts" hook codex --parent-folder`;
    expect(read(".codex/hooks.json")).toMatchObject({ hooks: { Stop: [{ hooks: [{ command: codex }] }] } });
    expect(fs.readFileSync(path.join(parent, ".codex/config.toml"), "utf8")).toContain("hooks = true");
    expect(installParentHooks(repo.root).kept).toBe(1);
    expect(read(".claude/settings.json")).toEqual(claude);
  });
});
