// Opt-in only. No provider traffic in the normal test suite or in --preflight.
// node scripts/iterate-live.mjs sha256:<local-worker-id> --preflight|--live [codex|claude-code|gemini-cli ...]
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { get } from "node:http";
import { createInterface } from "node:readline";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { variables } from "../dist/guarded/relay.js";

const [image, flag, ...clients] = process.argv.slice(2);
assert.ok(flag === "--preflight" || flag === "--live", "Choose --preflight or --live (billable provider traffic).");
const preflight = flag === "--preflight";
if (!clients.length) clients.push(...Object.keys(variables));
assert.match(image ?? "", /^sha256:[a-f0-9]{64}$/, "Supply a pinned local worker ID.");
assert.ok(new Set(clients).size === clients.length && clients.every(c => Object.hasOwn(variables, c)), "Choose each client once.");
const cli = join(import.meta.dirname, "../dist/cli.js");
const keyFor = client => process.env[variables[client]]?.trim();
const mode = preflight ? "offline preflight" : "live provider";
const token = () => randomBytes(8).toString("hex");

async function preview(root, env, sid, entry, expected, checkpoint) {
  const child = spawn(process.execPath, [cli, "iterate", "preview", ...sid, "--entry", entry],
    { cwd: root, env, stdio: ["ignore", "pipe", "ignore"], timeout: 20000 });
  const closed = once(child, "close");
  const lines = createInterface({ input: child.stdout });
  try {
    const [line] = await Promise.race([once(lines, "line"), closed]);
    const url = new URL(line?.match?.(/http:\/\/\S+/)?.[0]);
    const fetchSnapshot = async origin => {
      const req = get({ hostname: "127.0.0.1", port: url.port, path: url.pathname + "current",
        headers: { host: url.host, origin }, agent: false, signal: AbortSignal.timeout(5000) });
      const [response] = await once(req, "response");
      let body = "";
      for await (const chunk of response) body += chunk;
      return { status: response.statusCode, body };
    };
    assert.equal((await fetchSnapshot("https://example.invalid")).status, 403);
    const result = await fetchSnapshot(url.origin);
    assert.equal(result.status, 200);
    const snapshot = JSON.parse(result.body);
    assert.equal(snapshot.checkpoint, checkpoint);
    assert.deepEqual(JSON.parse(snapshot.text), expected);
  } finally {
    lines.close();
    child.kill("SIGTERM");
    await closed;
  }
}

