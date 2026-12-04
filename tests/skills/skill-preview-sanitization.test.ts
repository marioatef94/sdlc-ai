import { afterEach, describe, expect, it } from "../test-api.js";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { cleanup, makeDeps, makeRepo } from "../helpers.js";
import { runConfigCommand } from "../../src/commands/config-command.js";
import { escapeTerminalControls, runSkillAddCommand, runSkillListCommand } from "../../src/skills/skill-commands.js";
import { readSkill } from "../../src/skills/store.js";

const dirs: string[] = [];
afterEach(() => { while (dirs.length) cleanup(dirs.pop()!); });

function temp(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

function skillSource(dir = temp("poimen-skill-src-"), body = "Do the thing.\n"): string {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "SKILL.md"), `---\nname: demo\ndescription: A fixture skill\n---\n${body}`, "utf8");
  return dir;
}

const noPrompts = {
  path: async () => { throw new Error("no prompt expected"); },
  name: async () => { throw new Error("no prompt expected"); },
  scope: async () => { throw new Error("no prompt expected"); },
  notes: async () => "",
};

function isolatedEnv(): NodeJS.ProcessEnv {
  return { ...process.env, POIMEN_HOME: temp("poimen-home-"), POIMEN_USER_HOME: temp("poimen-user-home-") };
}

function repo(): string {
  const r = makeRepo();
  dirs.push(r);
  return r;
}

// Bidi embeddings/overrides/isolates, directional marks, the Arabic letter mark, zero-width
// and line-separator characters, plus C0/C1 controls (including ESC and the C1 CSI).
const DANGEROUS = ["‪", "‫", "‬", "‭", "‮", "⁦", "⁧", "⁨", "⁩", "‎", "‏", "؜", "​", "﻿", " ", "\u001b", "\u009b", "\u007f"];

function expectNoRawControls(text: string): void {
  for (const char of DANGEROUS) expect(text.includes(char)).toBe(false);
}

