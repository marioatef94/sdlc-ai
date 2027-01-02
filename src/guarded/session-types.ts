export type SessionAction = "start" | "list" | "status" | "write" | "checkpoint" |
  "pause" | "resume" | "transfer" | "restore" | "undo" | "review" | "accept" |
  "publish" | "discard" | "end";

export interface SessionChange {
  path: string;
  content: string | null;
  /** Other proposed paths that must accompany this file or already be accepted. */
  dependsOn?: string[];
}

export interface SessionOptions {
  role: "host" | "agent";
  policyRevision: string;
  validate: (path: string, content: string | null) => void;
  /** Re-read external policy before committing a queued operation. */
  checkPolicy?: () => void;
  session?: string;
  owner?: string;
  generation?: number;
  expectedCheckpoint?: string;
  intent?: string;
  scope?: string[];
  branch?: string;
  changes?: SessionChange[];
  label?: string;
  to?: string;
  checkpoint?: string;
  paths?: string[];
  digest?: string;
  milestone?: string;
}

export interface SessionStatus {
  session: string;
  owner: string;
  generation: number;
  revision: number;
  intent: string;
  scope: string[];
  branch: string;
  /** Exact local or remote-tracking ref selected at start. */
  baseRef: string;
  base: string;
  phase: "active" | "paused" | "ended" | "discarded";
  checkpoint: string;
  checkpoints: { id: string; label: string; paths: string[] }[];
  pending: string[];
  accepted: string[];
  milestones: { id: string; paths: string[]; branch?: string; commit?: string }[];
  policyRevision: string;
}

export interface SessionResult {
  status?: SessionStatus;
  sessions?: SessionStatus[];
  changes?: SessionChange[];
  before?: SessionChange[];
  base?: string;
  digest?: string;
  branch?: string;
  commit?: string;
  milestone?: string;
}
