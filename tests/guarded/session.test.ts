import * as assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, describe, it } from "../test-api.js";
import { readSessionChanges, runSession, type SessionAction, type SessionOptions } from "../../src/guarded/session.js";
import { guardedGitEnvironment, repositoryDirectory } from "../../src/guarded/publication.js";
import { syncPlan } from "../../src/guarded/sync.js";
import { transaction } from "../../src/guarded/session-store.js";

const temp: string[] = [];
afterEach(() => { while (temp.length) rmSync(temp.pop()!, { recursive: true, force: true }); });

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "poimen-session-"));
  temp.push(dir);
  const root = join(dir, "repo");
  const storage = join(dir, "private");
  mkdirSync(join(root, "src"), { recursive: true });
  function git(...args: string[]) {
    return execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  }
  git("init", "-q", "-b", "dev");
  git("config", "user.name", "Fixture");
  git("config", "user.email", "fixture@example.com");
  git("config", "commit.gpgSign", "false");
  git("config", "core.autocrlf", "false");
  writeFileSync(join(root, "src/base"), "base");
  git("add", ".");
  git("commit", "-qm", "Base");
  const options: SessionOptions = {
    role: "host", owner: "codex", scope: ["src"], intent: "Demo", policyRevision: "1",
    validate: () => {},
  };
  function run(action: SessionAction, overrides: Partial<SessionOptions> = {}) {
    return runSession(root, storage, action, { ...options, ...overrides });
  }
  const initial = run("start").status!;
  options.session = initial.session;
  options.generation = initial.generation;
  function accept(paths?: string[]) {
    const { digest } = run("review", { paths });
    const result = run("accept", { paths, digest });
    assert.deepEqual(run("accept", { paths, digest }), { ...result, digest });
    return result.status!.milestones.at(-1)!.id;
  }
  return { root, storage, options, run, git, initial, accept };
}

const login = { path: "src/login", content: "login" };
const hint = { path: "src/hint", content: "hint", dependsOn: [login.path] };
const theme = { path: "src/theme", content: "dark" };

