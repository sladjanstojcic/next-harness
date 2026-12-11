import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeRepo } from "../../testing/temp-repo.ts";
import { parseEvent } from "./event.ts";
import { checkGuards } from "./guards.ts";

const denialAt = (root: string, cwd: string, ...lines: string[]) =>
  checkGuards(
    parseEvent("claude", { session_id: "s", cwd, hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: lines.join("\n") } }, root),
    root,
  );
const guardOf = (root: string, ...lines: string[]): string | null => denialAt(root, root, ...lines)?.guard ?? null;
const UNKNOWN = "The harness cannot tell which folder this command is in after that `cd`; remove by absolute path.";
const removals: [string, (target: string) => string][] = [
  ["rm", (target) => `rm -rf ${target}`],
  ["find -delete", (target) => `find ${target} -delete`],
];

describe("removals in the temp folder", () => {
  const links: string[] = [];
  afterEach(() => {
    vi.unstubAllEnvs();
    for (const link of links.splice(0)) fs.rmSync(link, { recursive: true, force: true });
  });

  it.each(removals)("allows a target inside the temp folder: %s", (_, remove) => {
    const { root } = makeRepo();
    for (const target of ["/tmp/work/check.log", path.join(os.tmpdir(), "work", "check.log"), "/private/tmp/work/check.log"]) {
      expect(guardOf(root, remove(target))).toBeNull();
    }
  });

  it.each(removals)("denies the temp folder itself: %s", (_, remove) => {
    const { root } = makeRepo();
    expect(guardOf(root, remove("/tmp"))).toBe("rm-outside-repo");
    expect(guardOf(root, remove(os.tmpdir()))).toBe("rm-outside-repo");
  });

  it.each(removals)("denies a temp folder that sits inside another temp folder: %s", (_, remove) => {
    const { root } = makeRepo();
    vi.stubEnv("TMPDIR", "/tmp/notes-scratch");
    expect(guardOf(root, remove("/tmp/notes-scratch"))).toBe("rm-outside-repo");
    expect(guardOf(root, remove("/tmp/notes-scratch/check.log"))).toBeNull();
  });

  it.each(removals)("denies a link in the temp folder that points outside it: %s", (_, remove) => {
    const { root } = makeRepo();
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "notes-"));
    links.push(folder);
    fs.symlinkSync(os.homedir(), path.join(folder, "home"));
    expect(guardOf(root, remove(path.join(folder, "home", "x")))).toBe("rm-outside-repo");
  });

  it.each(removals)("allows a sibling of a checkout that sits in the temp folder: %s", (_, remove) => {
    const { root } = makeRepo();
    expect(guardOf(root, remove("../notes"))).toBeNull();
    expect(guardOf(root, `cd .. && ${remove("notes")}`)).toBeNull();
  });

  it.each(removals)("denies the checkout and every folder that holds it: %s", (_, remove) => {
    const { root } = makeRepo();
    expect(guardOf(root, remove(".."))).toBe("rm-outside-repo");
    expect(guardOf(root, remove(`"${path.dirname(root)}"`))).toBe("rm-outside-repo");
    expect(guardOf(root, `cd .. && ${remove("repo")}`)).toBe("rm-outside-repo");
  });
});

describe("removals after cd", () => {
  it.each(removals)("follows cd into the repository: %s", (_, remove) => {
    const { root } = makeRepo();
    expect(denialAt(root, os.homedir(), remove(".playwright-mcp"))?.guard).toBe("rm-outside-repo");
    expect(denialAt(root, os.homedir(), `cd "${root}" && ${remove(".playwright-mcp")}`)).toBeNull();
    expect(denialAt(root, os.homedir(), `cd "${root}"; ${remove(".playwright-mcp")}`)).toBeNull();
    expect(denialAt(root, os.homedir(), `cd "${root}"`, "git rm -q test/a.test.ts")).toBeNull();
  });

  it.each(removals)("follows cd out of the repository: %s", (_, remove) => {
    const { root } = makeRepo();
    expect(guardOf(root, `cd /tmp/work && cd ../.. && ${remove("other")}`)).toBe("rm-outside-repo");
  });

  it.each(removals)("follows cd into the temp folder: %s", (_, remove) => {
    const { root } = makeRepo();
    expect(guardOf(root, `cd /tmp/work && ${remove("out")}`)).toBeNull();
  });

  it.each(removals)("follows cd to the home folder: %s", (_, remove) => {
    const { root } = makeRepo();
    expect(guardOf(root, `cd "$HOME" && ${remove("Documents")}`)).toBe("rm-outside-repo");
    expect(guardOf(root, `cd ~ && ${remove("x")}`)).toBe("rm-outside-repo");
    expect(guardOf(root, `cd && ${remove("x")}`)).toBe("rm-outside-repo");
  });

  it.each(removals)("denies a relative target after a cd it cannot read: %s", (_, remove) => {
    const { root } = makeRepo();
    for (const unread of ['cd "$DIR"', "cd -", "cd $(pwd)", `pushd "${root}"`, "popd", "cd '$HOME'", 'cd "notes;dir"', "cd notes\\ dir", "cd notes*"]) {
      const denial = denialAt(root, root, `${unread} && ${remove("x")}`);
      expect(denial?.guard).toBe("rm-outside-repo");
      expect(denial?.reason).toBe(UNKNOWN);
      expect(guardOf(root, `${unread} && ${remove(`"${root}/x"`)}`)).toBeNull();
      expect(guardOf(root, unread, `cd "${root}"`, remove("x"))).toBeNull();
    }
  });

  it.each(removals)("reads a cd argument in plain double quotes as that folder: %s", (_, remove) => {
    const { root } = makeRepo();
    expect(guardOf(root, `cd "notes dir" && ${remove("x")}`)).toBeNull();
  });

  it.each(removals)("does not know the folder after a cd followed by ||, a pipe or &: %s", (_, remove) => {
    const { root } = makeRepo();
    for (const operator of ["||", "|", "&"]) {
      expect(denialAt(root, os.homedir(), `cd "${root}" ${operator} ${remove("x")}`)?.reason).toBe(UNKNOWN);
      expect(denialAt(root, os.homedir(), `cd "${root}" && git status ${operator} ${remove("x")}`)?.reason).toBe(UNKNOWN);
      expect(guardOf(root, `git status ${operator} ${remove("x")}`)).toBeNull();
    }
  });

  it.each(removals)("judges a removal inside the argument of a cd: %s", (_, remove) => {
    const { root } = makeRepo();
    expect(guardOf(root, `cd $( ${remove("~/x")} )`)).toBe("rm-outside-repo");
  });
});
