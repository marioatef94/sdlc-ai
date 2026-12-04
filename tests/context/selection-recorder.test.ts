import { describe, expect, it } from "../test-api.js";
import { parse as parseYaml } from "yaml";
import { serializeManifestUpdate } from "../../src/context/selection-recorder.js";

describe("manifest update serialization", () => {
  const source = "# kept comment\ntask: { id: T-1, title: Flow style }\ncontext:\n  strategy: continue\n  selected_context: []\nphases: { requirements: passed }\n";

  it("rewrites only changed blocks and appends new ones", () => {
    const next: any = parseYaml(source);
    next.context.resolver_status = "resolved";
    next.roles = { selected: [] };
    const result = serializeManifestUpdate(source, next);
    expect(result).toContain("# kept comment\ntask: { id: T-1, title: Flow style }\n");
    expect(result).toContain("phases: { requirements: passed }\n");
    expect(parseYaml(result)).toEqual(next);
  });

  it("keeps Windows line endings", () => {
    const windows = source.replace(/\n/g, "\r\n");
    const next: any = parseYaml(windows);
    next.context.resolver_status = "resolved";
    next.roles = { selected: [] };
    expect(serializeManifestUpdate(windows, next).replace(/\r\n/g, "")).not.toContain("\n");
  });

  it("returns the source unchanged when nothing changed", () => {
    expect(serializeManifestUpdate(source, parseYaml(source))).toBe(source);
  });

  it("falls back to full serialization for a flow-style document", () => {
    expect(parseYaml(serializeManifestUpdate("{ a: 1 }\n", { a: 2 }))).toEqual({ a: 2 });
  });
});
