import { randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import {
  checkAliases, checkParents, checkPath, createReviewRef, defaultRef, prepareCommit,
  publishedTip, readBaseFile, sameEntry, tip,
} from "./publication.js";
import { digest, transaction, type RecordState, type Store } from "./session-store.js";
import type { SessionAction, SessionChange, SessionOptions, SessionResult, SessionStatus } from "./session-types.js";

export type * from "./session-types.js";
export { readBaseFile } from "./publication.js";

function required(value: string | undefined, field: string): string {
  if (!value?.trim()) throw new Error("Missing " + field + ".");
  return value;
}

function current(s: RecordState) {
  return s.history.at(-1)!;
}

function policyRevision(s: RecordState) {
  return s.policyRevision ?? current(s).policyRevision;
}

function mapFiles(files: SessionChange[]) {
  return new Map(files.map(file => [file.path, file]));
}

function accepted(s: RecordState) {
  return mapFiles(s.milestones.flatMap(m => m.changes));
}

function pending(s: RecordState): SessionChange[] {
  const prior = accepted(s);
  return current(s).files.filter(file => prior.get(file.path)?.content !== file.content);
}

function status(s: RecordState): SessionStatus {
  return {
    session: s.session, generation: s.generation, revision: s.revision, owner: s.owner,
    intent: s.intent, phase: s.phase, scope: s.scope, base: s.base,
    branch: s.ref.replace(/^refs\/(heads|remotes\/origin)\//, ""), baseRef: s.ref,
    checkpoint: current(s).id, policyRevision: policyRevision(s),
    checkpoints: s.history.map(({ id, label, files }) => ({ id, label, paths: files.map(c => c.path) })),
    pending: pending(s).map(c => c.path), accepted: [...accepted(s).keys()],
    milestones: s.milestones.map(m => ({
      id: m.id, paths: m.changes.map(c => c.path),
      ...(m.published && { branch: m.published.branch, commit: m.published.commit }),
    })),
  };
}

function checkScope(s: RecordState, path: string) {
  checkPath(path);
  if (!s.scope.some(prefix => prefix === "." || path === prefix || path.startsWith(prefix + "/"))) {
    throw new Error("Path outside immutable session scope.");
  }
}

function validate(s: RecordState, options: SessionOptions, files: SessionChange[]) {
  if (files.length > 512 || Buffer.byteLength(JSON.stringify(files)) > 2 * 1024 * 1024) {
    throw new Error("Session overlay exceeds 512 paths or 2 MiB of serialized changes.");
  }
  const paths = mapFiles(files);
  for (const { path, content, dependsOn } of files) {
    checkScope(s, path);
    if (content !== null && (typeof content !== "string" || content.includes("\0") || Buffer.from(content).toString() !== content)) {
      throw new Error("Expected UTF-8 text.");
    }
    if (dependsOn?.some(p => p === path || paths.get(p)?.content == null)) {
      throw new Error("Missing proposed dependency. Keep dependent changes together.");
    }
    options.validate(path, content);
  }
}

function checkpoint(s: RecordState, options: SessionOptions, label: string, files: SessionChange[]) {
  validate(s, options, files);
  s.history.push({ id: randomUUID(), label: options.label || label, policyRevision: options.policyRevision, files });
}

function start(root: string, options: SessionOptions): RecordState {
  const ref = defaultRef(root, options.branch);
  let base;
  try { base = tip(root, ref); }
  catch { throw new Error("Select a Git base branch with an existing local commit before starting Iterate."); }
  if (!options.scope?.length || options.scope.length > 128) throw new Error("Supply a session scope of 1–128 paths.");
  if (Buffer.byteLength(options.intent ?? "") > 8192) throw new Error("Session intent exceeds 8 KiB.");
  const scope = options.scope.map(value => value.replace(/\/$/, ""));
  for (const path of scope) if (path !== ".") checkPath(path);
  const s: RecordState = {
    session: randomUUID(), owner: required(options.owner, "owner"), scope,
    generation: 1, revision: 1, phase: "active", intent: required(options.intent, "intent"),
    ref, base, history: [], milestones: [],
  };
  checkpoint(s, options, "Initial", []);
  return s;
}

function authorize(s: RecordState, options: SessionOptions, mutation: boolean) {
  if (options.role !== "host" && options.role !== "agent") throw new Error("Missing session authority.");
  if (options.role === "agent" && options.policyRevision !== policyRevision(s)) {
    throw new Error("Policy changed. Resume under the current rules.");
  }
  if ((options.role === "agent" || mutation) && options.generation !== s.generation) {
    throw new Error("Stale or missing ownership generation.");
  }
  if (options.role === "agent" && (options.owner !== s.owner || s.phase !== "active")) {
    throw new Error("Agent does not own this active session.");
  }
  if (options.expectedCheckpoint !== undefined && current(s).id !== options.expectedCheckpoint) {
    throw new Error("Checkpoint changed. Refresh before writing.");
  }
}

export function readSessionChanges(root: string, storage: string, options: SessionOptions): SessionChange[] {
  return transaction(realpathSync.native(root), storage, store => {
    const s = store.get(required(options.session, "session"));
    authorize(s, options, false);
    const files = current(s).files;
    validate(s, options, files);
    return files;
  });
}

function selection(s: RecordState, paths?: string[]) {
  const files = pending(s);
  const selected = paths ? files.filter(file => paths.includes(file.path)) : files;
  if (!selected.length || (paths && selected.length !== paths.length)) throw new Error("Select only pending paths.");
  return selected;
}

function write(root: string, s: RecordState, options: SessionOptions) {
  const files = mapFiles(current(s).files);
  const prior = accepted(s);
  const changes = options.changes;
  if (!changes?.length || mapFiles(changes).size !== changes.length) throw new Error("Expected unique proposed paths.");
  for (const { path, content } of changes) {
    checkScope(s, path);
    options.validate(path, content);
  }
  checkAliases(root, s.base, [...files.keys(), ...changes.map(c => c.path)]);
  for (const { path, content, dependsOn } of changes) {
    checkParents(root, s.base, path);
    const original = readBaseFile(root, s.base, path);
    const saved = prior.get(path);
    if (saved && content === saved.content) files.set(path, saved);
    else if (!saved && content === original) files.delete(path);
    else files.set(path, { path, content, dependsOn: dependsOn ?? files.get(path)?.dependsOn });
  }
  checkpoint(s, options, "Write", [...files.values()]);
}

function review(root: string, s: RecordState, options: SessionOptions) {
  const prior = accepted(s);
  const changes = selection(s, options.paths);
  const remaining = new Set(pending(s).filter(c => !changes.includes(c)).map(c => c.path));
  if (changes.some(c => c.dependsOn?.some(p => remaining.has(p)))) throw new Error("Include pending dependencies.");
  validate(s, options, [...mapFiles([...prior.values(), ...changes]).values()]);
  const before = changes.map(({ path }) => prior.get(path) ?? { path, content: readBaseFile(root, s.base, path) });
  const base = s.base;
  for (const file of before) options.validate(file.path, file.content);
  const approval = digest(["accept", s.session, s.generation, s.revision, current(s).id, options.policyRevision, base, before, changes]);
  return { changes, before, base, digest: approval };
}

// A separate SQLite intent and a create-only reference close the crash window
// between Git's transaction and recording its result in the session.
function reconcile(root: string, s: RecordState, store: Store) {
  for (const milestone of s.milestones) {
    const p = milestone.prepared;
    if (!p || publishedTip(root, p.branch) !== p.commit) continue;
    milestone.published = { branch: p.branch, commit: p.commit, digest: p.digest };
    delete milestone.prepared;
    s.revision++;
    store.save(s, true);
  }
}

function publication(root: string, storage: string, s: RecordState, store: Store, options: SessionOptions, publish: boolean) {
  const milestone = s.milestones.find(m => m.id === options.milestone);
  if (!milestone) throw new Error("Unknown accepted milestone.");
  if (milestone.published) {
    if (publish && milestone.published.digest === options.digest) return milestone.published;
    throw new Error("This milestone is already published.");
  }
  if (s.phase === "paused" || s.phase === "discarded") {
    throw new Error("Publication is unavailable for a " + s.phase + " session.");
  }
  if (options.policyRevision !== policyRevision(s)) throw new Error("Policy changed. Resume before publication.");
  const base = tip(root, s.ref);
  const branch = "poimen/review-" + s.session + "-" + milestone.id;
  if (publishedTip(root, branch)) throw new Error("Review branch already exists.");
  const previous = mapFiles(s.milestones.slice(0, s.milestones.indexOf(milestone)).flatMap(m => m.changes));
  const changes = milestone.changes;
  checkAliases(root, base, changes.map(c => c.path));
  validate(s, options, [...mapFiles([...previous.values(), ...changes]).values()]);
  for (const { path, content } of previous.values()) {
    if (readBaseFile(root, base, path) !== content) throw new Error("Earlier accepted work is awaiting integration on the base.");
  }
  const before = changes.map(({ path }) => {
    checkParents(root, base, path);
    if (!previous.has(path) && !sameEntry(root, s.base, base, path)) throw new Error("Base conflict. Review a new proposal.");
    return { path, content: readBaseFile(root, base, path) };
  });
  for (const file of before) options.validate(file.path, file.content);
  const approval = digest(["publish", s.session, s.generation, s.revision, options.policyRevision, base, branch, before, changes]);
  if (!publish) return { digest: approval, branch, changes, before, base };
  if (options.digest !== approval) throw new Error("Publication requires a fresh review digest.");
  const commit = prepareCommit(root, storage, base, changes, milestone.id);
  milestone.prepared = { branch, commit, digest: approval, base };
  store.save(s, true);
  store.flush();
  // The lock was released to make the intent durable. A transfer, edit or
  // competing publisher in that gap must invalidate this operation.
  const latest = store.get(s.session);
  authorize(latest, options, true);
  if (digest(latest) !== digest(s)) throw new Error("Session changed during publication.");
  validate(s, options, [...mapFiles([...previous.values(), ...changes]).values()]);
  options.checkPolicy?.();
  createReviewRef(root, s.ref, base, branch, commit);
  milestone.published = { branch, commit, digest: approval };
  delete milestone.prepared;
  s.revision++;
  store.save(s, true);
  return milestone.published;
}

export function runSession(root: string, storage: string, action: SessionAction, options: SessionOptions): SessionResult {
  root = realpathSync.native(root);
  required(options.policyRevision, "policy revision");
  if (Buffer.byteLength(options.label ?? "") > 512) throw new Error("Checkpoint label exceeds 512 bytes.");
  if (options.role !== "host" && !(options.role === "agent" &&
      ["status", "write", "checkpoint", "restore", "undo", "pause", "review"].includes(action))) {
    throw new Error("This action requires the human host.");
  }
  return transaction(root, storage, store => {
    if (action === "list") {
      return { sessions: store.all().map(s => {
        reconcile(root, s, store);
        return status(s);
      }) };
    }
    if (action === "start") {
      const s = start(root, options);
      options.checkPolicy?.();
      store.save(s);
      return { status: status(s) };
    }
    const s = store.get(required(options.session, "session"));
    authorize(s, options, action !== "review" && action !== "status");
    reconcile(root, s, store);
    if (action === "status") return { status: status(s) };
    if (action === "publish" || (action === "review" && options.milestone)) {
      const result = publication(root, storage, s, store, options, action === "publish");
      return { status: status(s), ...result };
    }
    const existing = action === "accept" && s.milestones.find(m => m.digest === options.digest);
    if (existing) {
      return { status: status(s), digest: existing.digest, milestone: existing.id };
    }
    const drift = options.policyRevision !== policyRevision(s);
    // An ended session can revalidate accepted work for publication without
    // granting any writer new access to an archived draft.
    if (s.phase === "discarded" || (s.phase === "ended" && !(action === "resume" && drift))) {
      throw new Error("Session is archived.");
    }
    if (drift && !["resume", "pause", "discard", "end"].includes(action)) {
      throw new Error("Policy changed. Resume under the current rules and request a fresh review.");
    }
    if (s.phase === "paused" && !["resume", "transfer", "discard", "end", "review"].includes(action)) {
      throw new Error("Resume the paused session before editing.");
    }
    switch (action) {
      case "resume":
      case "transfer":
        if (action === "transfer") s.owner = required(options.to, "new owner");
        else if (options.owner && options.owner !== s.owner) throw new Error("Use transfer to change the owner.");
        if (drift) {
          // Generation and revision already invalidate outstanding approvals.
          // Policy changes must not consume the recovery reserve with copies.
          validate(s, options, current(s).files);
          s.policyRevision = options.policyRevision;
        }
        if (s.phase !== "ended") s.phase = "active";
        s.generation++;
        break;
      case "pause":
        s.phase = "paused";
        s.generation++;
        break;
      case "end":
      case "discard":
        if (action === "end" && pending(s).length) throw new Error("Accept or discard pending work before ending.");
        if (action === "discard") {
          s.history.push({ id: randomUUID(), label: "Discard pending work", files: [...accepted(s).values()], policyRevision: policyRevision(s) });
        }
        // Discard removes only pending work. Archive accepted milestones as
        // an ended session so the human can still review and publish them.
        s.phase = action === "end" || s.milestones.length ? "ended" : "discarded";
        s.generation++;
        break;
      case "review":
        return { status: status(s), ...review(root, s, options) };
      case "accept": {
        if (options.milestone) throw new Error("Review pending work for acceptance.");
        const reviewed = review(root, s, options);
        if (reviewed.digest !== options.digest) throw new Error("Acceptance requires a fresh review digest.");
        // Invalidate outstanding write receipts even when the overlay bytes are unchanged.
        checkpoint(s, options, "Accepted milestone", current(s).files);
        s.milestones.push({ id: randomUUID(), changes: reviewed.changes, digest: reviewed.digest });
        break;
      }
      case "write":
        write(root, s, options);
        break;
      case "checkpoint":
        checkpoint(s, options, "Checkpoint", current(s).files);
        break;
      case "restore": {
        const snapshot = s.history.find(c => c.id === options.checkpoint);
        if (!snapshot) throw new Error("Unknown checkpoint.");
        const restored = mapFiles(snapshot.files);
        for (const { path, content } of accepted(s).values()) {
          if (restored.get(path)?.content !== content) throw new Error("Cannot restore over accepted work. Make a new proposal.");
        }
        checkpoint(s, options, "Restore " + snapshot.id, snapshot.files);
        break;
      }
      case "undo": {
        const files = mapFiles(current(s).files);
        const prior = accepted(s);
        for (const { path } of selection(s, options.paths)) {
          const saved = prior.get(path);
          if (saved) files.set(path, saved);
          else files.delete(path);
        }
        checkpoint(s, options, "Undo", [...files.values()]);
        break;
      }
      default:
        throw new Error("Unknown session action.");
    }
    s.revision++;
    options.checkPolicy?.();
    const recovery = ["pause", "resume", "end", "discard"].includes(action) ||
      (action === "undo" && pending(s).length === 0);
    store.save(s, recovery);
    return { status: status(s), ...(action === "accept" && { digest: options.digest, milestone: s.milestones.at(-1)!.id }) };
  });
}