describe("Guarded Iterate", () => {
  it("serializes generation changes and refuses a superseded agent or checkpoint", () => {
    const { run, initial, options, root, storage } = fixture();
    const agent = { ...options, role: "agent" as const };
    assert.throws(() => run("list", agent), /human/);
    assert.throws(() => run("accept", agent), /human/);
    assert.throws(() => run("write", { ...agent, scope: ["."], changes: [{ path: "other", content: "x" }] }), /scope/);
    const step = run("write", { ...agent, changes: [login] }).status!;
    assert.throws(() => run("write", { ...agent, expectedCheckpoint: initial.checkpoint, changes: [theme] }), /Checkpoint/);
    const pause = run("pause").status!;
    assert.throws(() => readSessionChanges(root, storage, agent), /generation/);
    const transfer = run("transfer", { to: "claude-code", generation: pause.generation }).status!;
    assert.throws(() => run("resume", { generation: pause.generation }), /generation/);
    assert.throws(() => run("write", { ...agent, generation: transfer.generation, changes: [theme] }), /own/);
    assert.equal(transfer.checkpoint, step.checkpoint);
    assert.equal(transfer.intent, initial.intent);
    assert.deepEqual(readSessionChanges(root, storage, { ...agent, owner: transfer.owner, generation: transfer.generation }), [login]);
    assert.throws(() => run("write", { ...agent, changes: [hint] }), /generation/);
    assert.equal(run("list").sessions!.length, 1);
    const other = fixture();
    assert.throws(() => runSession(other.root, storage, "status", options), /Unknown/);
  });

  it("rechecks restore policy, dependencies, exact approvals and accepted content", () => {
    const { run, initial, accept, options } = fixture();
    const first = run("write", { changes: [login] }).status!;
    const second = run("write", { changes: [hint, theme] }).status!;
    assert.throws(() => run("undo", { paths: [login.path] }), /dependency/);
    assert.throws(() => run("review", { paths: [hint.path] }), /dependencies/);
    const changed = { policyRevision: "2", validate: (p: string) => { if (p === theme.path) throw new Error("policy"); } };
    assert.throws(() => run("restore", { ...changed, checkpoint: first.checkpoint }), /Resume/);
    run("restore", { checkpoint: first.checkpoint });
    options.generation = run("resume", changed).status!.generation;
    assert.throws(() => run("restore", { ...changed, checkpoint: second.checkpoint }), /policy/);
    options.generation = run("resume").status!.generation;
    const stale = run("review").digest;
    run("restore", { checkpoint: second.checkpoint });
    assert.throws(() => run("accept", { digest: stale }), /fresh/);
    const digest = run("review", { paths: [login.path] }).digest;
    assert.throws(() => run("accept", { digest }), /fresh/);
    assert.throws(() => run("accept", { digest, paths: [login.path], policyRevision: "2" }), /fresh/);
    accept([login.path]);
    assert.throws(() => run("undo", { paths: [login.path] }), /pending/);
    assert.throws(() => run("restore", { checkpoint: initial.checkpoint }), /accepted/);
    assert.deepEqual(run("undo", { paths: [hint.path] }).status!.pending, [theme.path]);
    assert.throws(() => run("end"), /pending/);
    const discarded = run("discard").status!;
    assert.deepEqual(discarded.accepted, [login.path]);
    assert.deepEqual(discarded.pending, []);
    assert.throws(() => run("resume", { generation: discarded.generation }), /archived/);
  });

  it("publishes via isolated indexes, preserves a dirty checkout, and rebuilds after a squash", () => {
    const { run, git, root, accept } = fixture();
    run("write", { changes: [login, theme] });
    const a = accept([login.path]);
    const b = accept();
    const head = git("rev-parse", "HEAD");
    git("switch", "-qc", "developer");
    writeFileSync(join(root, "src/base"), "staged");
    git("add", "src/base");
    writeFileSync(join(root, "src/login"), "untracked");
    writeFileSync(join(root, "src/base"), "working");
    const index = readFileSync(join(root, ".git/index"));
    const marker = join(root, "executed");
    const hook = join(root, ".git/hooks/reference-transaction");
    writeFileSync(hook, "#!/bin/sh\ntouch executed\nexit 1\n");
    chmodSync(hook, 0o755);
    git("config", "filter.probe.clean", "touch executed && cat");
    writeFileSync(join(root, ".gitattributes"), "* filter=probe\n");
    const review = run("review", { milestone: a });
    assert.throws(() => run("publish", { milestone: a, digest: "wrong" }), /fresh/);
    const published = run("publish", { milestone: a, digest: review.digest });
    assert.equal(run("publish", { milestone: a, digest: review.digest }).commit, published.commit);
    assert.equal(git("show", published.branch + ":src/login"), "login");
    assert.equal(git("diff", "--name-only", head, published.commit!), login.path);
    assert.throws(() => run("review", { milestone: b }), /integration/);
    assert.ok(!existsSync(marker));
    rmSync(hook);
    const tree = git("rev-parse", published.commit + "^{tree}");
    const squash = git("commit-tree", tree, "-p", head, "-m", "squash");
    git("update-ref", "refs/heads/dev", squash, head);
    const rebuilt = run("review", { milestone: b });
    const drift = git("commit-tree", tree, "-p", squash, "-m", "drift");
    git("update-ref", "refs/heads/dev", drift, squash);
    assert.throws(() => run("publish", { milestone: b, digest: rebuilt.digest }), /fresh/);
    const next = run("publish", { milestone: b, digest: run("review", { milestone: b }).digest });
    assert.equal(git("diff", "--name-only", drift, next.commit!), theme.path);
    assert.equal(git("rev-parse", published.branch!), published.commit);
    assert.equal(git("rev-parse", "HEAD"), head);
    assert.deepEqual(readFileSync(join(root, ".git/index")), index);
    assert.equal(readFileSync(join(root, "src/base"), "utf8"), "working");
    assert.equal(readFileSync(join(root, "src/login"), "utf8"), "untracked");
    assert.ok(!existsSync(marker));
  });
});

