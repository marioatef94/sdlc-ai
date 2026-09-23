import { afterEach, describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { cleanup, makeDeps, makeRepo } from "../helpers.js";
import { detectOutputMode, renderDataTable, TABLE_HEADERS } from "../../src/ui/data-table.js";
import { loadFramework } from "../../src/config/framework-loader.js";
import { buildNamespaceContext } from "../../src/framework/namespace.js";
import { nativeWorkspaceKnowledgeCommand } from "../../src/ui/native-handoff.js";
import { runConfigCommand } from "../../src/commands/config-command.js";

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) cleanup(dirs.pop()!);
});

describe("CLI design system", () => {
  it("defines every canonical table schema", () => {
    expect(TABLE_HEADERS.workspace).toEqual(["WORKSPACE", "ROLE", "CONTROL REPO", "STATUS"]);
    expect(TABLE_HEADERS.repos).toEqual(["REPO ID", "NAME", "TYPE", "PLACEMENT", "BINDING", "STATUS"]);
    expect(TABLE_HEADERS.agents).toEqual(["AI CODING AGENT", "ENABLED", "AVAILABILITY", "VERIFICATION"]);
    expect(TABLE_HEADERS.integrations).toEqual(["INTEGRATION", "CAPABILITY", "SELECTED", "NATIVE STATUS"]);
    expect(TABLE_HEADERS.integrationReview).toEqual(["INTEGRATION", "ACTIVATION", "ACCESS", "AGENTS", "STATUS"]);
    expect(TABLE_HEADERS.models).toEqual(["AI CODING AGENT", "CAPABILITY", "MODEL", "STATUS"]);
    expect(TABLE_HEADERS.mutations).toEqual(["ACTION", "SCOPE", "PATH", "REASON"]);
    expect(TABLE_HEADERS.validation).toEqual(["CHECK", "STATUS", "DETAIL"]);
    expect(TABLE_HEADERS.handoff).toEqual(["AI CODING AGENT", "COMMAND", "PENDING ITEMS"]);
    expect(TABLE_HEADERS.artifactReview).toEqual(["SECTION", "STATUS", "FINDINGS", "EVIDENCE"]);
  });

  it("honors the 64-column boundary, truncation, empty states, and output modes", () => {
    const rows = [{ value: "a very long value that cannot fit inside a compact terminal cell" }];
    const columns = [{ header: "VALUE", value: (row: typeof rows[number]) => row.value }];
    expect(renderDataTable(rows, columns, { width: 64, maxCellWidth: 18 }).join("\n")).toContain("…");
    expect(renderDataTable(rows, columns, { width: 63, narrowAt: 64 }).join("\n"))
      .toContain("VALUE  a very long value");
    expect(renderDataTable([], columns, { emptyMessage: "Nothing configured." }))
      .toEqual(["Nothing configured."]);
    expect(detectOutputMode("table", {}, true)).toBe("tty");
    expect(detectOutputMode("table", { POIMEN_PLAIN: "1" }, true)).toBe("plain");
    expect(detectOutputMode("table", {}, false)).toBe("redirected");
    expect(detectOutputMode("json", {}, false)).toBe("json");
    expect(detectOutputMode("yaml", {}, false)).toBe("yaml");
  });

  it("preserves display-name acronyms and switches to vertical narrow output", () => {
    const rows = [
      { id: "apollo-external-api", name: "Apollo External API", type: "Backend service", binding: "Available" },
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

  it("routes every status glyph through the shared symbol layer", () => {
    // Raw glyph literals outside terminal.ts bypass the ASCII fallback on
    // legacy Windows consoles; every emitted symbol must come from
    // terminal.symbol(). integrations/verification.ts is exempt: its "✓"
    // parses native tool output and is never printed.
    const srcRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "src");
    const exempt = [
      path.join(srcRoot, "ui", "terminal.ts"),
      path.join(srcRoot, "integrations", "verification.ts"),
    ];
    const offenders: string[] = [];
    const glyphs = /[✓✕✗❯◌•↑↓]/u;
    const walk = (dir: string): void => {
      for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, item.name);
        if (item.isDirectory()) { walk(full); continue; }
        if (!item.name.endsWith(".ts") || exempt.includes(full)) continue;
        if (glyphs.test(fs.readFileSync(full, "utf8"))) offenders.push(full);
      }
    };
    walk(srcRoot);
    expect(offenders).toEqual([]);
  });

  it("renders adapter-declared native workspace-knowledge forms", () => {
    const ctx = loadFramework();
    const ns = buildNamespaceContext("poimen");
    expect(nativeWorkspaceKnowledgeCommand(ctx, ns, "claude-code")).toBe("/poimen-workspace-knowledge repo --id <repo-id>");
    expect(nativeWorkspaceKnowledgeCommand(ctx, ns, "codex")).toBe("$poimen-workspace-knowledge repo --id <repo-id>");
    expect(nativeWorkspaceKnowledgeCommand(ctx, ns, "codex", "here")).toBe("$poimen-workspace-knowledge --here");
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
    expect(output).toContain("Poimen configuration");
    expect(output).toContain("Identity");
    expect(output).toContain("AI CODING AGENT    ENABLED    AVAILABILITY    VERIFICATION");
    expect(output).toContain("Claude");
    expect(output).toContain("OpenAI Codex");
    expect(output).toContain("Manage");
    expect(output).toContain("poimen model ...");
    expect(output).toContain("Readiness and next action");
    expect(output).toContain("Unsure later? Run: poimen status");
  });
});
