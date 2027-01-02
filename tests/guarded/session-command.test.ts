import * as assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test } from "../test-api.js";

test("Guarded CLI requires a fresh checkpoint, ownership generation and interactive human decisions", t => {
  const dir = mkdtempSync(join(tmpdir(), "poimen-guarded-cli-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "repo");
  mkdirSync(root);
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root });
  git("init", "-q", "-b", "main");
  writeFileSync(join(root, "readme"), "base");
  git("add", ".");
  git("-c", "user.name=Fixture", "-c", "user.email=test@example.org", "-c", "commit.gpgSign=false", "commit", "-qm", "base");
  const module = (name: string) => JSON.stringify(new URL("../../src/" + name + ".js", import.meta.url).href);
  const script = [
    "import {PoimenCommand} from " + module("cli-routing"),
    "import {localSetup} from " + module("guarded/local"),
    "import {registerIterate} from " + module("commands/iterate-command"),
    "import {registerGuarded} from " + module("commands/guarded-command"),
    "localSetup(process.cwd(), {})",
    "const program = new PoimenCommand().name('poimen')",
    "registerIterate(program)",
    "registerGuarded(program,{out:console.log,isInteractive:()=>false})",
    "try {await program.parseAsync(['node','poimen','iterate',...process.argv.slice(1)])} catch(e) {console.error(e.message);process.exitCode=1}",
  ].join(";\n");
  function cli(args: string[], input?: string, failure?: RegExp) {
    const result = spawnSync(process.execPath, ["--input-type=module", "-e", script, "--", ...args], {
      cwd: root, input, encoding: "utf8", env: { ...process.env, POIMEN_HOME: join(dir, "home") },
    });
    if (failure) {
      assert.equal(result.status, 1);
      assert.match(result.stderr, failure);
      return;
    }
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  }
  const { status } = cli(["start", "--agent", "codex", "--intent", "Test", "--scope", "src"]);
  const session = ["--session", status.session];
  const args = [...session, "--generation", "1"];
  const changes = JSON.stringify([{ path: "src/app", content: "hello" }]);
  const proposal = ["propose", ...args, "--expected-checkpoint", status.checkpoint];
  cli(proposal, changes);
  cli(proposal, changes, /Checkpoint/);
  const review = cli(["review", ...session]);
  assert.deepEqual(review.changes, JSON.parse(changes));
  cli(["accept", ...args, "--digest", review.digest], undefined, /human-only|coding-agent/);
  cli(["transfer", ...args, "--agent", "gemini-cli"], undefined, /human-only|coding-agent/);
  cli(["discard", ...args], undefined, /human-only|coding-agent/);
  cli(["undo", ...args, "--paths", "src/app"]);
  cli(["end", ...session], undefined, /generation/);
  cli(["end", ...args]);
  assert.equal(cli(["status", ...session]).status.phase, "ended");
});