it("rolls back an interrupted SQLite writer and admits only one concurrent handoff", async () => {
  const { run, initial, storage, root } = fixture();
  const module = (name: string) => JSON.stringify(new URL("../../src/guarded/" + name + ".js", import.meta.url).href);
  const command = (script: string) => ["--input-type=module", "-e", script, "--", root, storage, initial.session];
  const crash = spawnSync(process.execPath, command([
    "import {transaction} from " + module("session-store"),
    "import {realpathSync} from 'node:fs'",
    "const [,root,storage,id] = process.argv",
    "transaction(realpathSync(root), storage, store => { const state = store.get(id); state.owner = 'uncommitted'; store.save(state); process.exit(55) })",
  ].join(";\n")));
  assert.equal(crash.status, 55, crash.stderr.toString());
  assert.equal(run("status").status!.owner, "codex");
  const paused = run("pause").status!;
  const results = await Promise.all(["claude-code", "gemini-cli"].map(async to => {
    const child = spawn(process.execPath, command([
      "import {runSession} from " + module("session"),
      "const [,root,storage,session] = process.argv",
      "const opts = " + JSON.stringify({ role: "host", to, generation: paused.generation, policyRevision: "1" }),
      "try {runSession(root,storage,'transfer',{...opts,session,validate:()=>{}})} catch(e) {if(!/generation/.test(e.message))throw e; process.exitCode=42}",
    ].join(";\n")), { stdio: ["ignore", "ignore", "inherit"] });
    return (await once(child, "exit"))[0];
  }));
  assert.deepEqual(results.sort(), [0, 42]);
  const status = run("status").status!;
  assert.equal(status.policyRevision, "1");
  assert.equal(status.generation, paused.generation + 1);
  assert.equal(status.checkpoint, paused.checkpoint);
});

it("refuses changed policy, branch drift at commit time and a pre-existing review ref", () => {
  const { run, git, accept, initial } = fixture();
  const stale = () => { throw new Error("policy changed"); };
  assert.throws(() => run("write", { changes: [theme], checkPolicy: stale }), /policy changed/);
  assert.equal(run("status").status!.checkpoint, initial.checkpoint);
  run("write", { changes: [theme] });
  const milestone = accept();
  const { digest, branch } = run("review", { milestone });
  const tree = git("rev-parse", "HEAD^{tree}");
  const next = git("commit-tree", tree, "-p", initial.base, "-m", "drift");
  const checkPolicy = () => { git("update-ref", "refs/heads/dev", next, initial.base); };
  assert.throws(() => run("publish", { milestone, digest, checkPolicy }), /update-ref/);
  assert.equal(git("branch", "--list", branch!), "");
  git("branch", branch!, next);
  assert.throws(() => run("review", { milestone }), /exists/);
  assert.equal(git("rev-parse", branch!), next);
  assert.equal(run("status").status!.milestones[0]!.commit, undefined);
});

it("follows the origin default tracking tip and uses it for text deletions", () => {
  const { run, options, git, root } = fixture();
  const base = git("rev-parse", "HEAD");
  git("update-ref", "refs/remotes/origin/dev", base);
  git("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/dev");
  git("switch", "-qc", "feature");
  writeFileSync(join(root, "src/base"), "unrelated local edit");
  git("commit", "-qam", "feature");
  const started = run("start").status!;
  assert.equal(started.base, base);
  options.session = started.session;
  run("write", { changes: [{ path: "src/base", content: null }] });
  const { digest } = run("review");
  const milestone = run("accept", { digest }).milestone!;
  const prepared = run("review", { milestone });
  const { commit } = run("publish", { milestone, digest: prepared.digest });
  assert.equal(git("rev-parse", commit + "^"), base);
  assert.equal(git("ls-tree", commit!, "src/base"), "");
  assert.equal(readFileSync(join(root, "src/base"), "utf8"), "unrelated local edit");
});

it("blocks path aliases against the original base, other proposals and rebuilt publication base", () => {
  const { run, git, root, accept, options } = fixture();
  writeFileSync(join(root, "src/Café"), "base");
  mkdirSync(join(root, "src/Component"));
  writeFileSync(join(root, "src/Component/a"), "a");
  git("-c", "core.precomposeunicode=true", "add", "src");
  git("commit", "-qm", "Case and Unicode");
  options.session = run("start").status!.session;
  for (const path of ["src/BASE", "src/Cafe\u0301", "src/component/b"]) {
    assert.throws(() => run("write", { changes: [{ path, content: "new" }] }), /alias/);
  }
  assert.throws(() => run("write", { changes: [
    { path: "src/Foo/a", content: "a" }, { path: "src/foo/b", content: "b" },
  ] }), /alias/);
  run("write", { changes: [login] });
  const milestone = accept();
  const review = run("review", { milestone });
  writeFileSync(join(root, "src/Login"), "upstream");
  git("add", "src/Login");
  git("commit", "-qm", "Collision");
  assert.throws(() => run("publish", { milestone, digest: review.digest }), /alias/);
  assert.throws(() => run("review", { milestone }), /alias/);
  assert.equal(git("branch", "--list", review.branch!), "");
});