// R10 regression: every untrusted `skill add` preview field is escaped (including Unicode
// bidi/format characters), and credential-bearing source URL queries/fragments are refused.
describe("R10: skill preview sanitization", () => {
  it("escapes bidi, format, and control characters visibly", () => {
    expect(escapeTerminalControls("a‮b⁦c‏d؜e")).toBe("a\\u202eb\\u2066c\\u200fd\\u061ce");
    expect(escapeTerminalControls("x\u001b[2Jy\u009bz")).toBe("x\\u001b[2Jy\\u009bz");
    expect(escapeTerminalControls("keeps\ttabs\nand newlines")).toBe("keeps\ttabs\nand newlines");
    expect(escapeTerminalControls("single\nline", { singleLine: true })).toBe("single\\u000aline");
    expectNoRawControls(escapeTerminalControls(DANGEROUS.join("")));
  });

  it("escapes the skill name, imported source path, support file names, revision, and native plan paths", async () => {
    const r = repo();
    expect(await runConfigCommand(r, { agent: ["claude-code"], dryRun: false, yes: false }, makeDeps().deps)).toBe(0);
    const env = isolatedEnv();
    const src = skillSource(path.join(temp("poimen-skill-src-"), "evil‮dm.SKILL"), "Body ⁧hidden⁩ text.\n");
    fs.writeFileSync(path.join(src, "help‮txt.md"), "x\n");
    const t = makeDeps();
    expect(await runSkillAddCommand(r, {
      scope: "project", path: src, name: "Demo‮ Skill\u001b[2J\n  CREATE fake", sourceRevision: "v1⁦", dryRun: true, yes: false,
    } as any, t.deps, noPrompts, env)).toBe(0);
    const out = t.output.join("\n");
    expectNoRawControls(out);
    expect(out).toContain("Skill: Demo\\u202e Skill\\u001b[2J\\u000a  CREATE fake (demo-skill-2j-create-fake)");
    expect(out).toContain("evil\\u202edm.SKILL");
    expect(out).toContain("files/help\\u202etxt.md");
    expect(out).toContain("revision v1\\u2066");
    expect(out).toContain("Body \\u2067hidden\\u2069 text.");
    // Native plan paths carry untrusted support file names.
    expect(out).toContain(".claude/skills/demo-skill-2j-create-fake/help\\u202etxt.md");
  });

  it("escapes stored names and revisions in skill list", async () => {
    const r = repo();
    const env = isolatedEnv();
    expect(await runSkillAddCommand(r, { scope: "global", path: skillSource(), name: "Listed‮ Skill", sourceRevision: "r⁦", dryRun: false, yes: true }, makeDeps().deps, noPrompts, env)).toBe(0);
    const t = makeDeps();
    runSkillListCommand(r, t.deps, env);
    const out = t.output.join("\n");
    expectNoRawControls(out);
    expect(out).toContain("Listed\\u202e Skill");
    expect(out).toContain("revision: r\\u2066");
  });

  const rejected = [
    "https://example.test/skill?token=abc",
    "https://example.test/skill?ref=main&access_token=abc",
    "https://example.test/skill?key=abc",
    "https://example.test/skill?sig=abc&sv=2024",
    "https://bucket.s3.amazonaws.com/skill.zip?X-Amz-Algorithm=AWS4&X-Amz-Signature=abc",
    "https://bucket.s3.amazonaws.com/skill.zip?X-Amz-Credential=abc",
    "https://example.test/skill?api_key=abc",
    "https://example.test/skill?client_secret=abc",
    "https://example.test/skill#access_token=abc&token_type=bearer",
    "https://example.test/skill?private_token=abc",
  ];
  for (const sourceUrl of rejected) {
    it(`rejects credential-bearing source URL ${sourceUrl} with zero writes`, async () => {
      const r = repo();
      const env = isolatedEnv();
      await expect(runSkillAddCommand(r, { scope: "global", path: skillSource(), name: "Url Skill", sourceUrl, dryRun: false, yes: true } as any, makeDeps().deps, noPrompts, env))
        .rejects.toThrow(/remove credential-bearing query or fragment parameters.*No files were changed/);
      expect(fs.readdirSync(env.POIMEN_HOME!)).toEqual([]);
    });
  }

  it("still rejects userinfo credentials (preserved behavior)", async () => {
    const r = repo();
    const env = isolatedEnv();
    for (const sourceUrl of ["https://user:pw@example.test/skill", "https://tok3n@example.test/skill"]) {
      await expect(runSkillAddCommand(r, { scope: "global", path: skillSource(), name: "Url Skill", sourceUrl, dryRun: true, yes: false } as any, makeDeps().deps, noPrompts, env)).rejects.toThrow(/remove credentials/);
    }
  });

  it("strips ordinary query/fragment from stored provenance and tells the user", async () => {
    const r = repo();
    const env = isolatedEnv();
    const sourceUrl = "HTTPS://Example.TEST/skills/a‮b?ref=main&path=skills/demo&author=me#L10";
    const t = makeDeps();
    expect(await runSkillAddCommand(r, { scope: "global", path: skillSource(), name: "Url Skill", sourceUrl, dryRun: false, yes: true } as any, t.deps, noPrompts, env)).toBe(0);
    const stored = readSkill("global", "url-skill", r, undefined, env)!.meta.source?.upstream_url;
    expect(stored).toBe("https://example.test/skills/a%E2%80%AEb");
    const out = t.output.join("\n");
    expect(out).toContain("query string and fragment were removed");
    expect(out).not.toContain("ref=main");
    expect(out).not.toContain("L10");
  });

  // F11: nested query-in-fragment credentials must not be persisted or printed.
  const nestedRejected = [
    "https://example.invalid/#state=x?access_token=dummy",
    "https://example.invalid/#access_token=x",
    "https://example.invalid/?a=1#b?token=2",
    "https://example.invalid/#/path?key=3",
  ];
  for (const sourceUrl of nestedRejected) {
    it(`rejects nested credential ${sourceUrl} with zero writes and no echo`, async () => {
      const r = repo();
      const env = isolatedEnv();
      const t = makeDeps();
      await expect(runSkillAddCommand(r, { scope: "global", path: skillSource(), name: "Url Skill", sourceUrl, dryRun: false, yes: true } as any, t.deps, noPrompts, env))
        .rejects.toThrow(/remove credential-bearing query or fragment parameters.*No files were changed/);
      expect(fs.readdirSync(env.POIMEN_HOME!)).toEqual([]);
      expect(t.output.join("\n")).not.toMatch(/dummy|=x|=2|=3/);
    });
  }

  it("strips non-credential nested fragment/query content completely", async () => {
    const r = repo();
    const env = isolatedEnv();
    expect(await runSkillAddCommand(r, { scope: "global", path: skillSource(), name: "Url Skill", sourceUrl: "https://example.test/repo/skill?a=1#b?c=2", dryRun: false, yes: true } as any, makeDeps().deps, noPrompts, env)).toBe(0);
    expect(readSkill("global", "url-skill", r, undefined, env)!.meta.source?.upstream_url).toBe("https://example.test/repo/skill");
    const yaml = fs.readFileSync(path.join(env.POIMEN_HOME!, "skills/url-skill/skill.yaml"), "utf8");
    expect(yaml).not.toMatch(/[?#]/);
  });

  it("rejects non-http(s) URL schemes", async () => {
    const r = repo();
    const env = isolatedEnv();
    for (const sourceUrl of ["file:///etc/passwd", "ftp://example.test/x", "javascript://x/%0aalert(1)"]) {
      await expect(runSkillAddCommand(r, { scope: "global", path: skillSource(), name: "Url Skill", sourceUrl, dryRun: true, yes: false } as any, makeDeps().deps, noPrompts, env)).rejects.toThrow(/only http\(s\)/);
    }
  });
});
