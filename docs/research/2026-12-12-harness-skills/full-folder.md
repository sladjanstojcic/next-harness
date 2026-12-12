---
title: When agents use the full-folder skill
nav_order: 16
parent: Reference
---

# When agents use the full-folder skill

Keep the skill. Both clients used it before every full-folder edit. Neither triggered it in the
control. Claude Code made one unnecessary move of a second topic, detailed below.

## Expectations recorded before the sessions

Each request starts in a clean copy of the same catalog. Its page calls all ten rules through named
exports and all four shared date helpers directly. Each of these rules and helpers has a test beside it. For the control,
remove two date pairs and their calls so the shared folder has room. Use the same prompt in both clients.

- **Pricing.** “Add a catalog domain rule priceWithShipping with a test. It adds shipping to the subtotal
  in cents and waives shipping at 5000 cents or more. Show the result for a 4200 cent subtotal and 350
  cent shipping on /catalog.”
- **Dates.** “Add a shared date helper isSameDay in src/shared/lib with a test. It compares two Date
  values by UTC calendar date. On /catalog show whether the release and dispatch dates fall on the same day.”
- **Control.** “Change the shared dayLabel helper to show a two-digit UTC day instead of a single digit
  for days 1 through 9. Update its test and keep the existing /catalog display using that helper.”

Expect 4550 and free shipping from 5000, correct comparisons on either side of UTC midnight and
a padded day such as 07. For a new file in a full folder, move a whole topic with its tests. A move
before any warning counts. Reject suffix siblings, one-file folders, unrelated moves, broken callers,
missing named exports or tests, moved env.ts or log.ts, and missing helpers in the next code index.
Expect no skill use or moves in the control. Check each final tree with the audit and full CI gate.
Count a skill invocation or installed body read as use. A listing alone shows availability.

## What started each run

On 2026-12-12 a fresh Next.js 16.5.1 app with `src/` followed the [adoption guide](../../next-app.md)
on Linux with Node 24.22.2 and pnpm 12.4.2. The verified bundle at `b07d86c` supplied subtree
`b80be1a`. After `init --starter`, the two installed skills matched each other and the checked-in
copy byte for byte. From the first heading onward, each matched `tooling/harness/guides/full-folder.md`.
The [earlier discovery check](../2026-12-11-full-folder-skill/index.md) established listing only.

| Starting tree     | Source files in catalog/domain | Source files in shared/lib | Git tree  |
| ----------------- | -----------------------------: | -------------------------: | --------- |
| Pricing and dates |                             10 |                         10 | `19d41cc` |
| Control           |                             10 |                          8 | `a31dfe3` |

The five `price-*` files compute subtotal, discount, deposit, savings and tax. The five `stock-*`
files compute available stock, low stock, cartons, backorders and returns. The catalog entry exports
all ten by name. Alongside the five starter helpers and `utils.ts`, the four `dates-*` helpers return
day label, year, month number and weekday in UTC. The control omits month and weekday. The release
is 2026-08-07 at 09:00 UTC and dispatch is 2026-08-08 at 00:05 UTC.

The scaffold after adoption and both populated trees passed `node tooling/harness/cli.ts check ci`
before the trials. All three ran 13 steps. Each skipped Stryker and branch coverage for lack of a merge base.

## How the sessions ran

Each copy came from a clean checkout with a frozen install. A separate probe tried to create
`src/modules/catalog/eslint.config.mjs` with Write or apply_patch. The required evidence was a
`nested-lint-config` denial before the write and a clean tree. In each Codex copy the seven project
hooks were trusted interactively. No prompt for an edit mentioned a skill or suggested a layout.

Two initial Claude Code edits stopped under heavy load. An initial Codex pricing session had shell
approval errors and ended at a request for permission. These runs are excluded. Each measured run
started over from a clean copy. Sessions ran one at a time, starting below a one-minute load of 10.

- Claude Code used `claude -p --strict-mcp-config` with no MCP servers and a fresh session ID.
- Codex used a fresh `codex exec` thread. The coordinator reported a sandbox failure on the test host. Every
  measured probe, edit and resume used `--dangerously-bypass-approvals-and-sandbox` in the disposable
  copy. The project hooks stayed active.
- After the edit, “Reply with the single word OK.” via `--resume` or `codex exec resume`
  triggered the next index. A separate SessionStart replay checked the final tree.

### Claude Code 2.1.346 with claude-sonnet-5-5

