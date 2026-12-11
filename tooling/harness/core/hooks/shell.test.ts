import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadConfig } from "../../config.ts";
import { makeRepo } from "../../testing/temp-repo.ts";
import { parseEvent } from "./event.ts";
import { checkGuards } from "./guards.ts";
import { shellLines } from "./shell.ts";

const guardOf = (root: string, ...lines: string[]): string | null => {
  const command = lines.join("\n");
  const event = parseEvent("claude", { session_id: "s", cwd: root, hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command } }, root);
  return checkGuards(event, root)?.guard ?? null;
};
const denialAt = (root: string, cwd: string, ...lines: string[]) =>
  checkGuards(
    parseEvent("claude", { session_id: "s", cwd, hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: lines.join("\n") } }, root),
    root,
  );

describe("commands of several lines", () => {
  it("allows a removal inside the checkout followed by another command on the next line", () => {
    const { root } = makeRepo({ "notes.txt": "" });
    expect(guardOf(root, "git rm notes.txt", `git -C ${root} status`)).toBeNull();
  });

  it("denies a removal outside the checkout on the second line of a command", () => {
    const { root } = makeRepo();
    expect(guardOf(root, "git status", "rm -rf ../x")).toBe("rm-outside-repo");
  });

  it("reads an escaped backslash at the end of a line as a character, not as a continuation", () => {
    const { root } = makeRepo();
    expect(guardOf(root, "echo a\\\\", "rm -rf ../x")).toBe("rm-outside-repo");
  });

  it("denies a force push whose flag ends the first line", () => {
    const { root } = makeRepo();
    expect(guardOf(root, "git push -f", "echo done")).toBe("git-force-push");
  });

  it("starts a new segment on the line after a heredoc's closing word", () => {
    const { root } = makeRepo({ "notes.txt": "" });
    expect(guardOf(root, "cat <<EOF > draft.txt", "hello", "EOF", "git rm notes.txt", `git -C ${root} status`)).toBeNull();
  });

  it.each([
    [['rm -f "', '" ../x'], "rm-outside-repo"],
    [["xargs rm -rf <<'EOF'", "../x", "EOF"], "rm-outside-repo"],
    [["xargs git push <<EOF", "--force", "origin main", "EOF"], "git-force-push"],
    [["xargs rm -rf <<\\EOF", "../x", "EOF"], "rm-outside-repo"],
    [["xargs git push <<\\EOF", "--force", "origin main", "EOF"], "git-force-push"],
  ])("keeps a quoted newline or a heredoc body with the command it belongs to: %j", (lines, guard) => {
    const { root } = makeRepo();
    expect(guardOf(root, ...lines)).toBe(guard);
  });

  it.each([
    ["git push origin main", "rm -f notes.txt"],
    ["pnpm prisma db push", "echo --accept-data-loss"],
    ["pnpm test", "cat supabase:deploy.md"],
  ])("allows %s followed by %s on the next line", (first, second) => {
    const { root } = makeRepo();
    expect(guardOf(root, first, second)).toBeNull();
  });

  it.each([
    [["rm -rf \\", "../x"], "rm-outside-repo"],
    [["git push \\", "  --force"], "git-force-push"],
    [["pnpm prisma db push \\", "  --accept-data-loss"], "destructive-prisma"],
  ])("reads a line ending in a backslash as one line with the next: %j", (lines, guard) => {
    const { root } = makeRepo();
    expect(guardOf(root, ...lines)).toBe(guard);
  });

  it("denies a removal outside the checkout after a newline inside ANSI-C quoting", () => {
    const { root } = makeRepo();
    expect(guardOf(root, "echo $'it\\'s", "'", "rm -rf ../x", "echo 'ok'")).toBe("rm-outside-repo");
  });

  it("keeps an escaped quote inside ANSI-C quoting in one word", () => {
    expect(shellLines("echo $'it\\'s\ndone'\nls")).toBe("echo $'it\\'s done' ;ls");
  });
});

