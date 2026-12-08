import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import { resolveTaskRouting } from "../../src/models/runtime.js";
import { parseHostCapabilities } from "../../src/adapters/registry.js";
import { cleanup } from "../helpers.js";
import { dirs, fixture } from "./routing-fixture.js";

afterEach(() => { while (dirs.length) cleanup(dirs.pop()!); });

/** Snapshot of the host spawn tool schema (additionalProperties: false); required members: task_name, message. */
const SPAWN_SCHEMA = { properties: ["fork_turns", "message", "model", "reasoning_effort", "task_name"], required: ["task_name", "message"], additionalProperties: false };
const violations = (parameters: Record<string, unknown>) => [
  ...Object.keys(parameters).filter((key) => !SPAWN_SCHEMA.properties.includes(key)).map((key) => `unexpected ${key}`),
  ...SPAWN_SCHEMA.required.filter((key) => !(key in parameters)).map((key) => `missing ${key}`),
];

describe("Codex native dispatch prepared by the CLI path", () => {
  it("matches the live spawn schema by default and carries reasoning_effort from the capability", async () => {
    const { root } = await fixture();
    const result = resolveTaskRouting(root, "ROUTE-1", "implementation", undefined, "codex") as any;
    assert.equal(result.native_dispatch.status, "ready");
    const parameters = result.native_dispatch.parameters;
    assert.deepEqual(violations(parameters), []);
    assert.equal("agent_type" in parameters, false);
    assert.equal(parameters.model, result.decision.requested_model);
    const expected = { "fast-bounded-worker": "low", "balanced-engineering": "medium" }[result.decision.capability as string] ?? "high";
    assert.equal(parameters.reasoning_effort, expected);
    assert.equal(parameters.fork_turns, "none");
    assert.match(result.native_dispatch.notes.join(" "), /cannot be selected/);
  });
  it("N-05: without agent_type the message carries the worker contract instruction and the notes say it is not applied", async () => {
    const { root } = await fixture();
    const result = resolveTaskRouting(root, "ROUTE-1", "implementation", undefined, "codex") as any;
    const message = result.native_dispatch.parameters.message as string;
    assert.match(message, /^WORKER CONTRACT NOT APPLIED BY THE HOST/);
    assert.match(message, /read `\.codex\/agents\/[a-z_-]+\.toml`/);
    assert.match(message, /Read the invocation-local CONTEXT ENVELOPE/);
    const notes = result.native_dispatch.notes.join(" ");
    assert.match(notes, /worker contract is NOT applied/);
    assert.match(notes, /not enforcement/);
  });
  it("N-05: with agent_type the definition is selected, the message stays unchanged and no unapplied-contract note appears", async () => {
    const { root } = await fixture();
    const result = resolveTaskRouting(root, "ROUTE-1", "implementation", undefined, "codex", false, undefined, parseHostCapabilities("agent-type=true")) as any;
    assert.doesNotMatch(result.native_dispatch.parameters.message, /WORKER CONTRACT NOT APPLIED/);
    assert.doesNotMatch((result.native_dispatch.notes ?? []).join(" "), /NOT applied/);
  });
  it("includes agent_type only when the host declares it, and can drop effort", async () => {
    const { root } = await fixture();
    const withType = resolveTaskRouting(root, "ROUTE-1", "implementation", undefined, "codex", false, undefined, parseHostCapabilities("agent-type=true,effort=false")) as any;
    assert.ok(withType.native_dispatch.parameters.agent_type);
    assert.equal("reasoning_effort" in withType.native_dispatch.parameters, false);
  });
  it("rejects malformed host capability declarations", () => {
    assert.throws(() => parseHostCapabilities("agent-type=maybe"), /Invalid --host-capability/);
    assert.throws(() => parseHostCapabilities("nope=true"), /Invalid --host-capability/);
    assert.deepEqual(parseHostCapabilities(undefined), {});
  });
  it("keeps Claude dispatch unchanged by host capabilities", async () => {
    const { root } = await fixture("auto", true, "claude-code");
    const result = resolveTaskRouting(root, "ROUTE-1", "implementation", undefined, "claude-code") as any;
    assert.equal(result.native_dispatch.tool, "Agent");
    assert.deepEqual(Object.keys(result.native_dispatch.parameters).sort(), ["model", "prompt", "subagent_type"]);
  });
});
