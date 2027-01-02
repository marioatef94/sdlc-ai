import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { buildNamespaceContext, type NamespaceContext } from "../framework/namespace.js";
import { knowledgeRoleOf, knowledgeRootRelative } from "../knowledge/placement.js";
import { removeIterateEntries } from "../iterate/setup.js";
import { POIMEN_SUMMARY_HOOK_ENTRY } from "../rendering/claude-settings-renderer.js";
import { hashManagedMarkers, localPath, managedMarkers, projectPath, runtimePath } from "../framework/paths.js";
import { findSection } from "../materialization/managed-sections.js";
import { BASELINE_DIR, LEDGER_FILE, contentHash, readLedger, type LedgerState } from "../materialization/generation-ledger.js";
import { prepareConfigurationCommand } from "./config-command.js";
import { CliError, type Deps } from "../types/index.js";
import { applyStaged, assertNoSymlinkEscape, readTextIfExists } from "../utils/filesystem.js";
import { parse as parseYaml } from "yaml";
import { readBoundedYaml } from "../utils/yaml-files.js";

/**
 * `poimen uninstall` (UX-05). Removes only content whose Poimen ownership is verified:
 *  - generated files that still match the generation ledger,
 *  - runtime snapshot files that still match a fresh render,
 *  - Poimen's managed sections inside shared files (the rest of the file is kept byte-for-byte).
 * Anything modified, shared or ambiguous is preserved and reported. Project data (knowledge,
 * tasks, configuration, machine-local state) is kept unless explicitly selected, and then only
 * individual regular files are deleted, never a directory tree. Custom skills, source code, Git
 * branches and worktrees, indexed user documentation and other namespaces are never touched.
 * The runtime manifest is the last framework deletion. Recheck local state before dropping ignore rules.
 */
export const DATA_CATEGORIES = ["knowledge", "tasks", "configuration", "local-state"] as const;
export type DataCategory = typeof DATA_CATEGORIES[number];

export interface UninstallOptions {
  dryRun: boolean; yes: boolean; includeData: string[]; json: boolean;
  /** Internal: the interactive menu was already answered; do not show it again. */
  menuAnswered?: boolean;
}
interface Action { path: string; type: "delete" | "section" | "hook"; reason: string; }
interface Kept { path: string; reason: string; }

const MD_ROOTS = ["AGENTS.md", "CLAUDE.md", "GEMINI.md", ".github/copilot-instructions.md"];
const DATA_EXTENSIONS = new Set([".md", ".yaml", ".yml", ".json", ".jsonl", ".txt", ".patch", ".html"]);

function isRegularFile(root: string, rel: string): boolean {
  const stat = fs.lstatSync(path.join(root, rel), { throwIfNoEntry: false });
  return Boolean(stat && stat.isFile() && !stat.isSymbolicLink());
}
function walkFiles(root: string, rel: string, out: string[] = []): string[] {
  const abs = path.join(root, rel);
  const stat = fs.lstatSync(abs, { throwIfNoEntry: false });
  if (!stat || stat.isSymbolicLink() || !stat.isDirectory()) return out;
  for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
    const child = `${rel}/${entry.name}`;
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) walkFiles(root, child, out); else if (entry.isFile()) out.push(child);
  }
  return out;
}

/**
 * After a framework-only uninstall the runtime manifest is gone, but project data may remain.
 * A directory name alone never proves ownership (`.cache-local` is not Poimen's). A namespace counts
 * only when a retained file positively identifies it as Poimen's:
 *  - `.<ns>-project/project.yaml` that is a Poimen project configuration for that same namespace, or
 *  - a Poimen-managed section for that namespace in `.gitignore`.
 * Returns undefined when nothing proves exactly one namespace.
 */
