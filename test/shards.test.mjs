import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { proposeShards } from "../shards/index.mjs";

const publication = { purpose_id: "handoff/verify/publication", purpose: "Verify publication",
  idea: "Publish after verification.", acceptance: "Remote ref equals the published commit." };
const pickup = { ...publication, acceptance: "A fresh receiver opens the artifacts." };
const lifecycle = { purpose_id: "handoff/verify/lifecycle", purpose: "Track publication and pickup independently",
  idea: "Publish the receipt after remote readback and record pickup as pending.",
  acceptance: "Publication is discoverable while pickup remains pending until a fresh receiver verifies access." };
const markdown = (idea) => [
  "# Shard: " + idea.purpose_id, "Purpose: " + idea.purpose,
  "Idea: " + idea.idea, "Acceptance: " + idea.acceptance,
].join("\n");
const file = (...ideas) => ({ kind: "file", ideas });
const run = (inputs, catalog) => proposeShards({ schema_version: 1, inputs, catalog });

test("file, conversation and session intake retain one exact shard and expose the conflicting acceptance", () => {
  const inputs = [
    { kind: "file", text: markdown(publication) },
    { kind: "conversation", messages: [{ role: "user", text: markdown(pickup) }] },
    { kind: "session", items: [
      { kind: "conversation", messages: [{ role: "assistant", ideas: [lifecycle, publication] }] },
      { kind: "file", text: "Notes without an explicit shard" },
    ] },
  ];
  const catalog = [{ purpose_id: publication.purpose_id, owner_ref: "handoff/state.json" }];
  const state = run(inputs, catalog);
  assert.deepEqual(run([...inputs].reverse(), catalog), state);
  const [seed, existing] = state.purposes;
  assert.deepEqual(seed.placement, { kind: "seed_candidate", branch: "work/shards/handoff/verify/lifecycle" });
  assert.equal(seed.depth, 2);
  assert.equal(existing.status, "review_variants");
  assert.equal(existing.placement.owner_ref, "handoff/state.json");
  assert.deepEqual(existing.shards.map((v) => v.copies).sort(), [1, 2]);
  assert.deepEqual(existing.differences[0].fields.map(({ field }) => field), ["acceptance"]);
  assert.deepEqual(state.sibling_groups[0].purpose_ids, [seed.purpose_id, existing.purpose_id]);
  assert.equal(state.intake.unannotated_items, 1);
});

test("purpose identity survives matching wording, while hierarchy and policy differences remain visible", () => {
  const receiver = { ...publication, purpose_id: "handoff/verify/receiver", acceptance: pickup.acceptance };
  const state = run([file(publication, receiver)]);
  assert.equal(state.purposes.length, 2);
  assert.notEqual(state.purposes[0].shard_refs[0], state.purposes[1].shard_refs[0]);
});

test("example fences and tool messages cannot contribute shards", () => {
  const fence = String.fromCharCode(96).repeat(3);
  const state = run([{ kind: "conversation", messages: [
    { role: "assistant", text: fence + "md\n" + markdown(publication) + "\n" + fence },
    { role: "tool", ideas: [pickup] },
  ] }]);
  assert.equal(state.purposes.length, 0);
  assert.equal(state.intake.ignored_turns, 1);
});

test("invalid identities and incomplete shards fail intake", () => {
  assert.throws(() => run([file({ ...publication, purpose_id: "../bad" })]), /purpose_id/);
  assert.throws(() => run([file({ ...publication, acceptance: "" })]), /acceptance/);
  assert.throws(() => run([], [{ purpose_id: "x", owner_ref: "a" }, { purpose_id: "x", owner_ref: "b" }]), /Duplicate catalog/);
});

test("stress: 12,000 candidates with 2,000 distinct purposes and a conflicting hot group", () => {
  const ideas = [];
  for (let i = 0; i < 2000; i++) {
    const idea = { ...publication, purpose_id: "stress/items/p" + i };
    ideas.push(idea, idea, idea, idea, idea);
  }
  for (let i = 0; i < 2000; i++) {
    ideas.push({ ...pickup, purpose_id: "stress/items/p0", acceptance: "Distinct outcome " + i });
  }
  const state = run([file(...ideas)]);
  assert.equal(state.intake.candidates, 12000);
  assert.equal(state.purposes.length, 2000);
  assert.equal(state.purposes[0].differences.length, 2000);
  assert.equal(state.purposes[1].shards[0].copies, 5);
});

