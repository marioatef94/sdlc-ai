// Adapter-owned native bindings; neutral capability/evidence policy lives in routing.ts.
import type { RoutingDecision } from "./routing.js";
import { getAdapter } from "../adapters/registry.js";

export interface NativePrerequisites {
  toolAvailable: boolean; modelParameterSupported: boolean; canNest: boolean;
  definitionModel?: string; definitionEffort?: string; forcedModelPresent?: boolean;
  versionSupported: boolean; effortParameterSupported?: boolean; agentTypeParameterSupported?: boolean;
}
export function prepareNativeDispatch(decision: RoutingDecision, prompt: string, prerequisites: NativePrerequisites): any {
  if (decision.status !== "configured") return null;
  const binding = getAdapter(decision.agent)?.nativeDispatch;
  if (!binding) return { status: "blocked", recovery: "Configured native dispatch is unsupported for this adapter; use a supported adapter explicitly." };
  if (!prerequisites.toolAvailable || !prerequisites.modelParameterSupported || !prerequisites.canNest || !prerequisites.versionSupported || prerequisites.forcedModelPresent) {
    return { status: "blocked", recovery: "Use a supported fresh native session/tool with explicit model support and no conflicting forced-model setting. Do not change organization policy." };
  }
  if (prerequisites.definitionModel || (binding.definitionEffortShadows && prerequisites.definitionEffort)) {
    return { status: "blocked", recovery: "Regenerate/reload the selected neutral managed agent definition before dispatch; pinned custom-agent settings can shadow invocation parameters." };
  }
  const worker = decision.worker ?? "lifecycle-phase-executor";
  const parameters = binding.buildParameters(decision, worker, prompt, prerequisites);
  const notes = [...(binding.notes ?? []), ...(binding.decisionNotes?.(decision) ?? [])];
  return { status: "ready", tool: binding.tool, parameters, ...(notes.length ? { notes } : {}) };
}

export const routingStartup = `## Runtime model routing

Before semantic phase work, identify the active coding agent and run context resolve with --active-agent and --json. Before each worker, resolve with its --worker, bounded --objective, --artifact, --read and approved --write paths. Follow governance/model-routing.md. A blocked route pauses this phase.
For new Requirements requests, first perform only the administrative intake and all pre-write readiness, repository/base, dirty-choice and branch prerequisites in workflows/requirements.md. After success create its initial neutral pending manifest, then resolve routing before substantive normalization or discovery. Unresolved metadata pauses before any artifact write.
For configured routing, STOP semantic work in the parent. Inspect native_dispatch prerequisites against the actual host tool, version, nesting, selected managed definition and non-secret forced-model override presence. Unsupported or conflicting settings block. Invoke spawn_agent (Codex) or Agent (Claude) with the exact returned model and fresh bounded envelope prompt; omit forked history. Never treat a profile outside native discovery roots as discoverable. Await the child and validate its STATUS / SUMMARY / DETAILS result and required artifacts. Independent validation/review requires its own isolated worker.
Use poimen model record with the local invocation ID and trustworthy observed provider/model/evidence only when exposed by the host; omit unavailable observation fields. Unknown or substituted configured models preserve work, keep the phase pending and pause before PASS/next work. No automatic retry. Parent alone owns approvals, lifecycle state and transitions. Concrete identifiers belong only in ignored local runtime/envelopes. Compatibility mode retains existing native inheritance with its warning.
`;
