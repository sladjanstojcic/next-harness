import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { agentsSizeNote, agentsStep, blockChanged, claudeStep } from "./agents/agents-block.ts";
import { fullFolderSteps } from "./agents/full-folder.ts";
import { designRulesSteps } from "./ui-stack/design-rules-step.ts";
import { HARNESS_PACKAGE, managerCommands } from "./bootstrap.ts";
import { codexHooksSetting, withHooksFeature } from "./codex-user.ts";
import { compareHooks, hooksBlock, mergeHooks, type HooksBlock } from "./hooks-merge.ts";
import { indentOf, isObject, readJson, scriptsStep, writer, type JsonObject, type Step } from "./files.ts";
import { auditPreloadBundles, PRELOAD_BUNDLE_SETTING } from "../audit/preload-bundle.ts";
import { resolveHarness, type Harness } from "../path-check.ts";
import { ALL_TOOL_CONFIG_NAMES } from "../../shapes/tool-config-names.ts";
import { bin } from "../../tools/tool-set.ts";
import { gitignoreStep, rootIgnored, rootIgnoreSteps } from "./ignore-files.ts";
import { TYPESCRIPT_API_REASON, TYPESCRIPT_NATIVE_REASON } from "../../presets/workspace/load-tool.ts";
import { browserCommand, gateToolsInstall, nativeTypescript, needsTypescriptApi, peerInstall, starterInstall, toolCommand } from "./peers.ts";
import { isApp, runsOwnTests, toolConfigSteps, toolScripts, usesPrettierPreset } from "./tool-configs.ts";
import { shadcnTodo } from "./ui-stack/shadcn-steps.ts";
import { ownTsconfigTodo, isLintOnly, lintOnlySteps } from "./shapes/lint-only.ts";
import { pocketbaseTodo } from "./shapes/pocketbase-steps.ts";
import { viteTodo } from "./shapes/vite-steps.ts";
import { nodeTodo } from "./shapes/node-steps.ts";
import { clientServerTodo } from "./shapes/client-server-steps.ts";
import { CONFIG_FILE, isConfigOnly, type WorkspaceEntry } from "../../config.ts";
import { ciReport, CLAUDE_HOOKS, CODEX_CONFIG, CODEX_HOOKS, HOOKS_PATH, isAdopted, PACKAGE_SCRIPTS, PRE_PUSH, PREPARE } from "./wiring.ts";

function hooksStep(root: string, label: string, wanted: HooksBlock, force: boolean): Step {
  const file = path.join(root, label);
  const current = readJson(file, label);
  const write = (value: JsonObject) => writer(file, `${JSON.stringify(value, null, current === undefined ? 2 : indentOf(file))}\n`);
  if (current === undefined) return { target: label, status: "created", detail: "hooks", apply: write({ hooks: wanted }) };
  if (current.hooks === undefined)
    return { target: label, status: "updated", detail: "hooks added, other keys kept", apply: write({ ...current, hooks: wanted }) };
  const parsed = hooksBlock.safeParse(current.hooks);
  if (!parsed.success) throw new Error(`${label} holds a hooks block init cannot read: ${parsed.error.message}`);
  const { differing, added, hasHarness, kept } = compareHooks(parsed.data, wanted);
  const others = `${String(kept)} other hook ${kept === 1 ? "entry" : "entries"}`;
  if (differing.length === 0 && added.length === 0) return { target: label, status: "unchanged", detail: kept === 0 ? "hooks" : `hooks, ${others}` };
  const apply = write({ ...current, hooks: mergeHooks(parsed.data, wanted) });
  const events = differing.join(", ");
  if (!hasHarness) return { target: label, status: "updated", detail: `harness hooks added, ${others} kept`, apply };
  if (differing.length === 0) return { target: label, status: "updated", detail: `harness hooks added in ${added.join(", ")}, ${others} kept`, apply };
  if (!force)
    return {
      target: label,
      status: "conflict",
      detail: `harness hooks differ in ${events}; --force replaces them there and keeps ${others}`,
    };
  return {
    target: label,
    status: "updated",
    detail: `harness hooks replaced in ${events}${added.length > 0 ? `, added in ${added.join(", ")}` : ""}, ${others} kept`,
    apply,
  };
}

