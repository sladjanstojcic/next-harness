/** The import boundaries of a node-client-server workspace, as no-restricted-imports options on relative imports; no ESLint import. */
import { block, type BoundaryBlock, type Pattern } from "./electron.ts";

const LAYOUT = "(client-server layout)";

/**
 * A relative import from a file `up` folders below src/ that reaches src/<folder>/, directly (`../server/`) or through
 * the top (`../../src/server/`). A file sits at most five folders below src/, in a module's area folder, so each depth
 * gets its own block.
 */
const intoSrc = (up: number, folder: string): string => `^(?:\\.\\./){${up}}(?:\\.\\./src/)?${folder}(?:/|$)`;
/** A file at the top of the importing file's side, which is a program's entry. */
const ownEntry = (up: number): string => (up === 1 ? "^\\./[^/]+\\.ts$" : `^(?:\\.\\./){${up - 1}}[^/]+\\.ts$`);

/** The other side, out of reach of a side's code and of its tests. */
function otherSide(up: number, side: "client" | "server"): Pattern {
  if (side === "client") {
    return {
      regex: intoSrc(up, "server"),
      message: `The command's code in src/client/ runs on the user's computer, which gets no file of the service; code both sides use belongs in src/shared/ ${LAYOUT}`,
    };
  }
  return {
    regex: intoSrc(up, "client"),
    message: `The service in src/server/ does not import the command's code in src/client/; code both sides use belongs in src/shared/ ${LAYOUT}`,
  };
}

function patterns(up: number, side: "client" | "server" | "shared"): Pattern[] {
  const noEntry: Pattern = {
    regex: ownEntry(up),
    message: `Code in src/ imports no entry: an entry at the top of src/client/ or src/server/ starts its program and imports the rest ${LAYOUT}`,
  };
  if (side !== "shared") return [otherSide(up, side), noEntry];
  const noSides: Pattern = {
    regex: `${intoSrc(up, "(?:client|server)")}|^node:(?!(?:crypto|util|buffer|path|url)(?:/|$))`,
    message: `Code in src/shared/ is the contract both sides use: it imports neither side, and of Node's built-ins only node:crypto, node:util, node:buffer, node:path and node:url; code that needs a side or another built-in belongs in that side's folder ${LAYOUT}`,
  };
  return [noSides];
}

const TESTS = "*.{test,test-d,fixture}";

/** Bare built-in names (`fs`) in src/shared/ are left to dependency-cruiser's shared-alone, which resolves them. */
export function clientServerBoundaryBlocks(): BoundaryBlock[] {
  const depths = [1, 2, 3, 4, 5];
  const files = (folder: string, up: number, name = "*"): string[] => [`src/${folder}/${"*/".repeat(up - 1)}${name}.ts`];
  // A test may import the entry it runs, but not the other side.
  const sideBlocks = (side: "client" | "server", up: number): BoundaryBlock[] => [
    block(files(side, up), patterns(up, side), { ignores: [`**/${TESTS}.ts`] }),
    block(files(side, up, TESTS), [otherSide(up, side)]),
  ];
  return [
    ...(["client", "server"] as const).flatMap((side) => depths.flatMap((up) => sideBlocks(side, up))),
    ...[1, 2].map((up) => block(files("shared", up), patterns(up, "shared"))),
  ];
}
