---
title: Which skills does the harness need?
nav_order: 19
parent: Reference
---

# Which skills does the harness need?

The harness ships `full-folder`. Both clients used it before splitting a folder. With the existing
rules, both also split the pricing code correctly and wrote tests that caught both defects.
The trials therefore stopped without testing either proposed skill, `split-file` or `test-behavior`.

## What the clients did

[Splitting a full folder](full-folder.md). Claude Code and Codex each used the installed skill
before moving the pricing rules and the date helpers. Neither used it in the control, a small
edit to a date helper in a folder with room.
Both avoided the earlier repair for a folder with a single file. Claude Code also moved the stock
rules and their tests during the pricing task, which cost ten unnecessary file moves.

[Splitting a file or a function](split-file.md). Both clients moved the rate table into a new file
when the file was full. When only the function was too long, both kept the table in the same file.
They preserved the contract comments, named exports and callers. The existing checks caught a
missing test for each new file.

[Testing the result](test-behavior.md). Both clients wrote tests that failed when the discount
excluded orders exactly at the threshold and when a failed read returned an empty list. Each test
passed on the original code before and after the check on a deliberately broken copy.

## What the trials did not establish

Each client ran each request once on harness `b07d86c` in a disposable Next.js app. The earlier
guide-only trial already ended with correct splits and used a different revision. These runs
cannot tell us whether the skill caused the change in the first attempts.

- **Models.** Claude Code 2.1.346 used `claude-sonnet-5-5` with `--strict-mcp-config`.
  Codex 0.177.1 used `gpt-6.2-sol`. The trials did not compare other models.
- **Load.** After early runs stopped under load, the driver ran sessions one at a time on the shared
  host. It waited for the one-minute load average to fall below 10 before starting sessions and
  independent CI checks. The clients could start their own checks at any load.
- **Sandbox.** The host could not start the Codex sandbox. The measured Codex sessions used
  `--dangerously-bypass-approvals-and-sandbox` in disposable copies. The project hooks stayed
  active. The trials did not cover normal sandbox restrictions.
