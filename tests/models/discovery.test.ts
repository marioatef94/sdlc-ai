import { describe, it, expect } from "../test-api.js";
import { EventEmitter } from "node:events";
import { PassThrough, Writable } from "node:stream";
import { loadFramework, loadAdapterDescriptor } from "../../src/config/framework-loader.js";
import { discoverModelsForAdapter, normalizeModelCandidates, includeConfiguredModels } from "../../src/models/discovery.js";
import { catalogLaunch, readNativeModelCatalog } from "../../src/models/adapters/codex-catalog.js";
import { modelCandidateStatus } from "../../src/ui/model-prompts.js";

const ctx = loadFramework();
const ready = { installed: true, available: true };
describe("model discovery (mocked native catalogs)", () => {
  it("returns multiple discovered candidates without claiming execution access", async () => {
    const report = await discoverModelsForAdapter(loadAdapterDescriptor(ctx, "codex"), ready, ".", async () => [{ model: "mock-a", displayName: "A" }, { model: "mock-b" }]);
    expect(report.status).toBe("completed"); expect(report.candidates.map(x => x.id)).toEqual(["mock-a", "mock-b"]);
    expect(report.candidates.every(x => !x.verified && x.availability === "unknown")).toBe(true);
  });
  it("normalizes duplicate IDs, prefers actual model fields, and excludes hidden/unsafe records", () => {
    const rows = normalizeModelCandidates([{ id: "picker-id", model: " mock-a " }, { model: "mock-a" }, { model: "hidden", hidden: true }, { model: "bad id" }, { model: "sk-secret-value" }, null, { model: "mock-b", displayName: "authorization=credential" }]);
    expect(rows.map(x => x.id)).toEqual(["mock-a", "mock-b"]); expect(rows[1]!.display_name).toBe("mock-b");
  });
  it("reports an empty discovered catalog distinctly", async () => {
    const report = await discoverModelsForAdapter(loadAdapterDescriptor(ctx, "codex"), ready, ".", async () => []);
    expect(report.status).toBe("completed"); expect(report.candidates).toEqual([]); expect(report.reason).toContain("no selectable models");
  });
  it("does not execute discovery for unavailable coding agents", async () => {
    let calls = 0; const report = await discoverModelsForAdapter(loadAdapterDescriptor(ctx, "codex"), { installed: false }, ".", async () => { calls++; return []; });
    expect(calls).toBe(0); expect(report.status).toBe("unavailable");
  });
  it("uses explicit native-picker guidance for the unsupported CLI adapter", async () => {
    const report = await discoverModelsForAdapter(loadAdapterDescriptor(ctx, "claude-code"), ready, ".", async () => { throw Error("must not execute"); });
    expect(report.status).toBe("unsupported-by-agent"); expect(report.reason).toContain("/model");
    expect(report.candidates.map(x => x.id)).toEqual(["default", "sonnet", "opus", "haiku", "fable"]);
    expect(report.candidates.every(x => x.source === "documented-alias" && !x.verified && x.availability === "unknown")).toBe(true);
    expect(modelCandidateStatus(report.candidates[0]!)).toContain("availability unverified");
  });
  it("gracefully handles unknown custom discovery mechanisms", async () => {
    const descriptor = structuredClone(loadAdapterDescriptor(ctx, "codex")); descriptor.model_discovery = { supported: true, mechanism: "custom-unsupported" };
    expect((await discoverModelsForAdapter(descriptor, ready, ".")).status).toBe("unsupported-by-agent");
  });
  it("does not leak native failure details or claim a failure as availability", async () => {
    const report = await discoverModelsForAdapter(loadAdapterDescriptor(ctx, "codex"), ready, ".", async () => { throw Error("authorization=must-not-print"); });
    expect(report.status).toBe("discovery-failed"); expect(report.reason).not.toContain("must-not-print");
  });
  it("retains configured models absent from discovery without declaring them unavailable", () => {
    const rows = includeConfiguredModels({ status: "completed", candidates: [], reason: "empty" }, { model_mapping: { "deep-reasoning": "previous-model" }, model_mapping_verification: { "deep-reasoning": { status: "passed", verified_at: "2026-10-04T09:00:00Z" } } });
    expect(rows[0]).toMatchObject({ id: "previous-model", source: "configured", verified: true, availability: "unknown" });
  });
  it("adds no concrete defaults to reusable adapter discovery contracts", () => {
    const assertNeutral = (value: any): void => {
      if (!value || typeof value !== "object") return;
      for (const [key, child] of Object.entries(value)) {
        if (key === "model") {
          const policy = child as any;
          expect(policy?.neutral_field).toBe("required_capability");
          expect(policy?.mapping_location).toBe("{{paths.local}}/config.yaml");
          expect(Object.keys(policy).every(field => ["neutral_field", "mapping_location", "policy"].includes(field))).toBe(true);
          assertNeutral(policy);
          continue;
        }
        expect(/^(models?|default_model|model_mapping|model_defaults|model_catalog)$/i.test(key)).toBe(false);
        assertNeutral(child);
      }
    };
    for (const id of ["codex", "claude-code"]) {
      const descriptor = loadAdapterDescriptor(ctx, id);
      assertNeutral(descriptor);
      const contract = descriptor.model_discovery;
      expect(contract).toBeDefined(); expect(Object.keys(contract!).some(key => /default|mapping|models/i.test(key))).toBe(false);
      expect(Object.keys(contract!).every(key => ["supported", "mechanism", "manual_guidance", "official_source", "evidence_boundary"].includes(key))).toBe(true);
      expect(JSON.stringify(contract)).not.toMatch(/\b(?:gpt-\d|claude-(?:sonnet|opus|haiku)-\d)/i);
    }
    expect(() => assertNeutral({ nested: { default_model: "arbitrary-provider-id" } })).toThrow();
  });
  it("merges discovered and configured provenance without treating attestation as catalog proof", () => {
    const report = { status: "completed" as const, candidates: normalizeModelCandidates([{ model: "mock-a" }]), reason: "mock" };
    const rows = includeConfiguredModels(report, { model_mapping: { "balanced-engineering": "mock-a", "deep-reasoning": "mock-a" }, model_mapping_verification: { "deep-reasoning": { status: "passed", verified_at: "2026-10-04T09:00:00Z" } } });
    expect(rows).toHaveLength(1); expect(rows[0]).toMatchObject({ source: "native-agent+configured", verified: true, availability: "unknown" });
    expect(modelCandidateStatus(rows[0]!)).toContain("Discovered; Configured, locally attested for an existing mapping");
    expect(report.candidates[0]!.verified).toBe(false);
  });
});

