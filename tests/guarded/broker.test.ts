import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "../test-api.js";
import { createBroker } from "../../src/guarded/broker.js";
import { clients, installation, localSetup } from "../../src/guarded/local.js";
import { authority } from "../../src/guarded/policy.js";
import { runSession } from "../../src/guarded/session.js";
import { workerArgs, localEndpoint } from "../../src/guarded/launch.js";
import { providerRoute } from "../../src/guarded/relay.js";
import { workflowContext } from "../../src/guarded/workflow.js";
import { syncPlan } from "../../src/guarded/sync.js";

test("private installation and one-use authorization survive handoff without touching the checkout", t => {
  const dir = mkdtempSync(join(tmpdir(), "poimen-broker-"));
  const home = process.env.POIMEN_HOME;
  t.after(() => {
    if (home === undefined) delete process.env.POIMEN_HOME;
    else process.env.POIMEN_HOME = home;
    rmSync(dir, { recursive: true, force: true });
  });
  const root = join(dir, "repo");
  mkdirSync(join(root, "src"), { recursive: true });
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  git("init", "-q", "-b", "main");
  for (const folder of [".agents", ".codex", ".claude", ".gemini"]) {
    mkdirSync(join(root, folder));
    writeFileSync(join(root, folder, "settings.json"), "unchanged");
  }
  writeFileSync(join(root, "src/a"), "base");
  writeFileSync(join(root, "src/.env"), "hidden");
  git("add", ".");
  git("-c", "user.name=Fixture", "-c", "user.email=test@example.org", "-c", "commit.gpgSign=false", "commit", "-qm", "base");
  process.env.POIMEN_HOME = join(root, "state");
  assert.throws(() => localSetup(root, {}), /outside/);
  process.env.POIMEN_HOME = join(dir, "state");
  assert.equal(localSetup(root, { dryRun: true }).changed, true);
  assert.throws(() => installation(root), /setup/);
  assert.deepEqual(localSetup(root, {}).agents, clients);
  assert.equal(localSetup(root, {}, true).changed, false);
  const project = installation(root);
  assert.throws(() => workflowContext(project, "implementation", { agent:"codex" }, []), /task/);
  assert.throws(() => workflowContext(project, "testing", { agent:"codex", edit:true }, []), /cannot write/);
  const { policyRevision, validate } = authority(project);
  const host = { policyRevision, validate, role: "host" as const };
  const { session, generation, owner } = runSession(root, project.storage, "start", {
    ...host, owner: "codex", intent: "fixture", scope: ["src"],
  }).status!;
  const binding = { session, generation, owner };
  const broker = createBroker(root, binding, true);
  assert.deepEqual((broker({ action: "index" }) as any).paths, ["src/a"]);
  for (const path of ["src/.env", "src/../other", ".git/config", "other", "src/AGENTS.md"]) {
    assert.throws(() => broker({ action: "read", paths: [path] }));
  }
  const read = () => broker({ action: "read", paths: ["src/a"] }) as any;
  const changes = [{ path: "src/a", content: "export const a = 2" }];
  const proposal = { action: "propose", receipt: read().receipt, changes };
  assert.throws(() => createBroker(root, binding, false)(proposal), /read-only/);
  assert.throws(() => broker({ ...proposal, changes: [{ path: "src/b", content: "b" }] }), /targets?|paths/);
  assert.throws(() => broker(proposal), /again/);
  const stale = read().receipt;
  broker({ ...proposal, receipt: read().receipt });
  assert.throws(() => broker({ ...proposal, receipt: stale }), /again/);
  assert.deepEqual(read().draftFacts[0].declarations, ["export const a"]);
  const receipt = read().receipt;
  const next = runSession(root, project.storage, "transfer", { ...host, session, generation, to: "gemini-cli" }).status!;
  assert.throws(() => broker({ ...proposal, receipt }), /generation|own/);
  const args = { ...host, session, generation: next.generation };
  const digest = runSession(root, project.storage, "review", args).digest;
  const { milestone } = runSession(root, project.storage, "accept", { ...args, digest });
  const review = runSession(root, project.storage, "review", { ...args, milestone });
  const published = runSession(root, project.storage, "publish", { ...args, milestone, digest: review.digest });
  assert.equal(git("status", "--porcelain"), "");
  writeFileSync(join(root, "src/a"), "unsaved elsewhere");
  assert.equal(syncPlan(project.root, published.status!, milestone!).blockers.length, 1);
  assert.equal(readFileSync(join(root, "src/a"), "utf8"), "unsaved elsewhere");
});

test("isolated worker forbids host mounts, unpinned images and arbitrary upstream URLs", () => {
  assert.throws(() => workerArgs("latest", "worker", ""));
  for (const host of ["tcp://localhost:2375", "ssh://server", "unix://external/socket", "unix:///tmp/socket?remote"]) {
    assert.throws(() => localEndpoint(host), /local Docker/);
  }
  const local = process.platform === "win32" ? "npipe:////./pipe/docker_engine" : "unix:///var/run/docker.sock";
  assert.equal(localEndpoint(local), local);
  const args = workerArgs("sha256:" + "b".repeat(64), "worker", "fixture");
  for (const flag of ["--read-only", "--network=none", "--pull=never", "--cap-drop=ALL"]) assert.ok(args.includes(flag));
  assert.equal(args.some(s => s.startsWith("--mount") || s.startsWith("-v")), false);
  for (const client of clients) {
    for (const route of ["https://example.com/", "/v1/responses?url=file", "/v1/models/../key:countTokens"]) {
      assert.throws(() => providerRoute(client, route));
    }
  }
  assert.equal(providerRoute("gemini-cli", "/v1beta/models/gemini-3:streamGenerateContent").search, "?alt=sse");
});
