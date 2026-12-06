import type { AdapterDescriptor } from "../types/index.js";
import { getAdapter } from "../adapters/registry.js";
import { assertModelIdentifier } from "./configuration.js";
import { containsCredentialMaterial } from "./metadata.js";
import { readNativeModelCatalog } from "./adapters/codex-catalog.js";

export interface ModelCandidate {
  id: string;
  display_name: string;
  availability: "unknown" | "unavailable";
  source: "native-agent" | "configured" | "native-agent+configured" | "documented-alias";
  verified: boolean;
}

export interface ModelDiscoveryReport {
  status: "completed" | "unsupported-by-agent" | "unavailable" | "discovery-failed" | "cancelled";
  candidates: ModelCandidate[];
  reason: string;
}

export type ModelCatalogExecutor = (command: string, cwd: string) => Promise<unknown[]>;

/** Catalog membership is deliberately not an account entitlement or execution check. */
export function normalizeModelCandidates(entries: readonly unknown[]): ModelCandidate[] {
  const seen = new Set<string>();
  const result: ModelCandidate[] = [];
  for (const value of entries) {
    if (!value || typeof value !== "object") continue;
    const entry = value as Record<string, unknown>;
    if (entry.hidden === true) continue;
    const raw = typeof entry.model === "string" ? entry.model : entry.id;
    if (typeof raw !== "string") continue;
    const id = raw.trim();
    try { assertModelIdentifier(id); } catch { continue; }
    if (seen.has(id)) continue;
    seen.add(id);
    const label = typeof entry.displayName === "string" ? entry.displayName.trim() : id;
    const display_name = label.length <= 120 && !/[\x00-\x1f\x7f]/.test(label) && !containsCredentialMaterial(label) ? label || id : id;
    result.push({ id, display_name, availability: "unknown", source: "native-agent", verified: false });
  }
  return result;
}

export async function discoverModelsForAdapter(
  descriptor: AdapterDescriptor,
  state: { installed?: boolean; available?: boolean },
  cwd: string,
  execute: ModelCatalogExecutor = readNativeModelCatalog,
): Promise<ModelDiscoveryReport> {
  const contract = descriptor.model_discovery;
  if (!state.installed || !state.available) return { status: "unavailable", candidates: [], reason: "The coding agent is not installed or its local readiness is unavailable. Verify the agent with poimen agent verify." };
  // Claude Code documents these selectable aliases, but exposes no equivalent
  // account-aware listing contract. Offer them without claiming discovery or access.
  const aliases = getAdapter(String(descriptor.adapter?.id))?.documentedModelAliases;
  if (aliases && !contract?.supported) {
    return {
      status: "unsupported-by-agent",
      candidates: aliases.map(id => ({
        id, display_name: id, availability: "unknown" as const,
        source: "documented-alias" as const, verified: false,
      })),
      reason: "Claude Code does not expose a verified account-aware CLI model catalog. These are documented aliases, not detected account entitlements. Use /model inside Claude Code to confirm available choices.",
    };
  }
  if (!contract?.supported || contract.mechanism !== "codex-app-server") {
    return { status: "unsupported-by-agent", candidates: [], reason: contract?.manual_guidance ?? "This adapter does not support reliable automatic model discovery. Use its native model picker, then enter an ID manually." };
  }
  try {
    const candidates = normalizeModelCandidates(await execute(descriptor.runtime?.command ?? "", cwd));
    return { status: "completed", candidates, reason: candidates.length ? "Native catalog discovered; account access and execution remain unverified." : "The native catalog returned no selectable models." };
  } catch (error) {
    if (error instanceof Error && error.name === "ModelDiscoveryCancelled") return { status: "cancelled", candidates: [], reason: "Model discovery cancelled." };
    return { status: "discovery-failed", candidates: [], reason: "Native model discovery failed or timed out. Check the installed agent version and its native sign-in, or enter an ID manually." };
  }
}

export function includeConfiguredModels(report: ModelDiscoveryReport, state: any): ModelCandidate[] {
  const candidates = report.candidates.map(candidate => ({ ...candidate }));
  const seen = new Set(candidates.map(candidate => candidate.id));
  for (const [capability, value] of Object.entries(state?.model_mapping ?? {})) {
    if (typeof value !== "string") continue;
    const id = value.trim();
    try { assertModelIdentifier(id); } catch { continue; }
    const verification = state.model_mapping_verification?.[capability];
    const verified = verification?.status === "passed" && Boolean(verification.verified_at);
    if (seen.has(id)) {
      const existing = candidates.find(candidate => candidate.id === id)!;
      if (existing.source === "native-agent") existing.source = "native-agent+configured";
      existing.verified ||= verified;
      continue;
    }
    seen.add(id);
    candidates.push({ id, display_name: id, source: "configured", availability: "unknown", verified });
  }
  return candidates;
}
