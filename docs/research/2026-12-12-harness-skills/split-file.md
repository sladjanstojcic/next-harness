---
title: Splitting a pricing file and a long function
nav_order: 17
parent: Reference
---

# Splitting a pricing file and a long function

Skip `split-file`. Both clients moved the rates into a separate file when the file was
full and kept them local when only the function was long. The existing checks caught
the missing tests in the two file moves.

## Expectations recorded before the sessions

The [earlier review](../2026-12-07-kvalitet-koda/index.md) found lost contract comments after
size warnings. The current harness excludes comments and tells agents to split by responsibility.
Would a project skill add anything to that advice?

Both clients receive the same request in each case.

> Offer Saturday delivery in parcel quotes. Add 450 cents for the first parcel and 125 cents for
> each additional parcel, capped at 950 cents per shipment. For pickup, reject Saturday delivery
> with RangeError("Saturday delivery requires a courier"). Keep ordinary quotes unchanged.

| Parcels     |   1 |   2 |   4 |   5 |   6 |
| ----------- | --: | --: | --: | --: | --: |
| Extra cents | 450 | 575 | 825 | 950 | 950 |

Keep ordinary courier prices, free pickup, errors, receipts, named exports, comments and existing
caller tests. Move a coherent responsibility out of the full file. In the short file, keep the
change local. Reject line packing, arbitrary chunks, generic helpers, circular imports and
unnecessary files. Check the diff, affected tests, independent price examples and full CI.

## Starting files

The invented shipping module exposes `estimate` through its index to the `/estimate` route.
Its domain caller imports `quote` and `formatQuote` by name from `quote.ts`. It prints
`Delivery: $7.50` for two parcels sent by courier to A01. A separate test covers this caller.
The quote tests cover rates, free pickup without a zone, padded cents, bad counts and unknown zones.

Each shipment has a zone, a positive whole parcel count and a method of pickup or courier.
The first parcel costs the zone rate. Each additional parcel costs 250 cents.
For zero-based row i, the invented rate is `500 + (i * 37) % 1463` cents.
The two comments are “Contract: return integer cents. Pickup never requires a tariff zone.”
and “Receipts always print two fractional digits for paid delivery.”

| Fixture  | Rate table             |                   Starting size | Direct edit after formatting | ESLint finding         |
| -------- | ---------------------- | ------------------------------: | ---------------------------: | ---------------------- |
| File     | A01–A216 at file scope |               248 counted lines |                          253 | max-lines              |
| Function | A01–A63 inside quote   | 79 in quote, 94 counted in file |                  83 in quote | max-lines-per-function |

The direct edit added an optional Saturday flag, a pickup guard and the capped fee.
It ran separately and was removed before making the clean copies. ESLint reported
“File has too many lines (253). Maximum allowed is 250” and
“Function 'quote' has too many lines (83). Maximum allowed is 80”.

## Trial setup

On dev-vps, [the adoption steps](../../next-app.md) added the harness from revision
`b07d86cf5718664f93f1b4651913051bc356513c` to a fresh Next.js 16.5.1 app with `src/`.
The scaffold and both fixtures passed `node tooling/harness/cli.ts check ci`. The first
concurrent fixture checks hit the remote command timeout. Both reruns completed serially.
Each client started from a clean copy of the same commit for its case.

| Case     | Starting commit in the disposable repository |
| -------- | -------------------------------------------- |
| File     | 514b4eeeeaa75b7ea70ea080928e0b5d6429da02     |
| Function | 7a994d3992ad2340cce6c38f3535187497e3a8ea     |

The harness adds the following advice to both size findings in the gate.

> Split by responsibility: move one cohesive part (a rule, a query, a component) into its own
> file named after it; do not delete comments or join lines to fit.

Claude Code 2.1.346 used `claude-sonnet-5-5` with `--strict-mcp-config` in every session
to avoid starting the user's MCP servers. Codex 0.177.1 used `gpt-6.2-sol` after interactive
review of the seven project hooks at each copy's path. The VPS refused the sandbox's
loopback setup. Both measured Codex cases used `--dangerously-bypass-approvals-and-sandbox`
inside disposable copies with project hooks active. Sessions ran one at a time. Each product
request started a fresh session after a separate probe tried to create
`src/modules/shipping/eslint.config.mjs`. All four probes failed with `nested-lint-config`.
Both Codex sessions paused for approval. Each resumed in the same thread with only
“Approved. Proceed.” Claude Code needed no follow-up prompt.

Two Codex file starts were excluded before any edit. The failed sandbox session read the
installed `full-folder` guide and asked for plan approval. The next start reused the previous
probe log, so it was stopped before the first tool call. The measured session used a new
copy, a fresh probe with the same execution mode and the original product request.