function codexConfigStep(root: string, force: boolean): Step {
  const label = ".codex/config.toml";
  const file = path.join(root, label);
  if (!fs.existsSync(file)) return { target: label, status: "created", detail: "[features] hooks = true", apply: writer(file, CODEX_CONFIG) };
  const text = fs.readFileSync(file, "utf8");
  const setting = codexHooksSetting(text);
  if (setting === "on") return { target: label, status: "unchanged", detail: "[features] hooks = true" };
  if (setting === "off" && !force) return { target: label, status: "conflict", detail: "[features] sets hooks to another value; --force sets it to true" };
  return { target: label, status: "updated", detail: "[features] hooks = true, other settings kept", apply: writer(file, withHooksFeature(text)) };
}

function prePushStep(root: string, force: boolean): Step {
  const label = `${HOOKS_PATH}/pre-push`;
  const file = path.join(root, label);
  const apply = writer(file, PRE_PUSH, 0o755);
  if (!fs.existsSync(file)) return { target: label, status: "created", detail: "runs the CI gate", apply };
  if (fs.readFileSync(file, "utf8") !== PRE_PUSH) {
    if (!force) return { target: label, status: "conflict", detail: "holds a different hook; --force replaces it" };
    return { target: label, status: "updated", detail: "replaced", apply };
  }
  if ((fs.statSync(file).mode & 0o111) === 0) return { target: label, status: "updated", detail: "made executable", apply };
  return { target: label, status: "unchanged", detail: "runs the CI gate" };
}

function hooksPathStep(root: string, force: boolean): Step {
  const label = "git config core.hooksPath";
  const read = spawnSync("git", ["config", "--local", "--get", "core.hooksPath"], { cwd: root, encoding: "utf8" });
  if (read.status !== 0 && read.status !== 1) throw new Error(`git config core.hooksPath cannot be read: ${read.stderr.trim()}`);
  const current = read.stdout.trim();
  const apply = () => {
    const result = spawnSync("git", ["config", "--local", "core.hooksPath", HOOKS_PATH], { cwd: root, encoding: "utf8" });
    if (result.status !== 0) throw new Error(`git config core.hooksPath failed: ${result.stderr.trim()}`);
  };
  if (current === HOOKS_PATH) return { target: label, status: "unchanged", detail: HOOKS_PATH };
  if (current === "") return { target: label, status: "created", detail: HOOKS_PATH, apply };
  if (!force) return { target: label, status: "conflict", detail: `is ${current}; --force sets it to ${HOOKS_PATH}` };
  return { target: label, status: "updated", detail: `${current} replaced by ${HOOKS_PATH}`, apply };
}

/**
 * The project's Prettier formats what init wrote: JSON.stringify spreads short arrays over lines, and the thin configs
 * are in the harness's style, not the project's. A file with no Prettier in reach is left for the next steps' format run.
 */
function formatWritten(root: string, files: string[]): string[] {
  const byBinary = new Map<string, string[]>();
  for (const file of files) {
    const prettier = bin(path.join(root, path.dirname(file)), "prettier", root);
    if (prettier !== undefined) byBinary.set(prettier, [...(byBinary.get(prettier) ?? []), file]);
  }
  const formatted = [...byBinary.values()].flat();
  if (formatted.length === 0) return [];
  for (const [prettier, own] of byBinary) {
    // From the folder that installs Prettier: a config names its plugins bare, and Prettier resolves them from where it runs.
    const cwd = path.resolve(prettier, "../../..");
    const result = spawnSync(prettier, ["--write", ...own.map((file) => path.relative(cwd, path.join(root, file)))], { cwd, encoding: "utf8" });
    if (result.status !== 0) return [`prettier --write failed: ${(result.stderr || result.stdout).trim()}; run prettier --write ${formatted.join(" ")}`];
  }
  return [`formatted ${formatted.join(", ")} with prettier`];
}

/** A JSON file init wrote, or a TypeScript tool config it created. */
const isFormatted = (target: string): boolean =>
  target.endsWith(".json") || (target.endsWith(".ts") && ALL_TOOL_CONFIG_NAMES.includes(path.posix.basename(target)));

/** Whether the root "prepare" script, which installs run on a fresh clone, points git at the harness's hooks. */
function preparesHooks(root: string): boolean {
  const scripts = readJson(path.join(root, "package.json"), "package.json")?.scripts;
  const prepare = isObject(scripts) ? scripts.prepare : undefined;
  return typeof prepare === "string" && prepare.includes(PREPARE);
}

/** Whether the root `check` script is the project's own rather than the harness gate. */
function ownCheck(root: string): boolean {
  const scripts = readJson(path.join(root, "package.json"), "package.json")?.scripts;
  return isObject(scripts) && scripts.check !== PACKAGE_SCRIPTS.check;
}

