---
title: A folder of repositories
nav_order: 9
parent: Adopt it
---

# A folder of repositories

Claude Code and Codex read their hook settings from the folder a session starts in. A session started
in a repository reads that repository's settings, and the harness judges it. A session started one
folder up, in a folder that holds several repositories and is no repository itself, reads none: no
write, no shell command and no end of a turn is checked.

`init --parent-folder`, run in one repository of the folder, writes the hooks into the folder above it:

```sh
node tooling/harness/cli.ts init --parent-folder
```

After its usual report, init prints where it wrote them:

```text
Parent folder hooks: written in /home/dev/t/.claude/settings.json and /home/dev/t/.codex/hooks.json. A session started in /home/dev/t is judged in each repository there that holds the harness.
```

Without this flag or `--codex-user`, init writes nothing outside the repository.

## What it writes

- `.claude/settings.json` and `.codex/hooks.json` in the folder above get the same hook entries a
  repository gets. Other hooks and other keys in those files stay.
- A hook of your own there stays too, and init's line then ends with their count:
  `5 other hook entries stay there: remove one that calls a harness, or every check runs twice.`
- One that passes the same events to the harness, such as a script written before this flag existed,
  makes each event judged twice: in the run, one denied write was logged twice in the block log and the
  end of a turn took 55 s, against 28 s with the harness's entries alone, with the same verdicts. Remove
  that script's entries from both files.
- `.codex/config.toml` there gets `hooks = true` in its `[features]` table; its other settings stay.
- Each entry calls the harness of the repository init ran in, with `--parent-folder` as its last word:
  `node "$CLAUDE_PROJECT_DIR/mono/tooling/harness/cli.ts" hook claude --parent-folder`. Codex gives a
  hook no variable for the folder the session started in, so its entry holds the full path.
- One repository of the folder is enough. Running it in a second one points the entries at that one.
  When the repository they point at is moved or removed, run it again in another.

Claude Code asks to trust the folder before it runs its hooks, and Codex asks to trust the folder's
`.codex/` configuration, as for a repository: see [Hooks in Claude Code and Codex](gates.md#hooks-in-claude-code-and-codex).

## Which repository judges an event

A checkout is a repository directly in the folder that holds `tooling/harness/cli.ts` and
`harness.config.ts`, or one of its git worktrees, wherever that worktree is. Each checkout is judged by
its own harness, at the version it holds, so only the repository the entries point at needs this
version.

- **A write** (Edit, Write, NotebookEdit, a Codex patch) goes to the checkout that holds the file. A
  file in no checkout is not judged.
- **A prompt and the end of a turn** go to every checkout: the turn may write to any of them, and each
  one judges the files the turn changed in it.
- **The session start** gets the code index of each repository, from its first working copy; with more
  than one repository, each index sits under its folder's name.
- **A shell command** is read by the checkout it runs in and by each one whose folder it names
  (`cd mono && ...`, `rm -rf mono/src`), with the same guards as in a session started there. A command
  whose text hides where it goes, with a variable, a pattern or a substitution (`$`, `*`, `?`, `[` or a
  backtick), is read by every checkout. Every checkout also records its files before each command and
  judges what changed in them after it, so a command is judged by what it wrote wherever it went.

When more than one checkout objects to an event, the session gets the first one's answer, and the next
shows once that is fixed. A session started inside a repository keeps using that repository's own settings.

## Limits

- A command that hides its folder is read by every checkout, so a guard also denies it when it was
  meant for a neighbour without the harness: a force push after `cd "$DIR"` is denied wherever `$DIR`
  points. A plain force push after `cd plain`, a neighbour that never adopted the harness, passes.
- A script the command starts (`bash release.sh`) reaches a repository without any guard reading what
  it runs; what it changed is judged after it. Inside a repository the guards match the command's text
  as well: see [Limitations](limitations.md).
- Every shell command starts the harness of every checkout before and after it, all at the same time.
  A folder of many repositories, each with many worktrees, pays that on every command.
- The two settings files sit outside every repository, so the lock does not cover them: a write to
  them is a write to a file in no checkout.
- A repository added to the folder later is found by itself. A repository nested deeper than one folder
  is not: only the folder's direct children are read.
