---
title: Where the two clients find the full-folder skill
nav_order: 15
parent: Reference
---

# Where the two clients find the full-folder skill

Both clients read a Markdown file with a YAML header. [Init](../../init.md) gives each client the
same name, description and instructions. The description names the file limit and all three
findings so the agent can select the skill before reading its instructions.

## Project paths checked on 2026-12-11

The versions below came from the installed commands on both machines. The vendor guides are
rolling references. These excerpts record the relevant parts.

- [Claude Code skills](https://code.claude.com/docs/en/skills#choose-where-skills-load), version
  2.1.346. The project entry is `.claude/skills/<skill-name>/SKILL.md`. The guide describes
  “YAML frontmatter between `---` markers” and explains how the description affects automatic selection.
- [Codex skills](https://learn.chatgpt.com/docs/build-skills#where-codex-loads-local-skills), CLI
  version 0.177.1. The repository entry is `$REPO_ROOT/.agents/skills`. The guide says
  “The `SKILL.md` file must include `name` and `description`.” Codex also searches directories
  between the working directory and the repository root.

A skill in each client's list proves discovery. The client still decides when to open it.
