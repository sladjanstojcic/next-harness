import { makeRepo, type RepoFixture } from "../../testing/temp-repo.ts";

export const REGISTER = "docs/kit-changes.md";
export const CODE = "app/code.ts";
export const KIT_CODE = "export const kit = 1;\n";
export const FREE = ["app/i18n/**", "app/config/**", "!app/config/auth.ts", "app/[locale]/(marketing)/**", "**/*.md"];
const LIST = "tooling/harness-upstream.json";
const KIT_FILES: Record<string, string> = {
  [CODE]: KIT_CODE,
  "app/i18n/en.json": "{}\n",
  "app/config/site.ts": "export const name = 'kit';\n",
  "app/config/auth.ts": "export const auth = 'kit';\n",
  "pnpm-lock.yaml": "lockfileVersion: '9.0'\n",
};
export const HEADER = "| File | What changes | Why | On upstream merge |\n| --- | --- | --- | --- |\n";
export const row = (file: string): string => `| \`${file}\` | A change. | A reason. | Keep ours. |\n`;

/**
 * A project on a kit: the first commit is the kit, kept on the branch `kit`; the next adopts the harness with an
 * upstream list of the kit's files and, unless `kit` is false, the `kit` setting with an empty register.
 */
export function kitRepo(kit = true): RepoFixture {
  const repo = makeRepo(KIT_FILES);
  repo.git("branch", "kit");
  const setting = kit ? `, kit: { free: ${JSON.stringify(FREE)}, changes: "${REGISTER}", ref: "kit" }` : "";
  repo.write("harness.config.ts", `export default { workspaces: [{ path: ".", shape: "next-modules" }], upstream: "${LIST}"${setting} };\n`);
  repo.write(LIST, `${JSON.stringify({ version: 1, files: Object.keys(KIT_FILES) })}\n`);
  repo.write(REGISTER, `# Kit changes\n\n${HEADER}`);
  repo.git("add", "-A");
  repo.git("commit", "-qm", "Adopt the harness");
  return repo;
}