function provesPoimenNamespace(root: string, id: string): boolean {
  const ns = buildNamespaceContext(id);
  const configFile = path.join(root, projectPath(ns, "project.yaml"));
  const stat = fs.lstatSync(configFile, { throwIfNoEntry: false });
  if (stat?.isFile()) {
    try {
      const doc = readBoundedYaml(configFile) as Record<string, any> | undefined;
      if (doc && doc.schema_version === 1 && doc.poimen && typeof doc.poimen === "object" && doc.namespace?.id === id) return true;
    } catch { /* unreadable configuration proves nothing */ }
  }
  const ignore = readTextIfExists(path.join(root, ".gitignore"));
  return ignore !== undefined && findSection(ignore, hashManagedMarkers(ns)).kind === "present";
}
function discoverRetainedNamespace(root: string): NamespaceContext | undefined {
  const ids = new Set<string>();
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const match = entry.isDirectory() && !entry.isSymbolicLink() ? /^\.([a-z][a-z0-9-]{1,31})-(project|local)$/.exec(entry.name) : null;
    if (match && provesPoimenNamespace(root, match[1]!)) ids.add(match[1]!);
  }
  if (ids.size > 1) throw new CliError(`More than one Poimen data directory was found (${[...ids].sort().join(", ")}); remove the data you do not need by hand or use the right namespace.`);
  return ids.size === 1 ? buildNamespaceContext([...ids][0]!) : undefined;
}

/**
 * In a workspace member, knowledge lives in the repository's own `knowledge/`, next to the user's documents.
 * Only files Poimen demonstrably wrote are removable: migrated copies under `adopted/`, and documents with
 * Poimen's structured knowledge frontmatter (`repo_id` plus `layout` or `scan_mode`).
 */
function isPoimenKnowledgeFile(root: string, rel: string, knowledgeRoot: string): boolean {
  if (rel.startsWith(`${knowledgeRoot}/adopted/`)) return true;
  const text = readTextIfExists(path.join(root, rel));
  if (text === undefined || !text.startsWith("---\n")) return false;
  const end = text.indexOf("\n---\n", 4);
  if (end === -1) return false;
  try {
    const meta = parseYaml(text.slice(4, end)) as Record<string, unknown> | null;
    return Boolean(meta && typeof meta === "object" && typeof meta.repo_id === "string" && (meta.layout !== undefined || meta.scan_mode !== undefined));
  } catch { return false; }
}

/** Remove only exact Poimen registrations. A shared group may contain user commands. */
function withoutPoimenHook(file: string, text: string): { remaining: string | null } | undefined {
  let parsed: any;
  try { parsed = JSON.parse(text); } catch { return undefined; }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return undefined;
  let changed = removeIterateEntries(file, parsed);
  const list = parsed.hooks?.PostToolUse;
  if (file === ".claude/settings.json" && Array.isArray(list)) {
    const entry = JSON.stringify(POIMEN_SUMMARY_HOOK_ENTRY);
    const next = list.filter((item: unknown) => JSON.stringify(item) !== entry);
    if (next.length !== list.length) {
      changed = true;
      if (next.length) parsed.hooks.PostToolUse = next; else delete parsed.hooks.PostToolUse;
      if (!Object.keys(parsed.hooks).length) delete parsed.hooks;
      if (Array.isArray(parsed.permissions?.deny) && !parsed.permissions.deny.length && Object.keys(parsed.permissions).length === 1) delete parsed.permissions;
    }
  }
  if (!changed) return undefined;
  return { remaining: Object.keys(parsed).length ? `${JSON.stringify(parsed, null, 2)}\n` : null };
}

/** The two menu prompts, injectable so the interactive flow can be tested without a terminal. */
export interface UninstallPrompts {
  select(config: { message: string; choices: Array<{ name: string; value: string }> }): Promise<string>;
  checkbox(config: { message: string; choices: Array<{ name: string; value: string }> }): Promise<string[]>;
}

