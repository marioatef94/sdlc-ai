import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import test from "node:test";

const source = (file: string) => readFileSync(new URL("../../src/guarded/" + file + ".js", import.meta.url), "utf8");

// A synthetic agent exercises the two standalone guest programs and both
// transports. It has only a new temporary home and talks to the guest relay.
const client = `#!/usr/bin/env node
const fs = require("node:fs");
const assert = require("node:assert/strict");
const {execFileSync} = require("node:child_process");
const home = process.env.HOME;
assert.equal(process.env.PRIVATE_HOST_VALUE, undefined);
const prompt = fs.readFileSync(0, "utf8");
const cli = prompt.includes("request.mjs");
const relay = process.env.ANTHROPIC_BASE_URL || process.env.GOOGLE_GEMINI_BASE_URL ||
  fs.readFileSync(home + "/.codex/config.toml", "utf8").split('base_url = "')[1].split('/v1"')[0];
const invoke = (args, input) => execFileSync(process.execPath, [home + "/request.mjs", relay, ...args], {input, encoding:"utf8"});
if (cli) {
  assert.deepEqual(JSON.parse(invoke(["cli","index"], "")), {result:{paths:["a"]}});
  assert.deepEqual(JSON.parse(invoke(["cli"], '{"action":"read","paths":["a"]}')), {result:{receipt:"test"}});
} else {
  assert.ok(prompt.includes("poimen_session"));
  const init = {id:1,method:"initialize",params:{protocolVersion:"2025-06-18"}};
  const list = {id:2,method:"tools/list"};
  const call = {id:3,method:"tools/call",params:{name:"poimen_session",arguments:{action:"index"}}};
  const lines = invoke(["mcp"], [init,list,call].map(JSON.stringify).join("\\n")+"\\n").trim().split("\\n").map(JSON.parse);
  assert.equal(lines[0].result.protocolVersion, "2025-06-18");
  assert.equal(lines[1].result.tools[0].name, "poimen_session");
  assert.deepEqual(JSON.parse(lines[2].result.content[0].text), {result:{paths:["a"]}});
}
fetch(relay+"/v1/fixture?no=forwarding",{method:"POST",body:"{}"}).then(res=>res.text()).then(text=>console.log(text));
`;

for (const [agent, command] of [["codex", "codex"], ["claude-code", "claude"], ["gemini-cli", "gemini"]] as const) {
  for (const cli of [true, false]) {
    test(agent + " guest relay via " + (cli ? "CLI" : "MCP"), { skip: process.platform === "win32" }, async () => {
      const home = mkdtempSync(join(tmpdir(), "poimen-guest-"));
      writeFileSync(join(home, command), client, { mode: 0o700 });
      const child = spawn(process.execPath, ["--input-type=module", "--eval", source("worker")], {
        cwd: home, env: { HOME: home, PATH: home + ":" + dirname(process.execPath), PRIVATE_HOST_VALUE: "absent" },
        timeout: 15000, stdio: ["pipe", "pipe", "ignore"],
      });
      const exited = once(child, "close");
      const send = (frame: object) => child.stdin.write(JSON.stringify(frame) + "\n");
      child.stdin.on("error", () => {});
      try {
        send({ agent, cli, helper: source("request"), prompt: "Guest fixture" });
        const actions = [];
        let output = "";
        for await (const line of createInterface({ input: child.stdout })) {
          const { id, route, body, text } = JSON.parse(line);
          if (text !== undefined) { output += text; continue; }
          if (route === "/poimen") {
            actions.push(body.action);
            const result = body.action === "index" ? { paths: ["a"] } : { receipt: "test" };
            send({ id, status: 200, mime: "application/json", data: Buffer.from(JSON.stringify({ result })).toString("base64"), end: true });
          } else {
            assert.equal(route, "/v1/fixture");
            send({ id, status: 200, mime: "text/event-stream" });
            for (const part of ["stream", "ed"]) send({ id, data: Buffer.from(part).toString("base64") });
            send({ id, end: true });
          }
        }
        assert.equal((await exited)[0], 0);
        assert.deepEqual(actions, cli ? ["index", "read"] : ["index"]);
        assert.equal(output.trim(), "streamed");
      } finally {
        if (child.exitCode === null && child.signalCode === null) child.kill();
        await exited;
        rmSync(home, { recursive: true, force: true });
      }
    });
  }
}
