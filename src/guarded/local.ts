import * as fs from "node:fs";
import * as path from "node:path";
import { randomBytes } from "node:crypto";
import { resolvePoimenHome } from "../framework/global-home.js";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { buildNamespaceContext } from "../framework/namespace.js";
import { CliError } from "../types/index.js";
import { sha256 } from "../utils/hashing.js";
import { readBoundedText } from "../utils/filesystem.js";
import { POIMEN_VERSION } from "../version.js";
import { repositoryDirectory } from "./publication.js";

export const clients = ["codex", "claude-code", "gemini-cli"] as const;
export type Client = typeof clients[number];
export function clientId(value: unknown): Client {
  const client = clients.find(id => id === value);
  if (!client) throw new CliError("Choose codex, claude-code or gemini-cli.");
  return client;
}

interface LocalInstall {
  schema: 1;
  version: string;
  project: string;
  namespace: string;
  configured: boolean;
  agents: Client[];
}

export function projectIdentity(cwd: string) {
  let root = fs.realpathSync.native(cwd);
  while (!fs.existsSync(path.join(root, ".git"))) {
    if (path.dirname(root) === root) throw new CliError("Run inside the intended Git repository.");
    root = path.dirname(root);
  }
  const gitDir = repositoryDirectory(root);
  const stat = fs.statSync(gitDir, { bigint: true });
  const project = sha256(JSON.stringify([root, gitDir, String(stat.dev), String(stat.ino)]));
  const home = resolvePoimenHome();
  const storage = path.join(home, "guarded", project);
  // Resolve existing ancestors before creating anything, including an overridden POIMEN_HOME.
  let ancestor = storage;
  while (!fs.existsSync(ancestor)) ancestor = path.dirname(ancestor);
  const destination = path.resolve(fs.realpathSync.native(ancestor), path.relative(ancestor, storage));
  const relative = path.relative(root, destination);
  if (!relative || (!path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(".." + path.sep))) {
    throw new CliError("POIMEN_HOME must be outside the project.");
  }
  return { root, project, storage, file: path.join(storage, "install.json") };
}

export type Project = ReturnType<typeof projectIdentity>;

function checkDirectory(directory: string, create: boolean) {
  if (create) {
    try { fs.mkdirSync(directory, { mode: 0o700 }); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
  }
  const stat = fs.lstatSync(directory, { throwIfNoEntry: false });
  if (!stat) return;
  if (!stat.isDirectory() || stat.isSymbolicLink() || (process.getuid && (stat.uid !== process.getuid() || (stat.mode & 0o077)))) {
    throw new CliError("Guarded state must use a private, user-owned directory outside the checkout.");
  }
}

function load(project: Project): LocalInstall | undefined {
  checkDirectory(path.dirname(project.storage), false);
  checkDirectory(project.storage, false);
  if (!fs.lstatSync(project.file, { throwIfNoEntry: false })) return;
  const install = JSON.parse(readBoundedText(project.file, 8192, "Local installation", { noFollow: true })) as LocalInstall;
  if (install.schema !== 1 || install.project !== project.project || !Array.isArray(install.agents)
    || !install.agents.length || install.agents.some(agent => !clients.includes(agent))) {
    throw new CliError("Invalid local installation. Preserve the existing state and repair the installation.");
  }
  return install;
}

export function installation(cwd: string) {
  const project = projectIdentity(cwd);
  const install = load(project);
  if (!install) throw new CliError("Run poimen setup --local from the intended repository first.");
  const discovery = discoverNamespace(project.root);
  if (discovery.status === "conflict") throw new CliError(discovery.reason);
  const configured = discovery.status === "configured";
  const ns = configured ? discovery.ns : buildNamespaceContext("poimen");
  if (install.namespace !== ns.id || install.configured !== configured) throw new CliError("Project configuration changed. Review poimen upgrade --local --dry-run.");
  return { ...project, install, ns, configured };
}

export function localSetup(cwd: string, options: { agent?: string[]; dryRun?: boolean }, upgrade = false) {
  const project = projectIdentity(cwd);
  const old = load(project);
  if (upgrade && !old) throw new CliError("No local installation. Use poimen setup --local.");
  const discovery = discoverNamespace(project.root);
  if (discovery.status === "conflict") throw new CliError(discovery.reason);
  const configured = discovery.status === "configured";
  if (old?.configured && !configured) throw new CliError("Restore the configured project before upgrading. Local setup cannot remove project rules.");
  const agents = options.agent?.length ? [...new Set(options.agent.map(clientId))] : old?.agents ?? [...clients];
  const next: LocalInstall = {
    schema: 1, version: POIMEN_VERSION, project: project.project,
    namespace: configured ? discovery.ns.id : "poimen", configured, agents,
  };
  const changed = JSON.stringify(old) !== JSON.stringify(next);
  if (changed && !options.dryRun) {
    const parent = path.dirname(project.storage);
    fs.mkdirSync(path.dirname(parent), { recursive: true, mode: 0o700 });
    checkDirectory(parent, true);
    checkDirectory(project.storage, true);
    const temp = project.file + "." + randomBytes(12).toString("hex");
    try {
      fs.writeFileSync(temp, JSON.stringify(next) + "\n", { mode: 0o600, flag: "wx" });
      fs.renameSync(temp, project.file);
    } finally { fs.rmSync(temp, { force: true }); }
  }
  return { changed, dryRun: Boolean(options.dryRun), root: project.root, ...next,
    agentConfiguration: "Private launch profiles only. Existing project and personal settings are unchanged.",
    next: "poimen iterate start --agent " + agents[0] + ' --scope src --intent "Describe the change"' };
}
