import test from "node:test";
import assert from "node:assert/strict";
import { compareDocumentText } from "../backend/services/document-diff.js";

test("document comparison finds inserted and removed lines",()=>{
  const result=compareDocumentText("alpha\nbeta\ngamma","alpha\nnew\ngamma");
  assert.equal(result.identical,false);
  assert.equal(result.beforeChangedLines,1);
  assert.equal(result.afterChangedLines,1);
  assert.deepEqual(result.beforeChanged,["beta"]);
  assert.deepEqual(result.afterChanged,["new"]);
  assert.equal(result.commonPrefixLines,1);
  assert.equal(result.commonSuffixLines,1);
});

test("document comparison handles identical text and newline normalization",()=>{
  const result=compareDocumentText("one\r\ntwo","one\ntwo");
  assert.equal(result.identical,true);
  assert.equal(result.beforeChangedLines,0);
  assert.equal(result.afterChangedLines,0);
});

test("document comparison handles complete replacement and empty documents",()=>{
  const result=compareDocumentText("old text","new text");
  assert.deepEqual(result.beforeChanged,["old text"]);
  assert.deepEqual(result.afterChanged,["new text"]);
  assert.equal(compareDocumentText("","").identical,true);
});

test("document comparison rejects invalid and oversized input",()=>{
  assert.throws(()=>compareDocumentText(null,"text"),TypeError);
  assert.throws(()=>compareDocumentText("x".repeat(200001),"text"),TypeError);
});
