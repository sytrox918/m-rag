import { test } from "node:test";
import assert from "node:assert/strict";
import { projectMap } from "../src/app/map-topics.ts";

const topic = (title, document_id, parents = []) => ({
  title,
  ref: { document_id, unit_id: title },
  parents,
  mastery: 0.2,
});
test("Source maps fold spelling variants, redirect prerequisites and filter bridges", () => {
  const data = {
    a: topic("Byte pair encoding (BPE)", "first"),
    b: topic("BPE", "first", ["a"]),
    c: topic("Introduction to Byte-Pair Encoding", "first"),
    d: topic("Merge rules", "first", ["b", "a", "e"]),
    e: topic("Byte pair encoding", "second"),
  };
  const m = projectMap(
    data,
    [
      { a: "a", b: "b" },
      { a: "e", b: "d" },
    ],
    "first",
  );
  assert.deepEqual(Object.keys(m.nodes), ["a", "d"]);
  assert.deepEqual(m.nodes.d.parents, ["a"]);
  assert.deepEqual(m.nodes.a.parents, []);
  assert.deepEqual(m.bridges, []);
  const combined = projectMap(data, [], "");
  assert.deepEqual(combined.members.get("a"), ["a", "b", "c", "e"]);
  assert.deepEqual(data.d.parents, ["b", "a", "e"]);
});
test("Overview includes each mapped source, prioritizes foundations and keeps formats distinct", () => {
  const data = {
    a: topic("FP16 precision", "A"),
    b: topic("FP32 precision", "A"),
    z: topic("Final lecture", "B"),
  };
  for (let i = 0; i < 25; i++) data["k" + i] = topic("Method " + i, "A", ["a"]);
  const m = projectMap(data, [], "");
  assert.equal(Object.keys(m.nodes).length, 8);
  assert.ok(m.nodes.z && m.nodes.a);
  assert.equal(Object.keys(projectMap(data, [], "A").nodes).length, 27);
  assert.deepEqual(projectMap(data, [], "missing").nodes, {});
});