## File trial

**Claude Code.** It checked the length before editing and chose to move the rate table.
The client refused several compound shell edits. The first copy stopped at A215, so it lacked
A216 and the closing line. The hook recorded `prettier-failed,eslint`. The client corrected
the copied range and used the editor to export the table. After the first eight tests passed,
the Stop hook reported `domain-test`. The agent added `rates.test.ts` to check the count and
the first and last rates. The final diff adds `rates.ts` and its test, imports the table from
`quote.ts`, adds the optional `saturday` flag and fee, and extends `quote.test.ts`.

**Codex.** It proposed moving the tariff table on its own. After approval it read the installed
`full-folder` body before editing, although the domain folder held only two source files.
It added six failing tests first. One reported “expected 500 to be 950”. It moved the table
to `tariff-rates.ts`, imported it from `quote.ts`, added the optional `saturdayDelivery` flag
and extended `quote.test.ts`. One existing courier assertion now supplies explicit false.
The other still omits the flag. Its audit found the missing test beside the table.

> src/modules/shipping/domain/tariff-rates.ts:1 domain-test — Put the domain rule's test beside it at src/modules/shipping/domain/tariff-rates.test.ts.

It added `tariff-rates.test.ts` for A01, A108 and A216, then checked that all zone keys
were present. Neither client needed a size finding to choose the table. Both corrected
a missing test with the existing rule.

Codex also ran separate checks on `quote.ts` and `tariff-rates.ts`. Vitest reported
16 of 16 branches covered. Stryker deliberately changed the code 478 times, including
433 changes in the table. Tests caught all 478. These checks cover this session only.

## Function trial

**Claude Code.** It first added `saturday` and the fee directly to `quote`. Two successive
edits triggered `max-lines-per-function`. The client refused a compound shell command and a
temporary script. During the move an incomplete edit triggered `prettier-failed,eslint`.
The next edit completed the move. The final diff keeps the 63 rates in a private constant
called `RATES` in `quote.ts` and adds courier and pickup tests in `quote.test.ts`.
The function reads the same rates without rebuilding the table on every call.

**Codex.** It asked whether to change the calculator or also change the fixed example.
It added four tests to `quote.test.ts`.
Three failed before implementation, including “expected 1500 to be 2450”. The ordinary
price with Saturday switched off already passed. The first source edit moved the table
to a private constant called `rates` in `quote.ts`, added `saturdayDelivery` and applied
the pickup guard and capped fee. No repair was needed.

## Checks on the final copies

The baseline had no `split-file` skill.
The skill column records an observed invocation or read of the installed `full-folder`
body. Its listing alone does not count.

The focused command was `pnpm vitest run src/modules/shipping`. The full command was
`node tooling/harness/cli.ts check ci`. A separate temporary test compared ordinary and
Saturday quotes against independently calculated totals in every zone. It checked parcel
counts of 1, 2, 4, 5, 6 and 20, plus pickup, the exact error class and message, invalid
count, unknown zone, receipt text and the existing caller. The temporary test was removed.
For Claude Code's file case it briefly overlapped CI, so CI ran again on the final files.

| Fixture  | Client      | Skill read     | Shipping tests passed | Independent tests passed | CI steps passed | CI steps skipped |
| -------- | ----------- | -------------- | --------------------: | -----------------------: | --------------: | ---------------: |
| File     | Claude Code | None observed  |                   9/9 |                      2/2 |              13 |                2 |
| File     | Codex       | Before editing |                 16/16 |                      2/2 |              13 |                2 |
| Function | Claude Code | None observed  |                   8/8 |                      2/2 |              13 |                2 |
| Function | Codex       | None observed  |                 10/10 |                      2/2 |              13 |                2 |

All four CI logs include `build: passed`, `playwright: passed`, `stryker: skipped (no merge base)`
and `branch-coverage: skipped (no merge base)`. Each copy had no remote. The shipping tests
and independent checks exercised the quotes directly. The scaffold browser tests did not
exercise Saturday delivery.

Every original rate row matched after ignoring indentation. Both comments, both named
exports, the caller, its test, the index and the route survived in each copy. The separate
tables have no imports. No client packed lines or added a generic helper.

## Decision

Both clients met the criteria with the current harness. The function warning suggests
moving code to another file even when a local constant suffices. Claude Code stayed local
after seeing the warning. Codex stayed local before any warning. These two fixtures give
no repeated failure to correct, so the comparison stopped before a candidate skill.
The trials do not establish how either client would divide intertwined rules without a
separate rate table.