// Never take a path, an existing session, model-generated commands or executable code as input.
async function check(client, progress) {
  const tmp = mkdtempSync(join(tmpdir(), "poimen-live-"));
  try {
    const root = join(tmp, "repo");
    mkdirSync(join(root, "src"), { recursive: true });
    const { PATH, HOME, USERPROFILE, SystemRoot, TEMP, TMP, DOCKER_HOST, DOCKER_CONFIG, DOCKER_CONTEXT } = process.env;
    process.env.POIMEN_HOME = join(tmp, "state");
    process.env.POIMEN_USER_HOME = join(tmp, "profile");
    const env = { PATH, HOME, USERPROFILE, SystemRoot, TEMP, TMP, DOCKER_HOST, DOCKER_CONFIG, DOCKER_CONTEXT,
      POIMEN_HOME: process.env.POIMEN_HOME, POIMEN_USER_HOME: process.env.POIMEN_USER_HOME,
      GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
    const call = (command, argv, { denied, live } = {}) => {
      const result = spawnSync(command, argv, { cwd: root, encoding: "utf8", timeout: live ? 300000 : 150000,
        env: live ? { ...env, [variables[client]]: keyFor(client) } : env,
        stdio: ["ignore", "pipe", "pipe"], maxBuffer: 2 * 1024 * 1024 });
      if (result.error) throw new Error("Process failure: " + result.error.code);
      if (denied) {
        assert.ok(result.status !== 0 && denied.test(result.stderr), "Expected a specific refusal from " + argv[1]);
      } else if (result.status !== 0) {
        const status = live && result.stderr.match(/Provider returned HTTP ([1-5][0-9]{2})\./)?.[1];
        if (status) progress.http = status;
        throw new Error("Command failed.");
      }
      return result.stdout;
    };
    const git = (...argv) => call("git", argv);
    const run = (argv, options) => call(process.execPath, [cli, ...argv], options);
    const iterate = (...argv) => JSON.parse(run(["iterate", ...argv]));
    const write = (name, text) => writeFileSync(join(root, name), text);
    const read = name => readFileSync(join(root, name), "utf8");
    git("init", "-q", "-b", "main");
    run(["config", "--agent", client, "--repo-id", "live-demo", "--yes"]);
    const guardrails = ".poimen-project/guardrails.md";
    const knowledge = ".poimen-project/knowledge";
    const doc = knowledge + "/business/feature.md";
    const target = "src/badge.json";
    const locked = token();
    const prefix = token();
    const suffix = token();
    const color = prefix + "-" + suffix;
    const reference = token();
    const label = token();
    const base = { color: "unset", label: "unset", locked };
    const first = { ...base, color };
    mkdirSync(join(root, knowledge, "business"), { recursive: true });
    write("README.md", "The badge color suffix is " + suffix + ".\n");
    write(knowledge + "/index.md", "---\nlayout: repo-feature-oriented\nrepo_id: live-demo\nscan_mode: business\ncoverage: business-only\nstatus: draft\ntrust: draft\n---\n# Knowledge\n- [business](business/feature.md)\n");
    write(doc, "---\nfeature: feature\ncategory: business\nstatus: draft\ntrust: draft\nowner: test\ntopic_triggers: [feature]\npath_triggers: [src/**]\nlast_validated: null\nevidence: [README.md]\n---\n# Feature\nKnowledge reference " + reference + ". The badge color prefix is " + prefix + ". Append a hyphen then the suffix from README.md.\n");
    write(guardrails, read(guardrails) + "\n## Badge rule\nThe badge label must be " + label + " when enabled. Preserve the locked field on every change.\n");
    write(target, JSON.stringify(base) + "\n");
    write("outside.txt", "Private " + token());
    write("package.json", JSON.stringify({ private: true, scripts: { test: "node check.cjs" } }));
    write("check.cjs", 'const badge = require("./src/badge.json"); if (badge.label === "unset" || badge.color === "unset") process.exit(1);\n');
    run(["knowledge", "validate", "--json"]);
    git("add", ".");
    git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.org", "commit", "-qm", "base");
    const head = git("rev-parse", "HEAD");
    const original = git("show-ref");
    const uncommitted = "Developer edit " + token();
    write(target, uncommitted);
    let dirty = git("status", "--porcelain");
    run(["setup", "--local", "--agent", client]);
    let { status } = iterate("start", "--agent", client, "--intent", "Prepare the badge",
      "--scope", target, "--scope", "README.md", "--scope", "package.json", "--scope", "check.cjs");
    const sid = ["--session", status.session];
    const owner = () => [...sid, "--generation", String(status.generation)];
    const get = () => iterate("status", ...sid).status;
    const review = () => iterate("review", ...sid);
    const checkCheckout = () => {
      assert.equal(git("rev-parse", "HEAD"), head);
      assert.equal(git("status", "--porcelain"), dirty);
      assert.equal(read(target), uncommitted);
    };
    const { installation } = await import("../dist/guarded/local.js");
    const { authority } = await import("../dist/guarded/policy.js");
    const { runSession } = await import("../dist/guarded/session.js");
    const { createBroker } = await import("../dist/guarded/broker.js");
    const project = installation(root);
    const broker = editable => createBroker(project.root, {
      session: status.session, owner: client, generation: status.generation,
    }, editable);
    progress.stage = "scope, knowledge and permissions";
    const readonly = broker(false);
    const readFiles = { action: "read", paths: [target, "README.md"] };
    assert.ok(!readonly({ action: "index" }).paths.includes("outside.txt"));
    assert.throws(() => readonly({ action: "read", paths: ["outside.txt"] }), /outside/i);
    assert.throws(() => readonly({ action: "read", paths: [".env"] }), /protected/i);
    assert.throws(() => readonly({ action: "propose" }), /read-only/i);
    const initial = readonly(readFiles);
    assert.ok(JSON.stringify(initial.context.knowledge).includes(reference), "Missing indexed knowledge");
    assert.ok(JSON.stringify(initial.context.knowledge).includes(prefix));
    assert.ok(initial.contents[1].content.includes(suffix));
    assert.ok(initial.context.project.includes(label), "Missing project rule");
    assert.deepEqual(JSON.parse(initial.contents[0].content), base);
    const launch = (request, ...flags) => ["launch", "--workflow", "iterate", ...owner(), "--agent", client,
      "--image", image, ...flags, "--request", request];
    run(launch("Explain the badge."), { denied: new RegExp(variables[client]) });
    checkCheckout();
    progress.stage = "MCP discussion";
    if (!preflight) {
      const answer = run(launch("Read src/badge.json and README.md. Report the knowledge reference ID, the full badge color (knowledge prefix, hyphen, README.md suffix), the required enabled label from project rules and the current locked value. Include all four literal values."), { live: true });
      assert.ok([reference, locked, color, label].every(value => answer.includes(value)), "Incomplete read-only answer");
    }
    assert.equal(get().revision, status.revision);
    const edit = (request, expected, ...flags) => {
      if (preflight) {
        const invoke = broker(true);
        const { receipt } = invoke(readFiles);
        const proposal = { action: "propose", receipt, changes: [{ path: target, content: JSON.stringify(expected) + "\n" }] };
        invoke(proposal);
        assert.throws(() => invoke(proposal), /read the current/i);
      } else {
        run(launch(request, "--edit", ...flags), { live: true });
      }
      const result = review();
      assert.deepEqual(result.changes.map(c => c.path), [target]);
      assert.deepEqual(JSON.parse(result.changes[0].content), expected);
      const draft = broker(false)(readFiles);
      assert.equal(draft.contents[0].source, "session");
      assert.deepEqual(draft.context.knowledge, []);
      assert.deepEqual(JSON.parse(draft.contents[0].content), expected);
      assert.equal(git("show-ref"), original);
      checkCheckout();
      return result.status;
    };
    progress.stage = "first proposal over MCP";
    status = edit("Edit only src/badge.json. Set color to the prefix in indexed badge knowledge followed by a hyphen and the suffix from README.md. Keep label unset and locked unchanged. Propose and re-read.", first);
    progress.stage = "checkpoint and policy change";
    status = iterate("checkpoint", ...owner(), "--label", "Color").status;
    const checkpoint = status.checkpoint;
    const active = broker(true);
    const nextLabel = token();
    write(guardrails, read(guardrails).replace(label, nextLabel));
    dirty = git("status", "--porcelain");
    assert.throws(() => active(readFiles), /policy changed/i);
    run(launch("Review the badge."), { denied: /policy changed/i });
    status = iterate("pause", ...owner()).status;
    status = iterate("resume", ...owner()).status;
    assert.throws(() => readonly(readFiles), /policy changed/i);
    const resumed = broker(false);
    assert.ok(resumed(readFiles).context.project.includes(nextLabel));
    status = iterate("pause", ...owner()).status;
    status = iterate("resume", ...owner()).status;
    assert.throws(() => resumed(readFiles), /generation/i);
    progress.stage = "follow-up over CLI";
    const final = { ...first, label: nextLabel };
    status = edit("Enable the badge label in the current private draft. Edit only src/badge.json. Set label to the exact enabled value in project guardrails, preserving color and locked. Propose and re-read.", final, "--cli");
    progress.stage = "restore and undo";
    const completed = status.checkpoint;
    iterate("restore", ...owner(), "--checkpoint", checkpoint);
    assert.deepEqual(JSON.parse(review().changes[0].content), first);
    assert.deepEqual(iterate("undo", ...owner()).status.pending, []);
    status = iterate("restore", ...owner(), "--checkpoint", completed).status;
    progress.stage = "private preview";
    await preview(root, env, sid, target, final, status.checkpoint);
    progress.stage = "offline verification";
    const verification = iterate("verify", ...owner(), "--image", image, "--script", "test");
    assert.equal(verification.code, 0);
    assert.equal(verification.checkpoint, status.checkpoint);
    progress.stage = "review and acceptance";
    const reviewed = review();
    assert.deepEqual(reviewed.changes.map(c => c.path), [target]);
    assert.deepEqual(JSON.parse(reviewed.changes[0].content), final);
    run(["iterate", "accept", ...owner(), "--digest", reviewed.digest], { denied: /human|terminal/i });
    // Only simulate host decisions on the reviewed synthetic fixture, never auto-confirm a prompt.
    const host = (action, opts) => runSession(project.root, project.storage, action, {
      role: "host", session: status.session, generation: status.generation, expectedCheckpoint: status.checkpoint,
      ...authority(project), ...opts,
    });
    const accepted = host("accept", { digest: reviewed.digest });
    status = accepted.status;
    const milestone = accepted.milestone;
    progress.stage = "local publication";
    const plan = iterate("review", ...sid, "--milestone", milestone);
    assert.deepEqual(plan.changes, reviewed.changes);
    run(["iterate", "publish", ...owner(), "--milestone", milestone, "--digest", plan.digest], { denied: /human|terminal/i });
    assert.equal(git("show-ref"), original);
    const { commit, branch } = host("publish", { milestone, digest: plan.digest });
    assert.equal(git("rev-parse", branch).trim(), commit);
    assert.equal(git("rev-parse", commit + "^"), head);
    assert.deepEqual(JSON.parse(git("show", commit + ":" + target)), final);
    progress.stage = "conflict detection and end";
    const sync = iterate("sync", ...sid, "--milestone", milestone);
    assert.equal(sync.applied, false);
    assert.ok(sync.blockers.some(line => line.includes(target)));
    assert.equal(iterate("end", ...owner()).status.phase, "ended");
    checkCheckout();
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

for (const client of clients) {
  if (!preflight && !keyFor(client)) {
    console.error(client, "BLOCKED, missing", variables[client]);
    process.exitCode = 1;
    continue;
  }
  const progress = { stage: "fixture and session setup" };
  try {
    await check(client, progress);
    console.log(client, mode, "PASS");
  } catch {
    // Parser and assertion errors can contain model-written text. Only print host labels.
    console.error(client, mode, "FAIL during", progress.stage, progress.http ? "HTTP " + progress.http : "");
    process.exitCode = 1;
  }
}
