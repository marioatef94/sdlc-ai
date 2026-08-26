import { describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { renderWordmark, selectWordmarkVariant, type WordmarkOptions } from "../../src/ui/brand.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ANSI = /\u001b\[[0-9;]*m/g;
const BASE: WordmarkOptions = {
  columns: 100,
  env: {},
  isTty: true,
  platform: "linux",
  color: false,
  unicode: true,
};

function visibleWidth(value: string): number {
  return value.replace(ANSI, "").length;
}

describe("adaptive Poimen wordmark", () => {
  it("renders the exact full lowercase lockup without color", () => {
    expect(selectWordmarkVariant(BASE)).toBe("full");
    expect(renderWordmark(BASE)).toBe([
      "╷╭───╮",
      "├╯   ●  poimen",
      "●        v0.1.0-beta.1",
      "         AI-assisted engineering delivery",
    ].join("\n"));
  });

  it.each([51, 32])("renders the exact compact lockup at %i columns when it fits", (columns) => {
    const options = { ...BASE, columns };
    expect(selectWordmarkVariant(options)).toBe("compact");
    expect(renderWordmark(options)).toBe("●  poimen v0.1.0-beta.1");
    expect(renderWordmark(options)).not.toContain("AI-assisted engineering delivery");
  });

  it("uses the full variant at the locked 52-column threshold", () => {
    expect(selectWordmarkVariant({ ...BASE, columns: 52 })).toBe("full");
  });

  it("renders exact ASCII-only plain output for an unsafe legacy Windows terminal", () => {
    const options = { ...BASE, platform: "win32" as const, unicode: false };
    expect(selectWordmarkVariant(options)).toBe("plain");
    expect(renderWordmark(options)).toBe("poimen v0.1.0-beta.1\nAI-assisted engineering delivery");
    expect([...renderWordmark(options)].every((character) => character.charCodeAt(0) < 128)).toBe(true);
  });

  it.each([
    ["NO_COLOR", { NO_COLOR: "1" }],
    ["empty NO_COLOR", { NO_COLOR: "" }],
    ["POIMEN_PLAIN", { POIMEN_PLAIN: "1" }],
  ])("selects plain output for %s", (_name, env) => {
    const options = { ...BASE, env, color: true, unicode: true };
    expect(selectWordmarkVariant(options)).toBe("plain");
    expect(renderWordmark(options)).toBe("poimen v0.1.0-beta.1\nAI-assisted engineering delivery");
    expect(renderWordmark(options)).not.toContain("\u001b[");
  });

  it("hides branding for non-TTY and CI output", () => {
    for (const options of [
      { ...BASE, isTty: false },
      { ...BASE, env: { CI: "1" } },
      { ...BASE, env: { CI: "" } },
    ]) {
      expect(selectWordmarkVariant(options)).toBe("hidden");
      expect(renderWordmark(options)).toBe("");
    }
  });

  it("emits no ANSI when color is disabled", () => {
    expect(renderWordmark({ ...BASE, color: false })).not.toContain("\u001b[");
  });

  it.each([100, 51])("uses a restrained gold accent when color is enabled at %i columns", (columns) => {
    const output = renderWordmark({ ...BASE, columns, color: true });
    expect(output).toContain("\u001b[38;5;214m●\u001b[0m");
    expect(output).toContain("\u001b[38;5;244m");
  });

  it("uses an injected dynamic version without changing product identity", () => {
    const output = renderWordmark({ ...BASE, version: "9.8.7-test.1" });
    expect(output).toContain("poimen");
    expect(output).toContain("v9.8.7-test.1");
  });

  it("has no production wordmark dependency on the current literal package version", () => {
    const source = fs.readFileSync(path.join(ROOT, "src/ui/brand.ts"), "utf8");
    expect(source).not.toContain("0.1.0");
  });

  it.each([100, 52, 51, 32, 17, 10, 6, 5])("never exceeds %i columns", (columns) => {
    const output = renderWordmark({ ...BASE, columns });
    for (const line of output.split("\n")) expect(visibleWidth(line)).toBeLessThanOrEqual(columns);
  });

  it("emits no leading or trailing blank lines", () => {
    for (const columns of [100, 51, 10]) {
      const output = renderWordmark({ ...BASE, columns });
      expect(output).toBe(output.trim());
    }
  });

  it("preserves lowercase identity without uppercase block-letter artwork", () => {
    const output = renderWordmark(BASE);
    expect(output).toContain("poimen");
    expect(output).not.toContain("POIMEN");
    expect(output).not.toContain("█");
  });

  it("ignores custom framework namespace values", () => {
    const namespaced = { ...BASE, namespace: "acme" } as WordmarkOptions & { namespace: string };
    expect(renderWordmark(namespaced)).toBe(renderWordmark(BASE));
    expect(renderWordmark(namespaced)).not.toContain("acme");
  });

  it("is deterministic for the same supplied capabilities", () => {
    const options = { ...BASE, color: true, version: "2.4.6" };
    expect(renderWordmark(options)).toBe(renderWordmark(options));
  });
});