test("CLI accepts an exported session on stdin", () => {
  const result = spawnSync(process.execPath, ["shards/cli.mjs", "-"], {
    input: JSON.stringify({ schema_version: 1, inputs: [{ kind: "session", items: [file(lifecycle)] }] }),
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).purposes[0].placement.kind, "seed_candidate");
});

import { advanceIndex } from "../shards/organize.mjs";

test("organizer carries a pending shard between runs and records a reviewed purpose with pattern methods", () => {
  const initial = { schema_version: 1, kind: "organizer_state", purposes: [], shards: [], pending: [] };
  const batch = { schema_version: 1, inputs: [file(publication, pickup)] };
  const pending = advanceIndex(initial, batch);
  assert.equal(pending.purposes.length, 0);
  assert.equal(pending.pending.length, 2);
  const accepted = pending.shards.find((row) => row.acceptance === publication.acceptance);
  const decision = { purpose_id: publication.purpose_id, accepted_shard_ref: accepted.shard_id,
    expected_shard_ref: null, owner_ref: "publication/state.json",
    objectives: ["Verify the published commit"],
    methods: [{ pattern_family: "acceptance testing", approach: "Read the remote ref back" }] };
  const next = advanceIndex(pending, { schema_version: 1, inputs: [], decisions: [decision] });
  assert.equal(next.purposes[0].accepted_shard_ref, accepted.shard_id);
  assert.equal(next.pending.length, 1);
  assert.equal(next.pending[0].placement.owner_ref, decision.owner_ref);
  assert.equal(next.shards.length, 2);
  assert.equal(next.purposes[0].methods[0].pattern_family, "acceptance testing");
  assert.deepEqual(advanceIndex(next, { schema_version: 1, inputs: [] }), next);
  assert.throws(() => advanceIndex(next, { schema_version: 1, inputs: [], decisions: [decision] }), /Stale decision/);
  assert.equal(initial.shards.length, 0);
});

test("superseded and dismissed shards survive replay without reopening review", () => {
  const initial = { schema_version: 1, kind: "organizer_state", purposes: [], shards: [], pending: [] };
  const third = { ...publication, acceptance: "The sender says the publication succeeded." };
  const intake = { schema_version: 1, inputs: [file(publication, pickup, third)] };
  const first = advanceIndex(initial, intake);
  const ref = (idea) => first.shards.find((row) => row.acceptance === idea.acceptance).shard_id;
  const decision = (idea, expected) => ({
    purpose_id: publication.purpose_id, accepted_shard_ref: ref(idea), expected_shard_ref: expected,
    owner_ref: "handoff/state.json", objectives: ["Verify artifact access"],
    methods: [{ pattern_family: "acceptance testing", approach: "Run a read-only check" }],
  });
  const apply = (state, changes) => advanceIndex(state, { schema_version: 1, inputs: [], ...changes });
  const accepted = apply(first, { decisions: [decision(publication, null)] });
  const revised = apply(accepted, {
    decisions: [decision(pickup, ref(publication))],
    dismissals: [{ shard_ref: ref(third), expected_shard_ref: ref(pickup), reason: "Needs independent evidence" }],
  });
  assert.equal(revised.purposes[0].accepted_shard_ref, ref(pickup));
  assert.equal(revised.pending.length, 0);
  assert.equal(revised.shards.length, 3);
  assert.equal(revised.resolved.find((row) => row.shard_ref === ref(publication)).replacement_ref, ref(pickup));
  assert.equal(revised.resolved.find((row) => row.shard_ref === ref(third)).outcome, "dismissed");
  assert.deepEqual(advanceIndex(revised, intake), revised);
  assert.throws(() => apply(accepted, { dismissals: [
    { shard_ref: ref(third), expected_shard_ref: null, reason: "Stale" },
  ] }), /Stale dismissal/);
});
