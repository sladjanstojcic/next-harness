import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import * as runner from "../gates/run-tool.ts";
import { makeRepo, type RepoFixture } from "../../testing/temp-repo.ts";
import { parseEvent } from "./event.ts";
import { handleEvent } from "./handle.ts";

afterEach(() => vi.restoreAllMocks());
function event(root: string, name: string, extra: Record<string, unknown> = {}) {
  const raw: unknown = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "fixtures", "claude", `${name}.json`), "utf8"));
  return parseEvent("claude", { ...z.record(z.string(), z.unknown()).parse(raw), cwd: root, ...extra }, root);
}

const source = (name: string): string => `export const ${name} = 1;\n`;
const parse = "src/shared/lib/dates/parse.ts";
const format = "src/shared/lib/dates/format.ts";

async function deleteThroughShell(repo: RepoFixture, commit: boolean): Promise<void> {
  const bash = event(repo.root, "pre-tool-bash", { tool_input: { command: `rm ${parse}` } });
  await handleEvent(bash, repo.root);
  repo.remove(parse);
  if (commit) repo.git("commit", "-qam", "Remove the parser");
  await handleEvent({ ...bash, event: "post-tool" }, repo.root);
}

describe("Stop judges a folder's membership against the turn's starting tree", () => {
  it("blocks the file left alone when the turn deleted its neighbour and committed the deletion before Stop", async () => {
    const repo = makeRepo({ [parse]: source("parse"), [format]: source("format") }, { agents: true });
    vi.spyOn(runner, "runTool").mockResolvedValue([]);
    await handleEvent(event(repo.root, "user-prompt-submit"), repo.root);
    await deleteThroughShell(repo, true);
    const outcome = await handleEvent(event(repo.root, "stop"), repo.root);
    expect(outcome.kind).toBe("block");
    expect(outcome.findings).toContainEqual(expect.objectContaining({ rule: "one-file-folder", file: format }));
  });

  it("blocks the file left alone when the turn deleted a neighbour that was untracked when the turn started", async () => {
    const repo = makeRepo({ [format]: source("format") }, { agents: true });
    repo.write(parse, source("parse"));
    vi.spyOn(runner, "runTool").mockResolvedValue([]);
    await handleEvent(event(repo.root, "user-prompt-submit"), repo.root);
    await deleteThroughShell(repo, false);
    const outcome = await handleEvent(event(repo.root, "stop"), repo.root);
    expect(outcome.kind).toBe("block");
    expect(outcome.findings).toContainEqual(expect.objectContaining({ rule: "one-file-folder", file: format }));
  });
});
