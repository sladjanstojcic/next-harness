import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeRepo, type RepoFixture } from "../../testing/temp-repo.ts";
import { realPath } from "../hooks/shell.ts";
import { relayEvent, repositories, targets } from "./relay.ts";

/** A stand-in for a checkout's harness: it prints `said` and ends with `code`. */
const stub = (said: string, code = 0): Record<string, string> => ({
  "harness.config.ts": "export default {};\n",
  "tooling/harness/cli.ts": `process.stdout.write(${JSON.stringify(said)});\nprocess.stderr.write(process.cwd());\nprocess.exitCode = ${String(code)};\n`,
});

function folderWith(said = "", code = 0): { repo: RepoFixture; parent: string; root: string } {
  const repo = makeRepo(stub(said, code));
  return { repo, parent: realPath(path.dirname(repo.root)), root: realPath(repo.root) };
}

/** A second repository with the harness beside the first. */
function sibling(parent: string, name: string, said: string): string {
  const root = path.join(parent, name);
  for (const [file, text] of Object.entries(stub(said))) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  execFileSync("git", ["init", "-q"], { cwd: root });
  return root;
}

const tool = (cwd: string, name: string, input: Record<string, string>): unknown => ({
  hook_event_name: "PreToolUse",
  cwd,
  tool_name: name,
  tool_input: input,
});
const context = (text: string): string => JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: text } });

describe("parent folder relay", () => {
  it("sends a write to the checkout that holds the file, and one outside every checkout nowhere", () => {
    const { parent, root } = folderWith();
    expect(targets(tool(parent, "Write", { file_path: "repo/src/a.ts" }), parent)).toEqual([root]);
    expect(targets(tool(parent, "Write", { file_path: path.join(parent, "no-hooks/a.ts") }), parent)).toEqual([]);
    expect(targets(tool(parent, "apply_patch", { command: "*** Begin Patch\n*** Add File: repo/a.ts\n+a\n*** End Patch" }), parent)).toEqual([root]);
  });

  it("sends a shell command to the checkout it runs in or names, and no other", () => {
    const { parent, root } = folderWith();
    expect(targets(tool(parent, "Bash", { command: "cd repo && git status" }), parent)).toEqual([root]);
    expect(targets(tool(parent, "Bash", { command: `rm -rf ${root}/src` }), parent)).toEqual([root]);
    expect(targets(tool(path.join(root, "src"), "Bash", { command: "ls" }), parent)).toEqual([root]);
    expect(targets(tool(parent, "Bash", { command: "ls repository no-hooks" }), parent)).toEqual([]);
    // A variable hides the folder, so the command is about no checkout by its text; every checkout reads it all the same.
    expect(targets(tool(parent, "Bash", { command: 'cd "$DIR" && git status' }), parent)).toEqual([]);
  });

  it("sends a prompt and the end of a turn to every working copy, and the session start to each repository once", () => {
    const { repo, parent, root } = folderWith();
    repo.git("worktree", "add", "-q", "../copy");
    const other = sibling(parent, "other", "");
    expect(repositories(parent)).toEqual([[root, path.join(parent, "copy")], [other]]);
    expect(targets({ hook_event_name: "Stop", cwd: parent }, parent).sort()).toEqual([path.join(parent, "copy"), other, root].sort());
    expect(targets({ hook_event_name: "SessionStart", cwd: parent }, parent).sort()).toEqual([other, root].sort());
  });

  it("answers as the checkout that objects, from that checkout's folder", async () => {
    const { parent, root } = folderWith("", 2);
    expect(await relayEvent("claude", tool(parent, "Write", { file_path: "repo/.env" }), parent)).toEqual({ code: 2, stdout: "", stderr: root });
    expect(await relayEvent("claude", tool(parent, "Write", { file_path: "no-hooks/.env" }), parent)).toEqual({ code: 0, stdout: "", stderr: "" });
  });

  it("lets every other checkout hear a shell command: as it is when its text hides the folder, else as one that does nothing", async () => {
    const echo = 'process.stdin.on("data", (chunk) => process.stderr.write((JSON.parse(String(chunk)).tool_input.command ?? "a write") + "|"));\n';
    const { repo, parent } = folderWith();
    repo.write("tooling/harness/cli.ts", echo);
    fs.writeFileSync(path.join(sibling(parent, "other", ""), "tooling/harness/cli.ts"), echo);
    const heard = async (command: string): Promise<string> => (await relayEvent("claude", tool(parent, "Bash", { command }), parent)).stderr;
    expect(await heard("cd repo && git status")).toBe("cd repo && git status|true|");
    expect(await heard("cd no-hooks && git status")).toBe("true|true|");
    expect(await heard('cd "$DIR" && git status')).toBe('cd "$DIR" && git status|cd "$DIR" && git status|');
    expect(await heard("cd rep? && git status")).toBe("cd rep? && git status|cd rep? && git status|");
    expect((await relayEvent("claude", tool(parent, "Write", { file_path: "repo/a.ts" }), parent)).stderr).toBe("a write|");
  });

  it("joins the maps of several repositories at the session start, and passes one repository's on as it is", async () => {
    const { parent } = folderWith(context("map of repo"));
    const start = { hook_event_name: "SessionStart", cwd: parent };
    expect((await relayEvent("claude", start, parent)).stdout).toBe(context("map of repo"));
    sibling(parent, "other", context("map of other"));
    expect((await relayEvent("claude", start, parent)).stdout).toBe(context("# other\n\nmap of other\n\n# repo\n\nmap of repo"));
  });
});
