import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { generateCorpus } from "./gen-corpus.mjs";
import { merge, score } from "./eval.mjs";
import { STRATEGIES } from "./segment.mjs";
import { compareSegmentations } from "./tools.mjs";

const segments = Object.values(STRATEGIES);
const baseline = { relatedFraction: 0.3, nearBlock: 0.8, minWords: 60 };
const training = [101, 102, 103].map((seed) => {
  const corpus = generateCorpus(seed, { families: 8 });
  let random = seed;
  // Seeded uniform pair sampling, including non-candidates and pairs of all truth classes.
  const truth = new Map([...corpus.truth].filter(() => {
    random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
    return random < 0x80000000;
  }));
  return { ...corpus, truth };
});

function evaluate(corpora, settings) {
  return corpora.map(({ docs, truth }) => {
    const { verdicts } = compareSegmentations(docs, { segments, ...settings });
    return score(truth, verdicts);
  }).reduce(merge);
}

// Prefer no unsafe collapses, then maximize correct collapse/review outcomes minus false reviews.
function utility(m) {
  return m.collapsedSafely + m.surfaced - m.falseReview;
}

function compare(a, b) {
  return a.metrics.unsafeMerges - b.metrics.unsafeMerges ||
    utility(b.metrics) - utility(a.metrics) ||
    b.metrics.typedCorrect - a.metrics.typedCorrect ||
    a.metrics.reviewBand - b.metrics.reviewBand;
}

const candidates = [baseline];
for (const relatedFraction of [0.2, 0.3, 0.45]) {
  for (const nearBlock of [0.65, 0.8, 0.9]) {
    for (const minWords of [30, 60, 90]) {
      const settings = { relatedFraction, nearBlock, minWords };
      if (JSON.stringify(settings) !== JSON.stringify(baseline)) candidates.push(settings);
    }
  }
}
const best = candidates.map((settings) => ({ settings, metrics: evaluate(training, settings) }))
  .sort(compare)[0];

const heldOut = [201, 202, 203].map((seed) => generateCorpus(seed, { families: 8 }));
const fresh = [401, 402, 403].map((seed) => generateCorpus(seed, { families: 8 }));
const summarize = ({ pairs, unsafeMerges, collapsedSafely, collapseRequired,
  surfaced, needsReview, falseReview, reviewBand, typedCorrect, typedCount }) =>
  ({ pairs, unsafeMerges, collapsedSafely, collapseRequired, surfaced, needsReview,
    falseReview, reviewBand, typedCorrect, typedCount });

console.log(JSON.stringify({
  training: { settingsTried: candidates.length, selected: best.settings,
    baseline: summarize(evaluate(training, baseline)), selectedMetrics: summarize(best.metrics) },
  heldOut: { baseline: summarize(evaluate(heldOut, baseline)),
    selected: summarize(evaluate(heldOut, best.settings)) },
  fresh: {
    previous: summarize(evaluate(fresh, { ...best.settings, phraseReview: false })),
    selected: summarize(evaluate(fresh, best.settings)),
  },
}, null, 2));

const root = fileURLToPath(new URL("../", import.meta.url));
const ids = execFileSync("git", ["ls-files", "-z", "--", "*.md"], { cwd: root, encoding: "utf8" })
  .split("\0").filter(Boolean);
const docs = ids.map((id) => ({ id, text: readFileSync(fileURLToPath(
  new URL(id.split("/").map(encodeURIComponent).join("/"), new URL("../", import.meta.url)),
), "utf8") }));
const { verdicts, comparisons } = compareSegmentations(docs, { segments, ...best.settings });
const fixtureSource = docs.find(({ id }) => id === "README.md");
if (!fixtureSource) throw new Error("README.md missing from Markdown corpus");
const fixtureFull = { id: "full.md", text: fixtureSource.text };
const fixtureCopy = { id: "copy.md", text: fixtureFull.text.replace(/\r?\n/g, "\r\n") };
const fixtureResult = compareSegmentations([fixtureCopy, fixtureFull], { segments, ...best.settings });
const copyVerdict = fixtureResult.verdicts.get("copy.md|full.md");
if (copyVerdict?.v !== "collapse" || copyVerdict.subset) throw new Error("Markdown copy control failed");
const fixtureEdit = { id: "edit.md", text: fixtureFull.text.replace(/\bthe\b/i, "not the") };
if (fixtureEdit.text === fixtureFull.text) throw new Error("Markdown conflict control could not insert an edit");
const editResult = compareSegmentations([fixtureFull, fixtureEdit], { ...best.settings, segments: [STRATEGIES.paragraph] });
const editVerdict = editResult.verdicts.get("edit.md|full.md");
if (editVerdict?.v !== "review" || !editVerdict.evidence?.differingPhrases.every(Boolean)) {
  throw new Error("Markdown conflict control failed");
}
console.log("Markdown controls: CRLF copy detected and edited copy surfaced with evidence");

// Check the claims from fresh reads with a token subsequence scan, independently of segmentation.
// Whitespace boundaries and Markdown structure are outside this check's proof.
const tokens = (id) => readFileSync(fileURLToPath(new URL(
  id.split("/").map(encodeURIComponent).join("/"), new URL("../", import.meta.url),
)), "utf8").match(/\S+/gu) ?? [];
const failures = [];
let collapses = 0;
let reviews = 0;
for (const [key, verdict] of verdicts) {
  if (verdict.v === "review") reviews++;
  if (verdict.v !== "collapse") continue;
  collapses++;
  const [a, b] = key.split("|");
  const small = tokens(verdict.subset ?? a);
  const large = tokens(verdict.subset === b ? a : b);
  let cursor = 0;
  for (const token of large) if (token === small[cursor]) cursor++;
  if (cursor !== small.length || (!verdict.subset && small.length !== large.length)) failures.push(key);
}
console.log(JSON.stringify({ markdown: { documents: docs.length, comparisons, collapses, reviews,
  tokenAuditFailures: failures } }, null, 2));
if (failures.length) process.exitCode = 1;