it("reports staged-only and executable changes through a canonical root without filters or checkout updates", () => {
  const { run, git, root, accept } = fixture();
  const alias = root + "-alias";
  symlinkSync(root, alias, "junction");
  assert.equal(repositoryDirectory(alias), repositoryDirectory(root));
  const file = join(root, "src/base");
  run("write", { changes: [{ path: "src/base", content: "published" }] });
  const milestone = accept();
  const { digest } = run("review", { milestone });
  const { status } = run("publish", { milestone, digest });
  const blockers = () => syncPlan(alias, status!, milestone).blockers;
  assert.deepEqual(blockers(), []);
  if (process.platform !== "win32") {
    chmodSync(file, 0o755);
    assert.match(blockers().join(), /mode/);
    chmodSync(file, 0o644);
  }
  writeFileSync(file, "staged only");
  git("add", "src/base");
  writeFileSync(file, "base");
  const index = readFileSync(join(root, ".git/index"));
  git("config", "filter.probe.clean", "touch executed && cat");
  git("config", "core.fsmonitor", "touch executed");
  writeFileSync(join(root, ".gitattributes"), "* filter=probe\n");
  assert.match(blockers().join(), /index differs/);
  assert.deepEqual(readFileSync(join(root, ".git/index")), index);
  assert.equal(readFileSync(file, "utf8"), "base");
  assert.equal(existsSync(join(root, "executed")), false);
});

it("requires explicit revalidation on drift and keeps ended sessions closed during publication", () => {
  const { run, git, accept, options } = fixture();
  const { checkpoint } = run("write", { changes: [login] }).status!;
  const milestone = accept();
  const reviewed = run("review", { milestone });
  options.policyRevision = "2";
  for (const action of ["write", "checkpoint", "restore", "undo", "accept", "transfer", "publish"] as const) {
    assert.throws(() => run(action, {
      checkpoint, changes: [theme], to: "claude-code", milestone, digest: reviewed.digest,
    }), /Resume/);
  }
  options.generation = run("pause").status!.generation;
  assert.throws(() => run("publish", { milestone, digest: reviewed.digest }), /paused/);
  assert.throws(() => run("resume", { validate: () => { throw new Error("denied"); } }), /denied/);
  assert.equal(run("status").status!.phase, "paused");
  options.generation = run("end").status!.generation;
  assert.throws(() => run("publish", { milestone, digest: reviewed.digest }), /Resume/);
  const revalidated = run("resume").status!;
  assert.equal(revalidated.phase, "ended");
  assert.equal(revalidated.policyRevision, "2");
  assert.notEqual(revalidated.checkpoint, checkpoint);
  options.generation = revalidated.generation;
  assert.throws(() => run("write", { changes: [theme] }), /archived/);
  assert.throws(() => run("publish", { milestone, digest: reviewed.digest }), /fresh/);
  const { digest } = run("review", { milestone });
  const published = run("publish", { milestone, digest });
  assert.equal(git("show", published.branch + ":src/login"), "login");
  assert.equal(run("publish", { milestone, digest, policyRevision: "3" }).commit, published.commit);
});

it("discards only pending work and checks the selected base even with no origin HEAD", () => {
  const { run, options, accept, git, root } = fixture();
  git("branch", "chosen");
  git("remote", "add", "origin", root);
  options.session = run("start", { branch: "chosen" }).status!.session;
  run("write", { changes: [login, theme] });
  const milestone = accept([login.path]);
  const discarded = run("discard").status!;
  assert.deepEqual(discarded.accepted, [login.path]);
  assert.deepEqual(discarded.pending, []);
  options.generation = discarded.generation;
  const review = run("review", { milestone });
  const result = run("publish", { milestone, digest: review.digest });
  const inspection = syncPlan(root, result.status!, milestone);
  assert.equal(inspection.defaultRef, "refs/heads/chosen");
  assert.equal(inspection.defaultCommit, git("rev-parse", "chosen"));
  assert.deepEqual(inspection.paths.map(file => file.path), [login.path]);
  assert.throws(() => run("write", { changes: [theme] }), /archived/);
});

