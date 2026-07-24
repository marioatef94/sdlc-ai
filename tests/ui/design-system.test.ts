import { afterEach, describe, expect, it } from "vitest";
import { cleanup, makeDeps, makeRepo } from "../helpers.js";
import { renderDataTable, TABLE_HEADERS } from "../../src/ui/data-table.js";
import { loadFramework } from "../../src/config/framework-loader.js";
import { buildNamespaceContext } from "../../src/framework/namespace.js";
import { nativeInitCommand } from "../../src/ui/native-handoff.js";
import { runConfigCommand } from "../../src/commands/config-command.js";

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) cleanup(dirs.pop()!);
});

describe("CLI design system", () => {
  it("defines every canonical table schema", () => {
    expect(TABLE_HEADERS.repos).toEqual(["REPO ID", "NAME", "TYPE", "BINDING"]);
    expect(TABLE_HEADERS.agents).toEqual(["AI CODING AGENT", "STATUS", "AVAILABILITY"]);
    expect(TABLE_HEADERS.workspace).toEqual(["WORKSPACE ID", "ROLE", "NAMESPACE"]);
    expect(TABLE_HEADERS.integrations).toEqual(["CAPABILITY", "PROVIDER", "AGENTS", "STATUS"]);
    expect(TABLE_HEADERS.mcpReadiness).toEqual(["MCP", "STATUS", "RECOMMENDATION", "REASON"]);
    expect(TABLE_HEADERS.models).toEqual(["AI CODING AGENT", "CAPABILITY", "RESOLVED MODEL", "REASON"]);
    expect(TABLE_HEADERS.mutations).toEqual(["ACTION", "SCOPE", "PATH", "REASON"]);
    expect(TABLE_HEADERS.validation).toEqual(["CHECK", "STATUS", "DETAIL"]);
    expect(TABLE_HEADERS.handoff).toEqual(["AI CODING AGENT", "COMMAND", "STATUS"]);
  });

  it("preserves display-name acronyms and switches to vertical narrow output", () => {
    const rows = [
      { id: "apollo-external-api", name: "Apollo External API", type: "Service", binding: "Available" },
      { id: "partner-portal-fe", name: "Partner Portal FE", type: "Web application", binding: "Available" },
    ];
    const columns = [
      { header: "REPO ID", value: (row: typeof rows[number]) => row.id },
      { header: "NAME", value: (row: typeof rows[number]) => row.name },
      { header: "TYPE", value: (row: typeof rows[number]) => row.type },
      { header: "BINDING", value: (row: typeof rows[number]) => row.binding },
    ];
    const wide = renderDataTable(rows, columns, { width: 120 }).join("\n");
    expect(wide).toContain("Apollo External API");
    expect(wide).toContain("Partner Portal FE");
    expect(wide).not.toContain("External Api");
    expect(wide).not.toContain("Portal Fe");

    const narrow = renderDataTable(rows, columns, { width: 40 }).join("\n");
    expect(narrow).toContain("REPO ID");
    expect(narrow).toContain("Apollo External API");
  });

  it("renders adapter-declared native init forms", () => {
    const ctx = loadFramework();
    const ns = buildNamespaceContext("poimen");
    expect(nativeInitCommand(ctx, ns, "claude-code")).toBe("/poimen-init repo --id <repo-id>");
    expect(nativeInitCommand(ctx, ns, "codex")).toBe("$poimen-init repo --id <repo-id>");
    expect(nativeInitCommand(ctx, ns, "codex", "here")).toBe("$poimen-init --here");
  });

  it("shows configuration as canonical tables without editing", async () => {
    const root = makeRepo();
    dirs.push(root);
    const apply = makeDeps();
    expect(await runConfigCommand(root, {
      agent: ["claude-code", "codex"],
      dryRun: false,
      yes: true,
    }, apply.deps)).toBe(0);

    const view = makeDeps();
    expect(await runConfigCommand(root, {
      agent: [],
      dryRun: false,
      yes: false,
    }, view.deps)).toBe(0);
    const output = view.output.join("\n");
    expect(output).toContain("WORKSPACE ID");
    expect(output).toContain("AI CODING AGENT");
    expect(output).toContain("REPO ID");
    expect(output).toContain("Claude Code");
    expect(output).toContain("OpenAI Codex");
  });
});
