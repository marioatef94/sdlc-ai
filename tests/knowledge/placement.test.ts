import test from "node:test";
import assert from "node:assert/strict";
import { knowledgeIndexRelative, knowledgeRootFor, knowledgeRootRelative, projectDirFor } from "../../src/knowledge/placement.js";

test("knowledge placement", async (t) => {
  await t.test("standalone and control use the namespace project directory, including custom namespaces", () => {
    assert.equal(knowledgeRootRelative("standalone", projectDirFor("poimen")), ".poimen-project/knowledge");
    assert.equal(knowledgeRootRelative("control", projectDirFor("acme")), ".acme-project/knowledge");
    assert.equal(knowledgeIndexRelative("control", ".acme-project"), ".acme-project/knowledge/index.md");
  });
  await t.test("target-repo members use knowledge/ and reference-only members have none", () => {
    assert.equal(knowledgeRootRelative("member", ".poimen-project"), "knowledge");
    assert.equal(knowledgeIndexRelative("member", ".poimen-project", "target-repo"), "knowledge/index.md");
    assert.equal(knowledgeRootRelative("member", ".poimen-project", "reference-only"), null);
    assert.equal(knowledgeRootFor("/r", "member", ".poimen-project", "reference-only"), null);
  });
});
