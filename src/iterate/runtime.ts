import { randomBytes } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { discoverNamespace } from "../framework/namespace-discovery.js";
import { CliError } from "../types/index.js";
import { sha256 } from "../utils/hashing.js";
import { readSession, saveSession, sessionFile, type Session } from "./state.js";
import type { NativeEvent } from "./tools.js";

interface HookResult { code: number; stdout?: string; stderr?: string }
interface Options {
  paths?: string[];
  topics?: string[];
  summary?: string;
  verification?: string;
  review?: string;
  knowledge?: string;
}

function project(cwd: string) {
  let root = fs.realpathSync(cwd);
  for (;;) {
    const discovery = discoverNamespace(root);
    if (discovery.status === "configured") return { root, ns: discovery.ns };
    if (discovery.status === "conflict") throw new CliError(discovery.reason);
    if (fs.existsSync(path.join(root, ".git")) || path.dirname(root) === root) return undefined;
    root = path.dirname(root);
  }
}

const migration = "Legacy Iterate hooks cannot authorize tools or shell commands. Stop here. " +
  "For changes, have the human use poimen setup --local, poimen iterate start and poimen launch --workflow iterate --edit in a separate terminal.";

/** Existing hook registrations are a migration and journal-recovery path only.
 * A saved probe, reviewed target or in-flight tool never grants tool permission. */
export function runIterateHook(cwd: string, agent: string, input: string): HookResult {
  const pass = { code: 0, stdout: "{}" };
  try {
    if (Buffer.byteLength(input) > 2 * 1024 * 1024) throw new CliError("Hook input too large.");
    const event: NativeEvent = JSON.parse(input);
    const name = event.hook_event_name;
    const prompt = name === "UserPromptSubmit" || name === "BeforeAgent";
    const before = name === "PreToolUse" || name === "BeforeTool";
    if (!prompt && !before) return pass;
    if (typeof event.session_id !== "string" || !event.session_id.trim() || event.session_id.length > 1024) {
      throw new CliError("Missing or invalid native session ID.");
    }
    const text = prompt && typeof event.prompt === "string" ? event.prompt.trimStart() : "";
    const location = project(cwd);
    if (!location) {
      if (/^(?:[$/][a-z0-9-]+-iterate|POIMEN_ITERATE_START)(?:\s|$)/.test(text)) throw new CliError(migration);
      return pass;
    }
    const { root, ns } = location;
    const key = sha256(JSON.stringify([root, agent, event.session_id]));
    const file = sessionFile(root, ns, key);
    const saved = readSession(file);
    const previous = saved && JSON.stringify(saved);
    const first = text.split(/\s+/, 1)[0]!;
    const start = ["/" + ns.id + "-iterate", "$" + ns.id + "-iterate", "POIMEN_ITERATE_START"].includes(first);
    if (before) {
      if (saved && (!saved.ended || saved.awaitingPrompt)) throw new CliError(migration);
      return pass;
    }
    if (!start && (!saved || saved.ended)) {
      if (saved?.awaitingPrompt) saveSession(root, file, { ...saved, awaitingPrompt: false }, previous);
      return pass;
    }

    let additionalContext = migration;
    if (saved && !saved.ended) {
      // Never reload possibly broken knowledge or require the old installation
      // to match today's templates just to recover a pre-upgrade journal.
      const token = key + randomBytes(16).toString("hex");
      const exitRequested = /^end iterate[.!]?$/i.test(text.trim());
      const paused: Session = {
        ...saved, token, turn: saved.turn + 1, ready: false, finished: false,
        paused: { exitRequested }, observedAt: undefined,
      };
      saveSession(root, file, paused, previous);
      additionalContext += "\nAn older journal is paused. The human can inspect it in a separate terminal with poimen iterate status --token " + token;
      additionalContext += exitRequested
        ? "\nAfter reviewing unresolved paths and verification gaps, the human can archive it with poimen iterate end --token " +
          token + ' --review "Review findings and gaps".'
        : "\nAsk the human to submit End Iterate for a reviewed exit. Preserve unresolved paths and draft proposals.";
    } else {
      // Block tools for this invocation only. An unrelated subsequent prompt is
      // ordinary client use and must not inherit an active Iterate session.
      const marker: Session = {
        agent, token: "", turn: 0, ready: false, inFlight: [], targets: {}, reviewed: [],
        revision: "", snapshot: {}, pending: [], changed: false, notes: [], ended: true, awaitingPrompt: true,
      };
      saveSession(root, file, marker, previous);
    }
    return { code: 0, stdout: JSON.stringify({ hookSpecificOutput: { hookEventName: name, additionalContext } }) };
  } catch (error) {
    return { code: 2, stderr: error instanceof CliError ? error.message : "Iterate hook failed. Stop and check configuration and input." };
  }
}

export function runIterateAction(cwd: string, action: string, token: string, options: Options = {}): unknown {
  if (action !== "status" && action !== "end") throw new CliError(migration);
  if (!/^[0-9a-f]{96}$/.test(token)) throw new CliError("Invalid iterate token.");
  const location = project(cwd);
  if (!location) throw new CliError("Run Iterate inside a configured Poimen repository.");
  const { root, ns } = location;
  const file = sessionFile(root, ns, token.slice(0, 64));
  const session = readSession(file);
  if (!session || session.ended || session.token !== token) throw new CliError("Inactive or expired iterate turn.");
  const recovered = {
    turn: session.turn, pending: session.pending, notes: session.notes,
    interrupted: Boolean(session.interrupted || session.inFlight.length),
    draftProposals: session.notes.flatMap(n => n.knowledge ? [n.knowledge] : []),
  };
  if (action === "status") return { status: "paused", ...recovered };
  const review = options.review?.trim();
  if (!session.paused?.exitRequested || !review) {
    throw new CliError("Submit End Iterate in the same conversation and provide --review to archive the legacy journal.");
  }
  if (review.length > 1500 || /[\x00-\x1f]|(?:password|secret|token|api[_-]?key)\s*[:=]|bearer\s+\S+|-----BEGIN .*PRIVATE KEY|(?:ghp_|sk-)\w{12}/i.test(review)) {
    throw new CliError("Use a short single-line review without credentials.");
  }
  const archive = sessionFile(root, ns, sha256("ended:" + token));
  const ended = { ...session, token: "", ready: false, ended: true, review, awaitingPrompt: true };
  saveSession(root, archive, { ...ended, snapshot: {}, targets: {} });
  saveSession(root, file, ended, JSON.stringify(session));
  return { status: "ended", ...recovered, journal: path.relative(root, archive), review };
}
