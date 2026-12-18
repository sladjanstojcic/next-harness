import { afterEach, describe, expect, it, vi } from "vitest";
import { doneGate } from "../gates/done-gate.ts";
import * as runner from "../gates/run-tool.ts";
import { resolveHarness } from "../path-check.ts";
import { CODE, HEADER, kitRepo, REGISTER, row } from "./kit-repo.fixture.ts";
import { kitRegisterFindings } from "./kit-register.ts";

afterEach(() => vi.restoreAllMocks());

const findingsOf = (root: string): { file: string; message: string }[] =>
  kitRegisterFindings(root, resolveHarness(root)).map(({ file, message }) => ({ file, message }));

describe("the register of kit changes", () => {
  it("passes while no kit code differs from the kit's version, and with a row for each change", () => {
    const repo = kitRepo();
    repo.write("app/i18n/en.json", '{ "hello": "Zdravo" }\n');
    expect(findingsOf(repo.root)).toEqual([]);
    repo.write(CODE, "export const kit = 2;\n");
    repo.write(REGISTER, `# Kit changes\n\n${HEADER}${row(CODE)}`);
    expect(findingsOf(repo.root)).toEqual([]);
  });

  it("names a changed kit file without a row and a row for a file back at the kit's version", () => {
    const repo = kitRepo();
    repo.write(CODE, "export const kit = 2;\n");
    repo.write(REGISTER, `# Kit changes\n\n${HEADER}${row("app/config/auth.ts")}`);
    expect(findingsOf(repo.root)).toEqual([
      {
        file: CODE,
        message: `${CODE} differs from the kit's version (kit) and has no row in ${REGISTER}. Add one: what you changed, why, and what to do on the next kit merge.`,
      },
      { file: REGISTER, message: `${REGISTER} has a row for app/config/auth.ts, which no longer differs from the kit's version (kit). Remove the row.` },
    ]);
  });

  it("is a finding, not a skip, when the kit's ref or the register is missing", () => {
    const repo = kitRepo();
    repo.git("branch", "-qD", "kit");
    const [ref, ...rest] = findingsOf(repo.root);
    expect(rest).toEqual([]);
    expect(ref?.file).toBe("harness.config.ts");
    expect(ref?.message).toContain("`kit.ref` kit shares no commit with HEAD");
    repo.git("branch", "kit", "HEAD~1");
    repo.remove(REGISTER);
    expect(findingsOf(repo.root)).toEqual([{ file: REGISTER, message: `${REGISTER}, the register of kit changes that \`kit.changes\` names, is missing.` }]);
  });

  it("fails the Done gate for a missing row even outside the turn's files", async () => {
    const repo = kitRepo();
    repo.write(CODE, "export const kit = 2;\n");
    repo.write("README.md", "Notes.\n");
    vi.spyOn(runner, "runTool").mockResolvedValue([]);
    const result = await doneGate(repo.root, ["README.md"]);
    expect(result.passed).toBe(false);
    expect(result.findings).toContainEqual(expect.objectContaining({ rule: "kit-changes", file: CODE }));
  });
});
