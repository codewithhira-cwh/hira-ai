import test from "node:test";
import assert from "node:assert/strict";
import { evaluateRetrieval } from "../backend/services/retrieval-evaluation.js";

test("evaluation computes precision, recall, F1, MRR and hit rate at k", () => {
  const report = evaluateRetrieval([
    { query: "database migrations", relevantChunkIds: ["a", "b"], retrievedChunkIds: ["x", "a", "b"] },
    { query: "private file storage", relevantChunkIds: ["c"], retrievedChunkIds: ["c", "z"] }
  ], { k: 2 });
  assert.equal(report.caseCount, 2);
  assert.equal(report.precisionAtK, 0.75);
  assert.equal(report.recallAtK, 0.75);
  assert.equal(report.f1AtK, 0.75);
  assert.equal(report.meanReciprocalRank, 0.75);
  assert.equal(report.hitRateAtK, 1);
});

test("evaluation reports misses without dividing by zero", () => {
  const report = evaluateRetrieval([
    { query: "missing topic", relevantChunkIds: ["wanted"], retrievedChunkIds: ["other"] }
  ], { k: 3 });
  assert.equal(report.precisionAtK, 0);
  assert.equal(report.recallAtK, 0);
  assert.equal(report.meanReciprocalRank, 0);
  assert.equal(report.hitRateAtK, 0);
});

test("evaluation rejects malformed fixtures and unbounded cutoffs", () => {
  assert.throws(() => evaluateRetrieval([], { k: 5 }), /1–500/);
  assert.throws(() => evaluateRetrieval([{ query: "x", relevantChunkIds: [], retrievedChunkIds: [] }]), /relevant/);
  assert.throws(() => evaluateRetrieval([{ query: "x", relevantChunkIds: ["a"], retrievedChunkIds: ["a"] }], { k: 99 }), /cutoff/);
});