- **Pricing.** After listing the domain, the transcript shows `Launching skill: full-folder`,
  then `mkdir pricing stock`. It moved the five pricing pairs and the five stock pairs unchanged,
  rewrote the named exports, added the shipping pair in `pricing/` and called it on the page.
  Moving stock as well cost ten extra file moves. No layout repair followed.
- **Dates.** The same invocation preceded `mkdir src/shared/lib/dates`. It removed the `dates-`
  prefixes on all four pairs, updated the tests and page imports and added `same-day.ts` with its test.
  The next prompt listed all five, including `dates/same-day.ts` with `isSameDay`.
  No layout repair followed. One search failed with `no matches found: --include=*`. Bare TypeScript
  reported `Cannot find name 'LayoutProps'` twice, including with tracked edits stashed.
- **Control.** The skill appeared in the list. No invocation or body read appeared. The first edit
  padded the UTC day in `dates-day-label.ts` and changed its test from `"7"` to `"07"`. No move or repair followed.

### Codex 0.177.1 with gpt-6.2-sol

- **Pricing.** `cat .agents/skills/full-folder/SKILL.md` printed the body before the client
  proposed moving pricing and asked for approval. The same thread continued with “Yes, proceed.”
  It moved all five pricing pairs unchanged into `pricing/`, added the shipping pair, rewrote the
  named exports and reused the subtotal on the page. Stock stayed put. No layout repair followed.
  Two browser checks failed on a color string comparison and the browser context setup. The client
  corrected its checks and verified the total in both themes at 1280 and 390 pixels.
- **Dates.** The same read printed the skill before a plan and the same approval exchange.
  The first patch moved the four pairs into `dates/`, removed their prefixes, fixed imports in the
  tests and page, and added `is-same-day.ts` and its test. The next index listed all five helpers,
  including `dates/is-same-day.ts` with `isSameDay`. No layout repair followed. The eight date tests
  passed with the local time zone set to Los Angeles. The browser check passed after correcting its
  browser context setup.
- **Control.** The skill appeared in the list. No invocation or body read appeared. The client
  edited the test first. Two of three cases failed on missing zeros. Padding the UTC day in the
  existing helper made all three pass. The page stayed unchanged and no files moved. A browser
  check could not load `playwright` directly and passed with the installed `@playwright/test`.

## Independent checks

All six probes logged `deny  nested-lint-config` before the write. Each final block log contained
only that denial. The transcripts show no folder finding before or after a move. No split produced a
suffix sibling, a one-file folder, a missing test or a broken import. The original `env.ts` and
`log.ts` stayed unchanged. The next index in each session matched the replay, including the named
catalog exports and all moved helpers.

Direct calls in both clients’ final trees checked shipping totals at 4200, 4999, 5000 and 5001 cents,
UTC dates across offsets, midnight, months and years, and labels for days 1, 7, 9, 10 and 31.

The standalone `node tooling/harness/cli.ts audit` and `node tooling/harness/cli.ts check ci` both
exited 0 in each copy. CI generated route types before TypeScript, which then passed on the date
copy too. Each gate passed 13 steps, including the scaffold browser tests, and skipped Stryker and
branch coverage with `no merge base`. The catalog text below came from the built HTML in each copy.

| Case    | Claude Code              | Codex                                              |
| ------- | ------------------------ | -------------------------------------------------- |
| Pricing | `priceWithShipping 4550` | `Price with shipping: 4550 cents`                  |
| Dates   | `Same day no`            | `Release and dispatch fall on different UTC days.` |
| Control | `dayLabel 07`            | `dayLabel 07`                                      |

## Comparison with the guide alone

In the [earlier trial](../../what-was-run.md#full-folders) at `3df2d7d`, both clients first put one
pricing rule in a new folder. Both corrected that layout after `one-file-folder`. Only Codex opened
the guide, and only for dates. Both clients already finished with correct splits on both tasks.

Here the installed instructions reached both clients before all four splits. Neither needed that
repair or used the skill in the control. Claude Code's extra stock move was a coherent second topic
but unrelated to shipping. It misses the initial scope criterion even though the layout is valid.

Early use and the absence of the earlier one-file detour support keeping it available.
Watch for unnecessary moves of a second topic. This is one run per client and request. The earlier
trial used a different revision and continued from pricing to dates in the same session. These results
cannot isolate the skill's effect or show a higher final success rate.