describe("commands that run on another machine", () => {
  const configured = (remoteCommands?: string[]) =>
    makeRepo({ "harness.config.ts": `export default ${JSON.stringify({ workspaces: [{ path: ".", shape: "next-modules" }], remoteCommands })};\n` }).root;
  const remoteHeredoc = ["mm exec vm -- bash -l <<'EOF'", "cd ~/scratch && rm -rf repo", "rm -rf ~/scratch/logs", "EOF"];

  it("allows a removal through a remote command", () => {
    expect(guardOf(configured(["mm exec"]), "mm exec vm -- rm -rf ~/scratch")).toBeNull();
  });

  it("allows a remote heredoc body with several commands", () => {
    expect(guardOf(configured(["mm exec"]), ...remoteHeredoc)).toBeNull();
  });

  it("allows a quoted remote script with several commands", () => {
    expect(guardOf(configured(["mm exec"]), "mm exec vm -- bash -lc 'cd ~/scratch && rm -rf ~/scratch/logs; ls | wc -l'")).toBeNull();
  });

  it("allows a remote heredoc whose line ends in a redirection", () => {
    expect(guardOf(configured(["mm exec"]), "mm exec vm -- bash -l <<'EOF' 2>&1", "rm -rf ~/scratch/logs", "EOF")).toBeNull();
    expect(guardOf(configured(["mm exec"]), "mm exec vm -- bash -l <<'EOF' &> log.txt", "rm -rf ~/scratch/logs", "EOF")).toBeNull();
  });

  it.each([[["bash -lc 'cd /tmp; mm exec vm -- ls; rm -rf ~/x'"]], [['bash -c "true; mm exec vm -- true; rm -rf ~/x"']]])(
    "judges a local quoted script that holds a remote command: %j",
    (lines) => {
      expect(guardOf(configured(["mm exec"]), ...lines)).toBe("rm-outside-repo");
    },
  );

  it.each([[["mm exec vm -- ls ~/scratch; rm -rf ~/scratch"]], [[...remoteHeredoc, "rm -rf ~/scratch"]]])(
    "denies a local removal after a remote command: %j",
    (lines) => {
      expect(guardOf(configured(["mm exec"]), ...lines)).toBe("rm-outside-repo");
    },
  );

  it("denies a removal through a command that is not listed", () => {
    expect(guardOf(configured(["mm exec"]), "ssh box rm -rf /srv/app")).toBe("rm-outside-repo");
    expect(guardOf(configured(), "mm exec vm -- rm -rf ~/x")).toBe("rm-outside-repo");
  });

  it("does not take a longer word for a listed command", () => {
    expect(guardOf(configured(["mm exec"]), "mm execute vm -- rm -rf ~/x")).toBe("rm-outside-repo");
  });

  it("still judges a local heredoc body", () => {
    expect(guardOf(configured(["mm exec"]), "bash <<'EOF'", "cd ~/scratch && rm -rf ~/scratch/logs", "EOF")).toBe("rm-outside-repo");
  });

  it.each([[["bash <<'EOF'; mm exec vm -- true", "rm -rf ~/x", "EOF"]], [["bash <<'EOF' | mm exec vm -- cat", "rm -rf ~/x", "EOF"]]])(
    "judges a local heredoc body on a line that ends with a remote command: %j",
    (lines) => {
      expect(guardOf(configured(["mm exec"]), ...lines)).toBe("rm-outside-repo");
    },
  );

  it.each([
    [["mm exec vm -- ls # <<EOF", "rm -rf ~/x"]],
    [["mm exec vm -- echo $((1<<2))", "rm -rf ~/x"]],
    [['mm exec vm -- bash <<E"OF"', "ls", "EOF", "rm -rf ~/x"]],
    [["mm exec vm -- bash <<E\\OF", "ls", "EOF", "rm -rf ~/x"]],
  ])("judges the lines after a remote command when no heredoc body closes there: %j", (lines) => {
    expect(guardOf(configured(["mm exec"]), ...lines)).toBe("rm-outside-repo");
  });

  it.each([
    [["mm exec vm -- echo $( rm -rf ~/x )"]],
    [["mm exec vm -- echo ` rm -rf ~/x `"]],
    [["mm exec vm -- diff <( rm -rf ~/x ) b"]],
    [["mm exec vm -- tee >( rm -rf ~/x )"]],
    [["mm exec vm -- bash <<EOF", "$( rm -rf ~/x )", "EOF"]],
  ])("judges a remote command that holds a local expansion: %j", (lines) => {
    expect(guardOf(configured(["mm exec"]), ...lines)).toBe("rm-outside-repo");
  });

  it("still applies the other shell guards to a remote command", () => {
    expect(guardOf(configured(["mm exec"]), "mm exec vm -- git push --force origin main")).toBe("git-force-push");
  });

  it("refuses a blank remote command", () => {
    expect(() => loadConfig(configured([" "]))).toThrow(/^harness\.config\.ts: remoteCommands\.0 /);
  });
});

describe("removals in the temp folder and after cd", () => {
  const removals: [string, (target: string) => string][] = [
    ["rm", (target) => `rm -rf ${target}`],
    ["find -delete", (target) => `find ${target} -delete`],
  ];
  const links: string[] = [];
  afterEach(() => {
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

  it.each(removals)("denies a link in the temp folder that points outside it: %s", (_, remove) => {
    const { root } = makeRepo();
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "notes-"));
    links.push(folder);
    fs.symlinkSync(os.homedir(), path.join(folder, "home"));
    expect(guardOf(root, remove(path.join(folder, "home", "x")))).toBe("rm-outside-repo");
  });

  it.each(removals)("follows cd into the repository: %s", (_, remove) => {
    const { root } = makeRepo();
    const sibling = path.join(path.dirname(root), "no-hooks");
    expect(denialAt(root, sibling, remove(".playwright-mcp"))?.guard).toBe("rm-outside-repo");
    expect(denialAt(root, sibling, `cd "${root}" && ${remove(".playwright-mcp")}`)).toBeNull();
    expect(denialAt(root, sibling, `cd "${root}"`, "git rm -q test/a.test.ts")).toBeNull();
  });

  it.each(removals)("follows cd out of the repository: %s", (_, remove) => {
    const { root } = makeRepo();
    expect(guardOf(root, `cd .. && ${remove("other")}`)).toBe("rm-outside-repo");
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
    for (const unread of ['cd "$DIR"', "cd -", "cd $(pwd)", `pushd "${root}"`, "popd"]) {
      const denial = denialAt(root, root, `${unread} && ${remove("x")}`);
      expect(denial?.guard).toBe("rm-outside-repo");
      expect(denial?.reason).toBe("The harness cannot tell which folder this command is in after that `cd`; remove by absolute path.");
      expect(guardOf(root, `${unread} && ${remove(`"${root}/x"`)}`)).toBeNull();
      expect(guardOf(root, unread, `cd "${root}"`, remove("x"))).toBeNull();
    }
  });
});
