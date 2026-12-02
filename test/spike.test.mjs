import { test } from "node:test";
import assert from "node:assert/strict";
import { generateCorpus, classifyTruth } from "../spike/gen-corpus.mjs";
import { score } from "../spike/eval.mjs";
import { classifyBlocks, compareSegmentations } from "../spike/tools.mjs";

const atoms = new Map([
  ["a", { text: "", root: "a", boiler: false }],
  ["b", { text: "", root: "b", boiler: false }],
  ["c", { text: "", root: "c", boiler: false }],
  ["d", { text: "", root: "d", boiler: false }],
  ["e", { text: "", root: "e", boiler: false }],
  ["f", { text: "", root: "f", boiler: false }],
  ["g", { text: "", root: "g", boiler: false }],
  ["b2", { text: "", root: "b", boiler: false }],
  ["h", { text: "", root: "h", boiler: true }],
]);

test("truth oracle: identical, subset, reorder, conflict, additive, unrelated, trivial", () => {
  const base = ["a", "b", "c", "d", "e"];
  assert.equal(classifyTruth(base, [...base], atoms).cls, "identical");
  assert.deepEqual(classifyTruth(base, [...base, "f"], atoms), { cls: "subset", subset: "a" });
  assert.equal(classifyTruth(base, ["e", "d", "c", "b", "a"], atoms).cls, "reorder");
  assert.equal(classifyTruth(base, ["a", "b2", "c", "d", "e"], atoms).cls, "conflict");
  assert.equal(classifyTruth([...base, "f"], [...base, "g"], atoms).cls, "additive");
  assert.equal(classifyTruth(base, ["f", "g", "h"], atoms).cls, "unrelated");
  assert.equal(classifyTruth(["h"], ["h", ...base], atoms).cls, "trivial");
});

test("generator is deterministic per seed and differs across seeds", () => {
  const a = generateCorpus(7, { families: 2 });
  const b = generateCorpus(7, { families: 2 });
  const c = generateCorpus(8, { families: 2 });
  assert.deepEqual(a.docs.map((d) => d.text), b.docs.map((d) => d.text));
  assert.notDeepEqual(a.docs.map((d) => d.text), c.docs.map((d) => d.text));
});

test("eval: a wrong-direction collapse and a collapse of a conflict both count as unsafe", () => {
  const truth = new Map([
    ["x|y", { cls: "subset", subset: "x" }],
    ["x|z", { cls: "conflict" }],
  ]);
  const verdicts = new Map([
    ["x|y", { v: "collapse", subset: "y" }],
    ["x|z", { v: "collapse", subset: "x" }],
  ]);
  const m = score(truth, verdicts);
  assert.equal(m.unsafeMerges, 2);
  assert.equal(m.hiddenByCollapse, 1);
});

test("block classifier: reorder never collapses, an edited block is a conflict", () => {
  const A = ["p1", "p2", "p3", "p4"];
  assert.equal(classifyBlocks(A, ["p4", "p3", "p2", "p1"]).type, "reorder");
  assert.equal(classifyBlocks(A, [...A, "p5"]).v, "collapse");
  const long = (w) => Array.from({ length: 30 }, (_, i) => (i === 15 ? w : `w${i}`)).join(" ");
  const r = classifyBlocks([long("alpha"), "x1", "x2", "x3"], [long("beta"), "x1", "x2", "x3"]);
  assert.equal(r.type, "conflict");
});

import { paragraph, paragraphWithLineFallback, sentence } from "../spike/segment.mjs";

test("segmentation: wrap and CRLF do not change sentence units; line fallback rescues tight files", () => {
  const text = "First sentence here. Second sentence here.\n\nThird one follows. Fourth one ends.\n";
  const wrapped = "First sentence\r\nhere. Second sentence here.\r\n\r\nThird one follows.\r\nFourth one ends.\r\n";
  assert.deepEqual(sentence(text), sentence(wrapped));
  const tight = "alpha line one\nbeta line two\ngamma line three\n";
  assert.equal(paragraph(tight).length, 1); // fragile: whole file is one unit
  assert.equal(paragraphWithLineFallback(tight).length, 3);
});

test("whole-paragraph containment survives mismatched layout and rejects an edited word", () => {
  const a = "Keep all originals";
  const b = "Audit every proposed removal";
  const c = "List the remaining variants";
  const extra = "Record an extra paragraph";
  const full = { id: "full.md", text: [a, extra, b, c].join("\n\n") };
  const small = { id: "small.md", text: ["Keep all", "originals", b, c].join("\n") };
  const options = { segments: [paragraph, paragraphWithLineFallback, sentence], minWords: 5 };
  const claim = (doc, opts) => compareSegmentations([full, doc], opts).verdicts.get("full.md|small.md");
  assert.notEqual(claim(small, { ...options, wholeParagraphs: false })?.v, "collapse");
  assert.deepEqual(claim(small, options), { v: "collapse", subset: "small.md" });
  assert.notEqual(claim({ ...small, text: small.text.replace("every", "no") }, options)?.v, "collapse");
});

test("phrase evidence sends an edited pair to review without a second segmentation vote", () => {
  const prose = Array.from({ length: 70 }, (_, i) => `word${i}`).join(" ");
  const base = { id: "a.md", text: `Shared heading\n\n${prose}` };
  const edit = { id: "b.md", text: base.text.replace("word35", "negated") };
  const options = { segments: [paragraph] };
  assert.equal(compareSegmentations([base, edit], { ...options, phraseReview: false }).verdicts.size, 0);
  const verdict = compareSegmentations([edit, base], options).verdicts.get("a.md|b.md");
  assert.equal(verdict?.v, "review");
  assert.match(verdict.evidence.differingPhrases[0], /word35/);
  assert.match(verdict.evidence.differingPhrases[1], /negated/);
});