function mockTransport(reply: (message: any) => unknown | undefined) {
  const messages: any[] = [];
  const child = new EventEmitter() as any;
  child.stdout = new PassThrough(); child.stderr = new PassThrough();
  child.stdin = new Writable({ write(chunk, _encoding, callback) {
    const message = JSON.parse(String(chunk)); messages.push(message);
    const response = reply(message);
    if (response !== undefined) queueMicrotask(() => child.stdout.write(`${JSON.stringify(response)}\n`));
    callback();
  } });
  child.kill = () => true;
  return { messages, child, spawn_process: (() => child) as any };
}
describe("catalog transport (mocked JSONL process, not native discovery)", () => {
  it("handshakes and paginates without starting any thread or inference turn", async () => {
    const mock = mockTransport(message => message.method === "initialize" ? { id: message.id, result: {} } : message.method === "model/list" ? { id: message.id, result: { data: [{ model: message.params.cursor ? "mock-b" : "mock-a" }], nextCursor: message.params.cursor ? null : "next-page" } } : undefined);
    const entries = await readNativeModelCatalog("codex", ".", { platform: "linux", spawn_process: mock.spawn_process });
    expect(entries).toHaveLength(2); expect(mock.messages.map(x => x.method)).toEqual(["initialize", "initialized", "model/list", "model/list"]);
  });
  it("times out and cleans up a nonresponding transport", async () => {
    const mock = mockTransport(() => undefined); let killed = false; mock.child.kill = () => { killed = true; };
    await expect(readNativeModelCatalog("codex", ".", { platform: "linux", spawn_process: mock.spawn_process, timeout_ms: 5 })).rejects.toThrow("timed out");
    expect(killed).toBe(true);
  });
  it("rejects repeated pagination cursors", async () => {
    const mock = mockTransport(message => ({ id: message.id, result: message.method === "initialize" ? {} : { data: [], nextCursor: "repeat" } }));
    await expect(readNativeModelCatalog("codex", ".", { platform: "linux", spawn_process: mock.spawn_process })).rejects.toThrow("pagination");
  });
  it("rejects malformed native catalog responses", async () => {
    const mock = mockTransport(message => ({ id: message.id, result: message.method === "initialize" ? {} : { data: "invalid" } }));
    await expect(readNativeModelCatalog("codex", ".", { platform: "linux", spawn_process: mock.spawn_process })).rejects.toThrow("Invalid native");
  });
  it("rejects null envelopes through cleanup and exposes safe manual fallback", async () => {
    const mock = mockTransport(() => null); let killed = false; mock.child.kill = () => { killed = true; return true; };
    const report = await discoverModelsForAdapter(loadAdapterDescriptor(ctx, "codex"), ready, ".", () => readNativeModelCatalog("codex", ".", { platform: "linux", spawn_process: mock.spawn_process }));
    expect(report.status).toBe("discovery-failed"); expect(report.reason).toContain("enter an ID manually"); expect(killed).toBe(true);
    expect(mock.child.stdin.destroyed).toBe(true); expect(mock.child.stdout.destroyed).toBe(true);
  });
  it("uses fixed Windows launcher arguments and rejects shell metacharacters", () => {
    expect(catalogLaunch("codex", "win32", ["C:\\Program Files\\Codex\\codex.exe"])).toMatchObject({ command: "C:\\Program Files\\Codex\\codex.exe", args: ["app-server"] });
    expect(catalogLaunch("codex", "win32", ["C:\\Users\\User\\codex.cmd"]).command).toBe("cmd.exe");
    expect(() => catalogLaunch("codex", "win32", ["C:\\bad&path\\codex.cmd"])).toThrow("launcher");
    expect(() => catalogLaunch("codex;bad", "linux")).toThrow("command");
  });
});