export async function runUninstallCommand(cwd: string, options: UninstallOptions, deps: Pick<Deps, "out" | "err" | "isInteractive" | "confirm" | "now" | "probeVersion"> & { prompts?: UninstallPrompts }): Promise<number> {
  const root = path.resolve(cwd);
  const discovery = discoverNamespace(root);
  if (discovery.status === "conflict") throw new CliError(discovery.reason);
  const categories = [...new Set(options.includeData.map((value) => value.trim()).filter(Boolean))];
  for (const category of categories) if (!(DATA_CATEGORIES as readonly string[]).includes(category)) throw new CliError(`Unknown --include-data "${category}". Choose from: ${DATA_CATEGORIES.join(", ")}.`);
  // Data-only mode: the framework was already removed (no runtime manifest) but project data was kept.
  const retained = discovery.status !== "configured" && categories.length ? discoverRetainedNamespace(root) : undefined;
  if (discovery.status !== "configured" && !retained) {
    deps.out(options.json ? JSON.stringify({ uninstalled: false, reason: "not-configured" }) : "Poimen is not installed in this repository. Nothing to uninstall.");
    return 0;
  }
  const dataOnly = discovery.status !== "configured";
  const ns = discovery.status === "configured" ? discovery.ns : retained!;
  const role = discovery.status === "configured" ? knowledgeRoleOf(discovery.manifest.identity) : "standalone";
  const rootReal = fs.realpathSync(root);

  const actions: Action[] = []; const kept: Kept[] = [];
  const consider = (rel: string, type: Action["type"], reason: string) => actions.push({ path: rel, type, reason });
  const safe = (rel: string): boolean => { try { assertNoSymlinkEscape(rootReal, path.join(rootReal, rel), rel); return true; } catch { return false; } };

  const safeSettings = (rel: string) => safe(rel)
    && !fs.lstatSync(path.join(root, path.dirname(rel)), { throwIfNoEntry: false })?.isSymbolicLink()
    && isRegularFile(root, rel);

  // 1. Generated files that still match the ledger.
  const ledger: LedgerState = dataOnly ? { status: "absent", files: {} } : readLedger(root, ns);
  if (ledger.status === "invalid") throw new CliError(`The generation ledger is unreadable (${ledger.reason}). Nothing was removed; repair it with "poimen upgrade" first.`);
  for (const [rel, entry] of Object.entries(ledger.files)) {
    if (!isRegularFile(root, rel) || !safe(rel)) { if (fs.existsSync(path.join(root, rel))) kept.push({ path: rel, reason: "not a regular in-repo file" }); continue; }
    const text = readTextIfExists(path.join(root, rel));
    if (text !== undefined && contentHash(text) === entry.baseline_sha256) consider(rel, "delete", `generated by Poimen (${entry.owner}), unmodified`);
    else kept.push({ path: rel, reason: "differs from the generated baseline" });
  }

  // 2. Runtime snapshot files that still match a fresh render.
  const quiet = { out: () => {}, err: () => {}, isInteractive: () => false, confirm: async () => false, now: deps.now, probeVersion: deps.probeVersion } as unknown as Deps;
  const agents = dataOnly ? [] : Object.entries<any>(readBoundedYaml(path.join(root, projectPath(ns, "project.yaml")))?.ai_agents ?? {}).filter(([, v]) => v?.enabled).map(([id]) => id);
  const runtimeDir = runtimePath(ns);
  const manifestRel = runtimePath(ns, "manifest.yaml");
  if (agents.length) {
    const prepared = prepareConfigurationCommand(root, { agents, dryRun: true, yes: false }, quiet);
    if (!prepared) throw new CliError("Could not verify which runtime files are Poimen-owned. Nothing was removed; run `poimen config validate` to see why.");
    for (const entry of prepared.plan.entries) {
      if (!entry.path.startsWith(`${runtimeDir}/`) || entry.path === manifestRel || entry.path === runtimePath(ns, LEDGER_FILE)) continue;
      if (!fs.existsSync(path.join(root, entry.path))) continue;
      if (entry.action === "NO_CHANGE" && isRegularFile(root, entry.path) && safe(entry.path)) consider(entry.path, "delete", "runtime file, unmodified");
      else kept.push({ path: entry.path, reason: "modified or not verifiably Poimen-owned" });
    }
  } else if (!dataOnly) kept.push({ path: runtimeDir, reason: "no enabled agents recorded, so runtime files cannot be verified; left in place" });
  for (const rel of dataOnly ? [] : walkFiles(root, runtimePath(ns, BASELINE_DIR))) {
    const text = readTextIfExists(path.join(root, rel));
    if (/\/[0-9a-f]{64}\.baseline$/.test(rel) && text !== undefined && contentHash(text) === path.basename(rel, ".baseline")) consider(rel, "delete", "stored baseline for the generation ledger");
    else kept.push({ path: rel, reason: "not a verified Poimen baseline" });
  }

  // 4. Explicitly selected project data (individual regular files only).
  const dataRoots: Record<DataCategory, string[]> = {
    knowledge: [knowledgeRootRelative(role, ns.projectDir) ?? projectPath(ns, "knowledge"), projectPath(ns, "knowledge-adoption")],
    tasks: [projectPath(ns, "tasks"), localPath(ns, "tasks")],
    configuration: [],
    "local-state": [localPath(ns)],
  };
  const dataActions: Action[] = [];
  const memberKnowledgeRoot = role === "member" ? knowledgeRootRelative(role, ns.projectDir) : null;
  const addData = (rel: string, category?: DataCategory) => {
    if (category === "knowledge" && memberKnowledgeRoot && rel.startsWith(`${memberKnowledgeRoot}/`) && !isPoimenKnowledgeFile(root, rel, memberKnowledgeRoot)) { kept.push({ path: rel, reason: "not verifiably Poimen-owned; this repository's knowledge/ may hold your own documents" }); return; }
    if (rel.split("/").includes("skills")) { kept.push({ path: rel, reason: "custom skill; always preserved" }); return; }
    if (!DATA_EXTENSIONS.has(path.extname(rel)) || !safe(rel)) { kept.push({ path: rel, reason: "not a recognized Poimen data file" }); return; }
    dataActions.push({ path: rel, type: "delete", reason: "selected project data" });
  };
  for (const category of categories as DataCategory[]) {
    if (category === "configuration") { for (const rel of [projectPath(ns, "project.yaml"), projectPath(ns, "guardrails.md")]) if (isRegularFile(root, rel)) addData(rel); continue; }
    for (const base of dataRoots[category]) for (const rel of walkFiles(root, base)) if (category !== "local-state" || !rel.startsWith(`${localPath(ns, "tasks")}/`)) addData(rel, category);
  }
  const unselected = DATA_CATEGORIES.filter((c) => !categories.includes(c) && dataRoots[c].concat(c === "configuration" ? [projectPath(ns, "project.yaml")] : []).some((rel) => fs.existsSync(path.join(root, rel))));

  // 3. Managed sections inside shared files, and Poimen's own hook in Claude's settings.
  //    Decided after the data selection so the machine-local ignore rules stay while anything local remains.
  const deletedPaths = new Set(dataActions.map((a) => a.path));
  const ignoreActions: Action[] = [];
  const keepIgnoreReason = "keeps ignoring machine-local state that remains";
  function hasLocalState(rel: string, planned?: ReadonlySet<string>): boolean {
    const abs = path.join(root, rel);
    const stat = fs.lstatSync(abs, { throwIfNoEntry: false });
    if (!stat) return false;
    if (!stat.isDirectory()) return !stat.isFile() || !planned?.has(rel);
    return fs.readdirSync(abs).some(name => hasLocalState(`${rel}/${name}`, planned));
  }
  const sectionFiles: Array<[string, { start: string; end: string }]> = dataOnly ? [[".gitignore", hashManagedMarkers(ns)]] : [...MD_ROOTS.map((f) => [f, managedMarkers(ns)] as [string, { start: string; end: string }]), [".gitignore", hashManagedMarkers(ns)]];
  for (const [rel, markers] of sectionFiles) {
    const text = readTextIfExists(path.join(root, rel));
    if (text === undefined) continue;
    const state = findSection(text, markers);
    if (rel === ".gitignore" && state.kind === "present") {
      if (hasLocalState(localPath(ns), deletedPaths)) kept.push({ path: rel, reason: keepIgnoreReason });
      else ignoreActions.push({ path: rel, type: "section", reason: "remove only the Poimen-managed section; your content is kept" });
    } else if (state.kind === "malformed") kept.push({ path: rel, reason: `managed markers are malformed (${state.reason}); left untouched` });
    else if (state.kind === "present") consider(rel, "section", "remove only the Poimen-managed section; your content is kept");
  }
  for (const rel of dataOnly ? [] : [".claude/settings.json", ".gemini/settings.json", ".codex/hooks.json", ".agents/mcp_config.json"]) {
    if (!safeSettings(rel)) continue;
    const text = readTextIfExists(path.join(root, rel));
    if (text === undefined) continue;
    if (withoutPoimenHook(rel, text)) consider(rel, "hook", "remove only Poimen's own hook; your settings are kept");
    else kept.push({ path: rel, reason: "shared agent settings; may contain your own configuration" });
  }

  // These are part of the same preview. Remove the manifest last for repeatable recovery.
  const metadata: Action[] = [];
  const ledgerRel = runtimePath(ns, LEDGER_FILE);
  const runtimeRetained = () => kept.some(k => k.path.startsWith(`${runtimeDir}/`) || k.path === runtimeDir);
  if (!dataOnly && (agents.length || ledger.status === "valid") && isRegularFile(root, ledgerRel)) {
    metadata.push({ path: ledgerRel, type: "delete", reason: "generation ledger" });
  }
  if (!dataOnly && !runtimeRetained() && isRegularFile(root, manifestRel)) {
    metadata.push({ path: manifestRel, type: "delete", reason: "runtime manifest" });
  }
  const selectedAll = [...actions, ...dataActions, ...metadata, ...ignoreActions];
  const fingerprint = (rel: string) => safe(rel) && isRegularFile(root, rel)
    ? createHash("sha256").update(fs.readFileSync(path.join(root, rel))).digest("hex") : undefined;
  const preview = new Map(selectedAll.map(a => [a.path, fingerprint(a.path)]));
  const summary = { removals: selectedAll.filter((a) => a.type === "delete").map((a) => a.path), sections: selectedAll.filter((a) => a.type === "section" || a.type === "hook").map((a) => a.path), preserved: kept, preserved_project_data: unselected, dry_run: options.dryRun };
  const describe = (): string[] => [
    `Uninstall preview for namespace "${ns.id}":`,
    `  Remove ${summary.removals.length - dataActions.length} framework file(s) and update ${summary.sections.length} shared file(s).`,
    ...selectedAll.map(a => `    ${a.type === "delete" ? "remove" : "update"} ${a.path} — ${a.reason}`),
    ...(dataActions.length ? [`  Also remove ${dataActions.length} project data file(s): ${categories.join(", ")}.`] : []),
    `  Keep ${kept.length} modified or shared file(s)${unselected.length ? `; project data kept: ${unselected.join(", ")}` : ""}.`,
    "  Never touched: source code, Git branches and worktrees, custom skills, your documentation, other namespaces.",
    ...kept.map((k) => `    kept ${k.path} — ${k.reason}`),
  ];

  if (options.dryRun) { deps.out(options.json ? JSON.stringify(summary, null, 2) : [...describe(), "Dry run: no files were changed."].join("\n")); return 0; }

  let go = options.yes;
  if (!go) {
    if (!deps.isInteractive()) throw new CliError("Uninstall changes files. Re-run with --yes to confirm (add --include-data <category> to remove project data), or --dry-run to preview.");
    deps.out(describe().join("\n"));
    if (options.menuAnswered) {
      // The choice was already made: show the combined plan above and confirm it once.
      go = await deps.confirm(`${dataActions.length ? "Remove the framework files and the selected project data listed above? [y/N]" : "Remove the framework files listed above? [y/N]"}`);
      if (!go) { deps.out("Cancelled. Nothing was changed."); return 0; }
    } else {
      deps.out("\n1) Uninstall framework only (recommended)\n2) Uninstall framework and selected Poimen project data\n3) Cancel");
      const { select, checkbox } = deps.prompts ?? await import("@inquirer/prompts") as unknown as UninstallPrompts;
      const choice = await select({ message: "What should be removed?", choices: [{ name: "Framework only (recommended)", value: "framework" }, { name: "Framework and selected project data", value: "data" }, { name: "Cancel", value: "cancel" }] });
      if (choice === "cancel") { deps.out("Cancelled. Nothing was changed."); return 0; }
      if (choice === "data") {
        const picked = await checkbox({ message: "Select project data to remove permanently", choices: DATA_CATEGORIES.map((c) => ({ name: c, value: c })) });
        if (!picked.length) { deps.out("No project data selected. Cancelled; nothing was changed."); return 0; }
        return runUninstallCommand(cwd, { ...options, includeData: picked, menuAnswered: true }, deps);
      }
      // "Framework only" must never remove project data, even if --include-data was also given.
      return runUninstallCommand(cwd, { ...options, includeData: [], menuAnswered: true }, deps);
    }
  } else if (dataActions.length && !options.json) {
    deps.out(`Removing selected project data (${categories.join(", ")}) as requested with --include-data.`);
  }

  let removed = 0;
  const removeFile = (rel: string) => { try { fs.unlinkSync(path.join(root, rel)); removed += 1; } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; } };
  const skipped = new Set<string>();
  for (const action of selectedAll) {
    const expected = preview.get(action.path);
    const keepManifest = action.path === manifestRel && runtimeRetained();
    const generated = ledger.files[action.path];
    if (keepManifest || !expected || fingerprint(action.path) !== expected
      || (generated && contentHash(fs.readFileSync(path.join(root, action.path), "utf8")) !== generated.baseline_sha256)) {
      skipped.add(action.path);
      kept.push({ path: action.path, reason: keepManifest ? "runtime files remain" : "changed or unavailable since preview" });
      continue;
    }
    if (action.type === "delete") { if (isRegularFile(root, action.path)) removeFile(action.path); continue; }
    if (action.type === "hook") {
      if (!safeSettings(action.path)) continue;
      const current = readTextIfExists(path.join(root, action.path)); const change = current === undefined ? undefined : withoutPoimenHook(action.path, current);
      if (!change) continue;
      if (change.remaining === null) removeFile(action.path); else { applyStaged(root, [{ relPath: action.path, content: change.remaining }]); removed += 1; }
      continue;
    }
    const rel = action.path; const text = readTextIfExists(path.join(root, rel)); if (text === undefined) continue;
    const markers = rel === ".gitignore" ? hashManagedMarkers(ns) : managedMarkers(ns);
    const state = findSection(text, markers); if (state.kind !== "present") continue;
    const remaining = (state.before.replace(/\n+$/, "\n") + state.after.replace(/^\n+/, "")).replace(/^\n+$/, "");
    // A selected file may have changed, or a new file may have arrived during confirmation.
    if (rel === ".gitignore" && hasLocalState(localPath(ns))) {
      skipped.add(rel);
      kept.push({ path: rel, reason: keepIgnoreReason });
      continue;
    }
    if (remaining.trim() === "") removeFile(rel); else { applyStaged(root, [{ relPath: rel, content: remaining }]); removed += 1; }
  }
  summary.removals = summary.removals.filter(rel => !skipped.has(rel));
  summary.sections = summary.sections.filter(rel => !skipped.has(rel));
  // Remove only directories this run emptied.
  const dirs = new Set<string>();
  for (const a of selectedAll) { if (skipped.has(a.path)) continue; let d = path.posix.dirname(a.path); while (d && d !== "." && d !== "/") { dirs.add(d); d = path.posix.dirname(d); } }
  for (const dir of [...dirs].sort((a, b) => b.length - a.length)) { try { if (!fs.readdirSync(path.join(root, dir)).length) fs.rmdirSync(path.join(root, dir)); } catch { /* not empty, missing or not ours */ } }

  deps.out(options.json ? JSON.stringify({ ...summary, removed }, null, 2) : [`Removed ${removed} file(s) or sections.`, ...describe().filter((l) => l.startsWith("  Keep") || l.startsWith("    kept ") || l.includes("Never touched")), "Run `poimen uninstall` again at any time; it is safe to repeat."].join("\n"));
  return 0;
}