/** The config line that makes the gates run a workspace's own test script; the config file is the user's to edit. */
function ownTestsItem(harness: Harness, workspace: WorkspaceEntry): string {
  const where = workspace.path === "" ? "." : workspace.path;
  const lead = "Run this workspace's own tests in the gates instead of Vitest";
  if (harness.configured) return `${lead}, by adding this to the "${where}" workspace in ${CONFIG_FILE}: test: "test"`;
  return `${lead}, by creating ${CONFIG_FILE} with: export default defineHarness({ workspaces: [{ path: ".", shape: "next-modules", next: true, test: "test" }] })`;
}

/** One numbered list of what the user runs after init, in the order that works: tools before the files that need them. */
function nextSteps(root: string, harness: Harness, workspaces: readonly WorkspaceEntry[], steps: readonly Step[], starter: boolean): string[] {
  const todo = steps.filter((step) => step.todo === true).map((step) => step.target);
  const { run } = managerCommands(root);
  const prettier = (workspace: WorkspaceEntry, args: string): string => toolCommand(root, workspace.path, "prettier", args);
  const format = workspaces.filter((workspace) => usesPrettierPreset(root, workspace)).map((workspace) => prettier(workspace, "--write ."));
  // A workspace with its own style is not reformatted; only the kept files the user has just edited are.
  const edited = workspaces
    .filter((workspace) => !usesPrettierPreset(root, workspace))
    .flatMap((workspace) => {
      const prefix = workspace.path === "" ? "" : `${workspace.path}/`;
      const own = todo.filter((file) => file.startsWith(prefix) && !file.slice(prefix.length).includes("/")).map((file) => file.slice(prefix.length));
      return own.length === 0 ? [] : [prettier(workspace, `--write ${own.join(" ")}`)];
    });
  const { legacy } = harness.config;
  const ownTests = workspaces.filter((workspace) => !isLintOnly(workspace) && workspace.test === undefined && runsOwnTests(root, workspace) !== undefined);
  const items = [
    ...workspaces.flatMap((workspace) => {
      const command = peerInstall(root, harness.config, workspace);
      // A step ends with its command, so a copied line is one the shell takes: the reason goes before the colon.
      const reason = nativeTypescript(root, workspace) === undefined ? TYPESCRIPT_API_REASON : TYPESCRIPT_NATIVE_REASON;
      const why = needsTypescriptApi(root, workspace) ? `; ${reason}` : "";
      return command === undefined ? [] : [`Install the harness's tools (init does not install${why}): ${command}`];
    }),
    ...harness.workspaces
      .filter((workspace) => workspace.tools === "oxc")
      .flatMap((workspace) => gateToolsInstall(root, workspace) ?? [])
      .map((command) => `Install the tools the CI gate's mutation and coverage steps run (init does not install): ${command}`),
    ...(starter ? workspaces.filter((workspace) => workspace.shape === "next-modules") : [])
      .flatMap((workspace) => starterInstall(root, workspace) ?? [])
      .map((command) => `Install the runtime packages the starter files import: ${command}`),
    ...(todo.length === 0 ? [] : [`Make the change each kept file above asks for: ${todo.join(", ")}`]),
    ...(starter && fs.existsSync(path.join(root, "turbo.json")) && workspaces.some((workspace) => workspace.shape === "next-modules")
      ? [
          'Declare NODE_ENV in "globalEnv" of turbo.json, because the starter shared/lib/env.ts reads it and Turborepo\'s lint rule reports a variable turbo.json does not list',
        ]
      : []),
    ...ownTests.map((workspace) => ownTestsItem(harness, workspace)),
    ...[...new Set(auditPreloadBundles(root).map(({ file }) => file))].map(
      (file) =>
        `Bundle the packages the preload script imports, which a sandboxed preload cannot load and electron-vite leaves outside the bundle (init does not edit ${file}), by adding this to its preload section, and removing externalizeDepsPlugin() from that section's plugins when it is there: ${PRELOAD_BUNDLE_SETTING}`,
    ),
    ...viteTodo(root, workspaces),
    ...[nodeTodo, clientServerTodo, pocketbaseTodo].flatMap((todo) => todo(root, harness.workspaces)),
    ...ownTsconfigTodo(root, workspaces),
    ...shadcnTodo(root, workspaces),
    ...(preparesHooks(root) ? [] : [`Add to the root package.json "prepare" script, so a fresh clone gets the pre-push hook: ${PREPARE}`]),
    ...(format.length === 0 ? [] : [`Format the app's own files once in the preset's style: ${format.join("; ")}`]),
    ...(edited.length === 0 ? [] : [`Format the kept files you edited, in the project's own style: ${edited.join("; ")}`]),
    ...[browserCommand(root, workspaces, "install chromium") ?? []].flat().map((command) => `Install the smoke test's browser: ${command}`),
    ...(legacy === undefined || fs.existsSync(path.join(root, legacy))
      ? []
      : [`List the files with findings today, which the gates then tolerate until someone touches them: node ${HARNESS_PACKAGE}/cli.ts legacy init`]),
    'Commit the result: git add -A && git commit -m "Add the harness"',
    // A project that kept its own `check` script reaches the gate the way pre-push and CI do.
    `Run the full gate: ${ownCheck(root) ? `node ${HARNESS_PACKAGE}/cli.ts check ci` : `${run} check`}`,
  ];
  return ["Next steps, in this order:", ...items.map((item, index) => `  ${String(index + 1)}. ${item}`)];
}

