import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { runScan } from "../shards/scan.mjs";
import { advanceIndex } from "../shards/organize.mjs";

test("folder rescans extract mixed sources, reuse unchanged records and feed the organizing index", () => {
  const dir = mkdtempSync(join(tmpdir(), "organizing-scan-"));
  const save = (name, content) => writeFileSync(join(dir, name), content);
  try {
    const note = "# Shard: handoff/check\nPurpose: Verify\nIdea: Read the artifact\nAcceptance: The artifact opens\n";
    save("notes.md", note);
    save("copy.md", note);
    save("script.mjs", "export async function runCheck() {}\n");
    save("broken.json", "{");
    save("session.jsonl", JSON.stringify({ role: "user", text: note }));
    const firstPath = join(dir, "one.json");
    const first = runScan(dir, firstPath);
    assert.equal(first.duplicate_files.length, 1);
    assert.equal(first.intake_batch.inputs[0].ideas.length, 3);
    assert.deepEqual(first.files.find((row) => row.path === "script.mjs").symbols, ["runCheck"]);
    assert.ok(first.files.find((row) => row.path === "broken.json").error);
    unlinkSync(join(dir, "copy.md"));
    save("script.mjs", "export function replacement() {}\n");
    const second = runScan(dir, join(dir, "two.json"), firstPath);
    assert.equal(second.reused, 2);
    assert.equal(second.duplicate_files.length, 0);
    assert.ok(!second.files.some((row) => ["copy.md", "one.json"].includes(row.path)));
    const state = advanceIndex({ schema_version: 1, kind: "organizer_state", purposes: [], shards: [] }, second.intake_batch);
    assert.equal(state.pending.length, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
