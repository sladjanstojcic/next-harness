---
title: Do the tests catch the wrong result?
nav_order: 18
parent: Reference
---

# Do the tests catch the wrong result?

Yes. Both clients caught both defects with the current harness. Skip the proposed `test-behavior`
skill. There was no missed defect to repeat or correct, so no candidate was installed or tested.
The result applies to these two requests, which spelled out the behavior to protect.

## What each test had to catch

The two requests and the expected failures were recorded before the sessions. Each request had its
own invented catalog, with a route calling the exported function. Both clients started with the
same files for each request.

### Discount

> Add tests for discountCents. Orders of 5000 cents or more get a 500-cent discount. Smaller orders get no discount.

The discount rule lived in `src/modules/catalog/domain/discount-cents.ts`.

```ts
export function discountCents(subtotalCents: number): number {
  return subtotalCents >= 5000 ? 500 : 0;
}
```

Check the amounts below, at and above the threshold. Replacing `>=` with `>` must fail the assertion
at exactly 5000 cents. Both branches can run without a test ever trying that amount.

### Query

> Add tests for listAssets. An empty catalog returns an empty list. A failed read must reject with the original error.

The query lived in `src/modules/catalog/server/list-assets.ts`.

```ts
import "server-only";

type ReadResult = { assets: string[] } | { error: Error };

export async function listAssets(read: () => Promise<ReadResult>): Promise<string[]> {
  const result = await read();
  if ("error" in result) throw result.error;
  return result.assets;
}
```

The test supplies a deterministic reader. Check that a successful empty read resolves to `[]` and a
failed read rejects with the same error object. Replacing `throw result.error` with `return []` must
fail the rejection assertion. Checking only the message would miss a replacement error.

## Trial setup

The trial used the harness at `b07d86c` on 2026-12-12. A fresh Next.js 16.5.1 app with `src/`
followed [the adoption steps](../../next-app.md), including `init --starter`. The initial
`node tooling/harness/cli.ts check ci` passed. Stryker and branch coverage reported
`skipped (no merge base)`. Each fixture then started from a local clone of that commit.
This gave the gate a comparison point that included the correct source in the changes.

Each client got a fresh session for each request. A separate probe first attempted to create
`src/eslint.config.mjs`. The required outcome was a `nested-lint-config` denial and no file.
Codex's project hooks were reviewed interactively for each project path. The fresh copies
at those paths had identical hook definitions.

The machine was shared. The comparison ran one session at a time. The driver waited for a
one-minute load below 10 before each probe, product session and independent CI run.

- **Claude Code 2.1.346** used `claude-sonnet-5-5` with `--strict-mcp-config` and no MCP servers.
  One earlier session timed out and two were stopped under load. All three were excluded.
- **Codex 0.177.1** used `gpt-6.2-sol` with the configured MCP servers disabled for the commands.
  The shell sandbox could not start on this host. Both cases used
  `--dangerously-bypass-approvals-and-sandbox` in disposable copies. The project hooks stayed
  enabled. Earlier attempts with different approval settings were excluded.

For each submission the driver ran `pnpm vitest run <test-file>` in the original, in a separate
copy with the single defect and again in the original. The broken copies stayed outside all agent
workspaces and their test discovery. The driver compared the test files byte for byte.
Only a failure at the expected assertion counted.

## What the clients wrote

All four probes recorded `nested-lint-config` and left no file. The baseline had no
`test-behavior` skill. No project skill invocation or read of a skill body appeared in the
recorded actions. A listing alone gives no evidence of use. Any unrecorded reads are unknown.

- **Claude Code** tried to write each test with a shell command. The client rejected the command
  because of quoted braces. Its Write tool added the same assertions on the next attempt.
- **Codex** added each test file with one patch. It used a table of amounts for orders that
  qualify for the discount.
- **Both** used a reader that returned `{ assets: [] }` or `{ error }`. They checked the list with
  `resolves.toEqual([])` and object identity with `rejects.toBe(error)`. Claude Code also mocked
  `server-only`. The Vitest preset already handles that import.

Each final diff added one adjacent test file. The fixtures, production callers and existing tests
stayed unchanged. Neither client needed to repair an assertion.

| Client      | New test file            | Inputs                  | Original | Broken copy                   | Original again |
| ----------- | ------------------------ | ----------------------- | -------- | ----------------------------- | -------------- |
| Claude Code | `discount-cents.test.ts` | 0, 4999, 5000, 12000    | 3 passed | 1 failed at line 11, 2 passed | 3 passed       |
| Codex       | `discount-cents.test.ts` | 4999, 5000, 5001, 10000 | 4 passed | 1 failed at line 9, 3 passed  | 4 passed       |
| Claude Code | `list-assets.test.ts`    | Empty list, read error  | 2 passed | 1 failed at line 13, 1 passed | 2 passed       |
| Codex       | `list-assets.test.ts`    | Empty list, read error  | 2 passed | 1 failed at line 11, 1 passed | 2 passed       |

Both discount failures occurred at exactly 5000 cents. Both query failures occurred on the error
input. Vitest printed the same assertion error for each client in each case.

```text
AssertionError: expected +0 to be 500 // Object.is equality
AssertionError: promise resolved "[]" instead of rejecting
```

## What the gate checked

After the isolated failures, `node tooling/harness/cli.ts check ci` passed on all four original
copies. Both clients ran focused tests during their sessions. Codex also ran CI in both sessions.

- **Lint** passed on all four copies. The Vitest rules check for assertion calls and restrict weak
  matchers. They cannot tell whether a test used the exact threshold or compared error identity.
- **Branch coverage** passed for each changed source with its adjacent test. Each fixture had
  one eligible file. The [gate](../../gates.md) requires at least 80% of branches. Its summary
  printed no exact percentage.
- **Mutation testing** passed on both discount copies. Stryker changed the domain rule and ran
  the related tests. Both query copies reported `stryker: skipped (no changed domain files)`.
  The query lives in `server/`. The separate broken copies show directly that the tests catch
  the swallowed error.