it("recovers interrupted publication only from an exact direct review tip", () => {
  const { run, git, root, storage, options, accept } = fixture();
  run("write", { changes: [login] });
  const milestone = accept();
  const { digest, branch } = run("review", { milestone });
  const checkPolicy = () => { throw new Error("drift"); };
  assert.throws(() => run("publish", { milestone, digest, checkPolicy }), /drift/);
  const prepared = transaction(root, storage, store => store.get(options.session!).milestones[0]!.prepared!);
  assert.equal(git("branch", "--list", branch!), "");
  const ref = "refs/heads/" + branch;
  git("symbolic-ref", ref, "refs/heads/missing");
  assert.throws(() => run("publish", { milestone, digest }), /exists/);
  assert.equal(git("symbolic-ref", ref), "refs/heads/missing");
  git("branch", "missing", prepared.commit);
  assert.equal(run("status").status!.milestones[0]!.commit, undefined);
  git("symbolic-ref", "--delete", ref);
  git("update-ref", ref, prepared.commit);
  const recovered = run("status").status!;
  assert.equal(recovered.milestones[0]!.commit, prepared.commit);
  assert.equal(run("publish", { milestone, digest }).commit, prepared.commit);
  assert.equal(run("status").status!.revision, recovered.revision);
});

it("bounds cumulative overlay and history before saving and leaves room for recovery", () => {
  const { run, options } = fixture();
  assert.throws(() => run("start", { intent: "x".repeat(8193) }), /intent/);
  assert.throws(() => run("checkpoint", { label: "💡".repeat(129) }), /label/);
  const changes = Array.from({ length: 4 }, (_, i) => ({ path: "src/part" + i, content: "A".repeat(256 * 1024) }));
  const first = run("write", { changes }).status!;
  assert.throws(() => run("write", { changes: changes.map(c => ({ ...c, path: c.path + "-next" })) }), /overlay/);
  assert.equal(run("status").status!.checkpoint, first.checkpoint);
  let last = first;
  for (let i = 1; i < 15; i++) last = run("checkpoint").status!;
  assert.throws(() => run("checkpoint"), /history size limit/);
  assert.equal(run("status").status!.checkpoint, last.checkpoint);
  options.generation = run("pause").status!.generation;
  options.generation = run("resume").status!.generation;
  assert.deepEqual(run("undo").status!.pending, []);
  assert.equal(run("end").status!.phase, "ended");
});

it("revalidates a nearly full session without growing history and can recover a legacy full session", () => {
  const { run, options, accept, root, storage } = fixture();
  const changes = Array.from({ length: 7 }, (_, i) => ({ path: "src/part" + i, content: "A".repeat(256 * 1024) }));
  run("write", { changes });
  accept();
  run("write", { changes: [{ path: "src/part0", content: "B".repeat(256 * 1024) }] });
  for (let i = 0; i < 5; i++) run("checkpoint");
  const before = run("status").status!;
  for (let i = 0; i < 4; i++) {
    options.policyRevision = "new-policy-" + i;
    const resumed = run("resume").status!;
    options.generation = resumed.generation;
    assert.equal(resumed.policyRevision, options.policyRevision);
    assert.deepEqual(resumed.checkpoints, before.checkpoints);
  }
  transaction(root, storage, store => {
    const s = store.get(options.session!);
    for (let i = 0; i < 4; i++) {
      s.history.push({ ...s.history.at(-1)!, id: "legacy-" + i, label: "Revalidated policy" });
    }
    store.save(s, true);
  });
  assert.deepEqual(run("undo").status!.pending, []);
  assert.equal(run("discard").status!.phase, "ended");
  const archived = run("status").status!;
  assert.equal(archived.checkpoints.length, before.checkpoints.length + 6);
  assert.deepEqual(archived.accepted, changes.map(c => c.path));
  assert.deepEqual(archived.pending, []);
});

it("uses Git's portable null device and reports bounded diagnostics without repository paths", () => {
  assert.equal(guardedGitEnvironment().GIT_CONFIG_GLOBAL, "/dev/null");
  const { root } = fixture();
  const config = join(root, ".git/config");
  writeFileSync(config, "[private-repository-name\n");
  assert.throws(() => repositoryDirectory(root), (error: Error) => {
    assert.match(error.message, /^Guarded Git rev-parse failed \(config:\d+\)/);
    assert.ok(!error.message.includes(root) && !error.message.includes("private-repository-name"));
    return true;
  });
});