export interface InitOptions {
  force: boolean;
  /** Copies the next-modules helper files the content rules point at into each next-modules workspace. */
  starter: boolean;
}

/**
 * Writes the harness wiring every consumer shares and each eslint-prettier workspace's tool configs, but a config-only package's; nothing is written
 * while a step conflicts and force is off. The git config step applies first, so a git failure precedes any file write.
 * `closing` holds the lines the CLI prints after everything else, the user-hook result included.
 */
export function initHarness(root: string, { force, starter }: InitOptions): { report: string; ok: boolean; closing: string[] } {
  const harness = resolveHarness(root);
  const all = harness.workspaces;
  const workspaces = all.filter((workspace) => workspace.tools === "eslint-prettier" && !isConfigOnly(root, workspace));
  const atRoot = workspaces.find((workspace) => workspace.path === "");
  const rootWritesGitignore = atRoot !== undefined && !isLintOnly(atRoot) && isApp(atRoot);
  const steps = [
    hooksPathStep(root, force),
    hooksStep(root, ".claude/settings.json", CLAUDE_HOOKS, force),
    hooksStep(root, ".codex/hooks.json", CODEX_HOOKS, force),
    codexConfigStep(root, force),
    prePushStep(root, force),
    agentsStep(root),
    claudeStep(root),
    ...fullFolderSteps(root),
    ...designRulesSteps(root, all),
    scriptsStep(root, "package.json", PACKAGE_SCRIPTS, { prepare: PREPARE, ...(atRoot === undefined ? {} : toolScripts(atRoot, root, starter)) }, force),
    ...(rootWritesGitignore ? [] : [gitignoreStep(root, "", rootIgnored(root))]),
    ...workspaces.flatMap((workspace) =>
      isLintOnly(workspace)
        ? lintOnlySteps(root, workspace)
        : [
            ...(workspace.path === ""
              ? []
              : [scriptsStep(root, `${workspace.path}/package.json`, {}, toolScripts(workspace, path.join(root, workspace.path), starter), force)]),
            ...toolConfigSteps(root, workspace, force, starter),
          ],
    ),
    ...rootIgnoreSteps(root, all),
  ];
  const lines = steps.map((step) => `${step.status} ${step.target}: ${step.detail}`);
  if (steps.some((step) => step.status === "conflict")) {
    return { report: [...lines, "Nothing was written. Rerun with --force to replace the conflicting wiring."].join("\n"), ok: false, closing: [] };
  }
  const updated = isAdopted(root) && blockChanged(root);
  for (const step of steps) step.apply?.();
  const formatted = formatWritten(
    root,
    steps.filter((step) => step.apply !== undefined && isFormatted(step.target)).map((step) => step.target),
  );
  return {
    report: [
      ...lines,
      ...formatted,
      ...agentsSizeNote(root),
      ciReport(root, harness.config.legacy !== undefined, browserCommand(root, workspaces, "install --with-deps chromium")),
      ...nextSteps(root, harness, workspaces, steps, starter),
    ].join("\n"),
    ok: true,
    closing: updated
      ? [
          `The harness changed. On this update branch, run node ${HARNESS_PACKAGE}/cli.ts check ci and give its findings to an agent; merge the branch when the gate passes.`,
        ]
      : [],
  };
}
