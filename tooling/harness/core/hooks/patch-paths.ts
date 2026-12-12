interface PatchPath {
  path: string;
  op: "add" | "update" | "delete" | "move-from" | "move-to";
}

function patchBody(patch: string): string[] {
  let lines = patch.replaceAll("\r\n", "\n").trim().split("\n");
  if (["<<EOF", "<<'EOF'", '<<"EOF"'].includes(lines[0] ?? "") && lines.at(-1)?.endsWith("EOF") && lines.length >= 4) {
    lines = lines.slice(1, -1);
  }
  if (lines[0]?.trim() !== "*** Begin Patch" || lines.at(-1)?.trim() !== "*** End Patch") throw new Error("Expected a complete patch");
  return lines.slice(1, -1);
}

const OPERATIONS = new Map<string, PatchPath["op"]>([
  ["Add", "add"],
  ["Update", "update"],
  ["Delete", "delete"],
]);

function fileOperation(line: string): PatchPath | undefined {
  const operation = /^\*\*\* (Add|Update|Delete) File: (.+)$/.exec(line);
  const op = OPERATIONS.get(operation?.[1] ?? "");
  if (!op || !operation?.[2]) return undefined;
  const file = operation[2];
  if (!file.trim() || file.includes("\0")) throw new Error("Invalid patch path");
  return { path: file, op };
}

export function patchPaths(patch: string): PatchPath[] {
  const paths: PatchPath[] = [];
  let moveAllowed = false;
  let inUpdate = false;
  for (const [index, raw] of patchBody(patch).entries()) {
    // In an Update body a leading space is the context-line prefix, not marker indentation.
    const line = inUpdate ? raw.trimEnd() : raw.trim();
    if (index === 0 && /^\*\*\* Environment ID: .+$/.test(line)) continue;
    const operation = fileOperation(line);
    if (operation) {
      paths.push(operation);
      moveAllowed = operation.op === "update";
      inUpdate = operation.op === "update";
      continue;
    }
    const move = /^\*\*\* Move to: (.+)$/.exec(moveAllowed ? raw.trim() : line);
    if (move?.[1]) {
      const previous = paths.at(-1);
      if (!moveAllowed || previous?.op !== "update" || move[1].includes("\0")) throw new Error("Invalid move target");
      previous.op = "move-from";
      paths.push({ path: move[1], op: "move-to" });
      moveAllowed = false;
      continue;
    }
    moveAllowed = false;
    if (line.startsWith("*** ") && line !== "*** End of File") throw new Error("Unsupported patch header");
    if (paths.length === 0) throw new Error("Patch content precedes its file header");
  }
  if (paths.length === 0) throw new Error("Patch has no file operations");
  return paths;
}
