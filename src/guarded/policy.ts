import { assertRepoId } from "../config/scope.js";
import { resolveManagedPath } from "../utils/filesystem.js";
import { readBoundedYaml } from "../utils/yaml-files.js";
import { loadFrameworkAssets } from "../framework/asset-context.js";
import { loadGuardrailCatalog } from "../guardrails/catalog.js";
import { iterateContext } from "../iterate/context.js";
import { checkedPath } from "../iterate/tools.js";
import { sha256 } from "../utils/hashing.js";
import { CliError } from "../types/index.js";
import { POIMEN_VERSION } from "../version.js";
import { clientId, installation } from "./local.js";
import { checkPath } from "./publication.js";
import type { SessionChange } from "./session-types.js";

export type Installation = ReturnType<typeof installation>;
export const writeWorkflows = ["iterate", "implementation", "testing", "standalone-test", "goal"] as const;

export function configuredProject(location: Installation) {
  const project = readBoundedYaml(resolveManagedPath(location.root, location.ns.projectDir + "/project.yaml"));
  const runtime = readBoundedYaml(resolveManagedPath(location.root, location.ns.runtimeDir + "/manifest.yaml"));
  const repo = runtime.identity?.repo?.id;
  if (typeof repo !== "string" || project.repo?.id !== repo || runtime.namespace?.id !== location.ns.id) {
    throw new CliError("Project repository identity does not match the runtime manifest.");
  }
  assertRepoId(repo);
  return { project, repo };
}

export function guardContext(location: Installation, paths: string[], topics: string[]) {
  if (location.configured) {
    configuredProject(location);
    return iterateContext(location.root, location.ns, paths, topics, true);
  }
  const catalog = loadGuardrailCatalog(loadFrameworkAssets());
  return {
    revision: catalog.catalogHash, knowledge: [], profiles: [], project: "",
    approval: "not-approved", omittedDocuments: 0,
    warnings: ["No project index. Use bundled rules and verify facts against scoped source."],
    rules: [...catalog.rules.values()].map(rule => rule.id + " " + rule.rule.trim()),
  };
}

export function guardPath(location: Installation, file: string) {
  checkPath(file);
  if (file !== file.normalize("NFC") || file.length > 768 ||
    file.split("/").some(component =>
      component.startsWith(".") || /^(?:node_modules|vendor|dist|credentials(?:\..*)?|secrets?(?:\..*)?|id_[^/]+|(?:agents|claude|gemini)\.md|con|nul|prn|aux|com[0-9]|lpt[0-9])$/i.test(component)) ||
    /\.(?:pem|p12|key|pfx|jks|keystore|env|sqlite|db)$/i.test(file) ||
    checkedPath(location.root, location.ns, file) !== file) throw new CliError("Protected or unsafe Guarded path.");
}

export function requireClient(location: Installation, owner: string | undefined) {
  const id = clientId(owner);
  if (!location.install.agents.includes(id)) throw new CliError("Agent is not enabled for this local installation.");
  return id;
}

export function authority(location: Installation, scope: string[] = [], topics: string[] = []) {
  if (location.install.version !== POIMEN_VERSION) throw new CliError("Review poimen upgrade --local before continuing.");
  const context = guardContext(location, scope, topics);
  const policyRevision = sha256(JSON.stringify([location.install, context.revision, context.approval]));
  function validate(file: string, content: string | null) {
    guardPath(location, file);
    if (content !== null && (typeof content !== "string" || Buffer.byteLength(content) > 256 * 1024 ||
      /[\x00]|-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|\b(?:ghp_|github_pat_|sk-live-|AKIA)[A-Za-z0-9_-]{16,}/.test(content))) {
      throw new CliError("Propose bounded text only. Remove binary data and credentials.");
    }
  }
  return { context, policyRevision, validate };
}

export function parseChanges(value: unknown): SessionChange[] {
  if (!Array.isArray(value) || !value.length || value.length > 64) throw new CliError("Supply 1–64 text changes.");
  return value.map(change => {
    if (!change || typeof change !== "object" || Array.isArray(change) ||
      Object.keys(change).some(k => !["path", "content", "dependsOn"].includes(k)) ||
      typeof change.path !== "string" || !(change.content === null || typeof change.content === "string") ||
      (change.dependsOn !== undefined && (!Array.isArray(change.dependsOn) || change.dependsOn.length > 64 ||
        change.dependsOn.some((p: unknown) => typeof p !== "string")))) throw new CliError("Invalid text change.");
    return { path: change.path, content: change.content, dependsOn: change.dependsOn };
  });
}
