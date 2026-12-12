---
title: "An Electron project: the first feature"
nav_order: 5
parent: Adopt it
---

# An Electron project: the first feature

Run on the project from [the adoption steps](electron.md#adopt-it-step-by-step): a `notes` module in the
renderer that asks the main process for a list. On the scaffold this is more work than one channel. It
touches five files of the legacy list, and a legacy file you touch must clear its old lint, type and
import findings. Three of them have such findings: `src/main/index.ts`, `src/preload/index.ts` and
`src/preload/index.d.ts`. Findings of the harness's own rules on those files, such as the file name
`App.tsx` or `sandbox: false`, stay listed as pre-existing and do not block.

1. **Write the contract** in `src/shared/`: the channel name as a constant, and the types both sides
   use. The scaffold maps no `@shared/` alias; a relative import of `src/shared/` is allowed. Export
   only what another file imports, also for a type that only another type of the same file uses: knip
   reports it as `knip-types`, and the fix is to drop the word `export`.
2. **Write the main module** in `src/main/modules/notes/`: `handlers.ts` with a function that calls
   `ipcMain.handle(NOTES_LIST_CHANNEL, ...)`, and `index.ts` that exports it. Code that reads the notes
   from a file or a database goes in `data/`. A test beside each file is allowed, not required.
3. **Write the module** in `src/renderer/src/modules/notes/`: `index.ts`, the component in
   `components/`, and pure logic in `domain/` with a test beside each file.
4. **Register the handlers** in `src/main/app/handlers.ts`, a function that calls each module's, and
   call it from `src/main/index.ts`. Clean that file, which you touch: mark its four floating promises
   with `void`, and move its `console.log` into `src/main/lib/log.ts`. Its `sandbox: false` and
   `shell.openExternal` findings stay as legacy; clearing them is a separate change.
5. **Replace the scaffold's bridge.** `src/preload/index.ts` imports `@electron-toolkit/preload`, and
   a preload script may import only `electron` and `src/shared/`. Expose one `api` object of your own,
   typed in `src/shared/`, update `index.d.ts`, read `window.api` in `App.tsx` and `Versions.tsx`, and
   run `pnpm remove @electron-toolkit/preload`. `Versions.tsx` read the versions from that package:
   add a `versions` field to `api`, filled from `process.versions` in the preload. Drop the
   `process.contextIsolated` branch with its `@ts-ignore` lines and expose with `contextBridge` only.
   Neither the preload nor the renderer logs: let an error throw, or send it to main over a channel,
   as the lint message says.
   `ipcRenderer.invoke` returns `any`, and a cast is refused (`no-unsafe-type-assertion`): check the
   value with a guard function kept in `src/shared/`. For the
   scaffold's `'ping'`, either delete the button and its handler, or name the channel in `src/shared/`
   and add a `ping()` to your `api` object.
6. `pnpm run check`, then commit.
7. `node tooling/harness/cli.ts legacy prune`, in your own terminal, then commit the list. It takes the
   files you cleaned off the legacy list; in this run `src/preload/index.ts` and `index.d.ts`, two
   of eleven. From then on they are held to every rule.

If you run the check after steps 1 to 3, it fails on knip, because nothing imports the handler and
the module yet, and on tsc, because `window.api` is still `unknown`. Once you edit
`src/preload/index.ts` and keep its import, the message names the rule and the fix:

```text
src/preload/index.ts:2 no-restricted-imports — '@electron-toolkit/preload' import is restricted from
being used by a pattern. A preload script is the bridge and nothing more: it imports electron and the
contract in src/shared/ (Electron layout)
```

Not checked in this run: the app window was never opened, because the test machine has no screen.
The build passed and the built preload exposes the new channel.
