import { describe, expect, it } from "vitest";
import { makeRepo } from "../../../testing/temp-repo.ts";
import { auditContent } from "../content-rules.ts";

function rules(file: string, source: string): string[] {
  const repo = makeRepo({ [file]: source });
  return auditContent(repo.root, [file]).map((finding) => finding.rule);
}

const FILE = "src/shared/lib/notes.ts";

describe("process-comment", () => {
  it.each([
    "// see docs/superpowers/plans/x.md\nexport const a = 1;",
    "// spec line 40\nexport const a = 1;",
    "// Task 3: keep this\nexport const a = 1;",
    "/* review round 2 */\nexport const a = 1;",
    "// ruling 4\nexport const a = 1;",
  ])("flags a comment that cites the work's history: %s", (source) => {
    expect(rules(FILE, source)).toEqual(["process-comment"]);
  });

  it.each([
    'export const a = "Task 3: keep this, see docs/superpowers/plans/x.md";',
    "// the task queue drains first\nexport const a = 1;",
    "// a review needs an author\nexport const a = 1;",
    "// retries the task 3 times\nexport const a = 1;",
    "// phase 2: the build\nexport const a = 1;",
  ])("leaves a comment about the product alone: %s", (source) => {
    expect(rules(FILE, source)).toEqual([]);
  });

  it("skips test files", () => {
    expect(rules("src/shared/lib/notes.test.ts", "// Task 3: keep this\nexport {};")).toEqual([]);
  });

  it("names the line and the reason", () => {
    const repo = makeRepo({ [FILE]: "export const a = 1;\n// ruling 4\nexport const b = 2;" });
    expect(auditContent(repo.root, [FILE])).toEqual([
      {
        rule: "process-comment",
        file: FILE,
        line: 2,
        message: "Comments say why the code is this way; the history of the work (plan, task, review round) belongs in the commit or the plan.",
      },
    ]);
  });
});

describe("swallowed-error", () => {
  const wrap = (handler: string): string => `export function load(): unknown {\n  try {\n    return JSON.parse("[]");\n  } ${handler}\n}`;

  it.each([
    "catch (error) {\n    return [];\n  }",
    "catch {\n    return null;\n  }",
    "catch (error) {}",
    "catch (error) {\n    return { error: null };\n  }",
    "catch (error) {\n    return state.error;\n  }",
    "catch (/* the cache is optional */ error) {\n    return [];\n  }",
    "catch (error) {\n    const { error: e } = state;\n    return e;\n  }",
  ])("flags a catch that drops the error: %s", (handler) => {
    expect(rules(FILE, wrap(handler))).toEqual(["swallowed-error"]);
  });

  it("flags a catch whose only error is the name of a JSX attribute", () => {
    expect(rules("src/shared/components/notes.tsx", wrap('catch (error) {\n    return <Alert error="failed" />;\n  }'))).toEqual(["swallowed-error"]);
  });

  it("does not take a comment above the try as the catch's reason", () => {
    const source =
      'export function load(): unknown {\n  // the cache is optional\n  try {\n    return JSON.parse("[]");\n  } catch {\n    return null;\n  }\n}';
    expect(rules(FILE, source)).toEqual(["swallowed-error"]);
  });

  it.each([
    "catch (error) {\n    logError(error);\n    return [];\n  }",
    "catch (error) {\n    throw error;\n  }",
    'catch (error) {\n    return new Error("load failed", { cause: error });\n  }',
    'catch {\n    throw new Error("load failed");\n  }',
    "catch {\n    // a missing file means no notes yet\n    return [];\n  }",
    "catch {\n    return []; /* the cache is optional */\n  }",
    "catch ({ message }) {\n    return [];\n  }",
    "catch (error) {\n    return { error };\n  }",
  ])("leaves a catch that handles the error or says why not: %s", (handler) => {
    expect(rules(FILE, wrap(handler))).toEqual([]);
  });

  it("skips test files", () => {
    expect(rules("src/shared/lib/notes.test.ts", wrap("catch {\n    return null;\n  }"))).toEqual([]);
  });

  it("names the catch's line and the remedy", () => {
    const repo = makeRepo({ [FILE]: wrap("catch {\n    return null;\n  }") });
    expect(auditContent(repo.root, [FILE])).toEqual([
      {
        rule: "swallowed-error",
        file: FILE,
        line: 4,
        message: "This catch drops the error. Log it, rethrow it, or say in a comment inside the block why dropping it is right.",
      },
    ]);
  });
});
