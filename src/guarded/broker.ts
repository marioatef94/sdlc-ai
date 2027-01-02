import { randomBytes } from "node:crypto";
import { CliError } from "../types/index.js";
import { sha256 } from "../utils/hashing.js";
import { authority, guardPath, parseChanges, requireClient, type Installation } from "./policy.js";
import { installation } from "./local.js";
import { runSession, readSessionChanges, readBaseFile } from "./session.js";
import type { SessionStatus } from "./session-types.js";
import { listBasePaths } from "./publication.js";

export interface Binding { session: string; owner: string; generation: number }
export interface ToolCall { action: string; paths?: string[]; changes?: unknown; receipt?: string; label?: string }

export function withinScope(status: SessionStatus, file: string): boolean {
  return status.scope.some(p => p === "." || file === p || file.startsWith(p + "/"));
}

export function createBroker(root: string, binding: Binding, editable: boolean, verify?: (location: Installation) => void) {
  const initial = installation(root);
  const issued = authority(initial).policyRevision;
  const grants = new Map<string, { paths: string[]; checkpoint: string; revision: number }>();
  return (input: ToolCall): unknown => {
    const location = installation(root);
    if (initial.project !== location.project) throw new CliError("Project identity changed.");
    requireClient(location, binding.owner);
    verify?.(location);
    const files = input.paths ?? [];
    if (!Array.isArray(files) || files.length > 32 || files.some(p => typeof p !== "string")) throw new CliError("Expected up to 32 paths.");
    for (const file of files) guardPath(location, file);
    const policy = authority(location, files);
    if (policy.policyRevision !== issued) throw new CliError("Policy changed. Review the session and relaunch.");
    const options = { ...binding, role: "agent" as const, policyRevision: issued, validate: policy.validate };
    const { storage } = location;
    const status = runSession(root, storage, "status", options).status!;
    if (status.phase !== "active" || status.policyRevision !== issued) throw new CliError("Session needs an authorized resume.");
    if (input.action === "check") return;
    const allowed = (file: string) => {
      if (!withinScope(status, file)) throw new CliError("Outside the authorized session scope.");
      guardPath(location, file);
    };
    if (input.action === "propose") {
      if (!editable) throw new CliError("This turn is read-only.");
      const grant = grants.get(input.receipt ?? "");
      grants.delete(input.receipt ?? "");
      if (!grant || grant.revision !== status.revision || grant.checkpoint !== status.checkpoint) {
        throw new CliError("Read the current files and policy again before proposing changes.");
      }
      const changes = parseChanges(input.changes);
      for (const change of changes) {
        allowed(change.path);
        if (!grant.paths.includes(change.path)) throw new CliError("Review all target paths first.");
        for (const dep of change.dependsOn ?? []) allowed(dep);
      }
      if (input.label !== undefined && typeof input.label !== "string") throw new CliError("Invalid label.");
      const updated = runSession(root, storage, "write", {
        ...options, changes, checkPolicy() {
          const fresh = installation(root);
          if (initial.project !== fresh.project || authority(fresh, files).policyRevision !== issued) throw new CliError("Policy changed during proposal.");
          verify?.(fresh);
        }, label: input.label, expectedCheckpoint: grant.checkpoint,
      }).status!;
      grants.clear();
      return { checkpoint: updated.checkpoint, pending: updated.pending, destination: "private draft" };
    }
    const changes = readSessionChanges(root, storage, { ...options, expectedCheckpoint: status.checkpoint });
    if (input.action === "index") {
      const names = new Set(listBasePaths(root, status.base));
      for (const c of changes) c.content === null ? names.delete(c.path) : names.add(c.path);
      const paths = [...names].filter(file => {
        try { allowed(file); return true; } catch { return false; }
      });
      return { paths: paths.slice(0, 2000), omitted: Math.max(0, paths.length - 2000), checkpoint: status.checkpoint };
    }
    if (input.action !== "read" || !files.length) throw new CliError("Choose index, read or propose.");
    const contents = files.map(file => {
      allowed(file);
      const change = changes.find(c => c.path === file);
      const content = change ? change.content : readBaseFile(root, status.base, file);
      policy.validate(file, content);
      return { path: file, content, source: change ? "session" : "baseline" };
    });
    const receipt = randomBytes(24).toString("hex");
    const context = { ...policy.context };
    if (changes.length) {
      context.knowledge = [];
      context.warnings = [...context.warnings, "Shared descriptions may be obsolete. Verify against current session files."];
    }
    const result = { context, contents, checkpoint: status.checkpoint, receipt: editable ? receipt : undefined,
      omittedFacts: Math.max(0, changes.length - 64), draftFacts: changes.slice(0, 64).map(c => ({ path: c.path, revision: c.content === null ? null : sha256(c.content),
        declarations: c.content?.match(/^(?:export (?:default )?(?:async )?(?:class|function|const|interface|type)|class|def|func|fn) [a-zA-Z0-9_$]+/gm)?.slice(0, 16).map(s => s.slice(0, 128)) ?? [] })) };
    if (Buffer.byteLength(JSON.stringify(result)) > 3 * 1024 * 1024) throw new CliError("Narrow the read request.");
    if (grants.size >= 32) grants.clear();
    if (editable) grants.set(receipt, { paths: [...files], checkpoint: status.checkpoint, revision: status.revision });
    return result;
  };
}
