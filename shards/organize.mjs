import { proposeShards } from "./index.mjs";

function required(value, label) {
  if (typeof value !== "string" || !value.trim()) throw new TypeError("Missing " + label);
  return value.trim();
}

function list(value, label) {
  if (!Array.isArray(value)) throw new TypeError(label + " must be an array");
  return value;
}

export function advanceIndex(state, batch) {
  if (state?.schema_version !== 1 || state.kind !== "organizer_state") {
    throw new TypeError("Expected organizer_state version 1");
  }

  const entries = new Map();
  for (const row of list(state.purposes, "state.purposes")) {
    if (entries.has(row.purpose_id)) throw new Error("Repeated indexed purpose " + row.purpose_id);
    entries.set(row.purpose_id, row);
  }
  const shards = new Map();
  for (const shard of list(state.shards, "state.shards")) {
    if (shards.has(shard.shard_id)) throw new Error("Repeated indexed shard " + shard.shard_id);
    shards.set(shard.shard_id, shard);
  }
  const indexedIdeas = [...entries.values()].map((entry) => {
    const shard = shards.get(entry.accepted_shard_ref);
    if (!shard || shard.purpose_id !== entry.purpose_id) throw new Error("Broken accepted shard reference");
    return shard;
  });

  const priorPending = list(state.pending ?? [], "state.pending");
  for (const row of priorPending) {
    const shard = shards.get(row.shard_ref);
    if (!shard || shard.purpose_id !== row.purpose_id) throw new Error("Broken pending shard reference");
    indexedIdeas.push(shard);
  }
  const proposal = proposeShards({
    schema_version: batch.schema_version,
    inputs: [...list(batch.inputs, "inputs"), { kind: "file", ideas: indexedIdeas }],
    catalog: [...entries.values()].map(({ purpose_id, owner_ref }) => ({ purpose_id, owner_ref })),
  });

  const resolved = new Map();
  for (const row of list(state.resolved ?? [], "state.resolved")) {
    if (resolved.has(row.shard_ref) || shards.get(row.shard_ref)?.purpose_id !== row.purpose_id) {
      throw new Error("Invalid resolved shard reference");
    }
    resolved.set(row.shard_ref, row);
  }
  const decisions = new Set();
  const byPurpose = new Map(proposal.purposes.map((row) => [row.purpose_id, row]));
  for (const decision of list(batch.decisions ?? [], "decisions")) {
    const row = byPurpose.get(decision.purpose_id);
    const accepted = row?.shards.find((shard) => shard.shard_id === decision.accepted_shard_ref);
    if (!accepted || decisions.has(decision.purpose_id)) throw new Error("Invalid or repeated decision");
    const current = entries.get(decision.purpose_id);
    if (decision.expected_shard_ref !== (current?.accepted_shard_ref ?? null)) {
      throw new Error("Stale decision for " + decision.purpose_id);
    }
    const owner = required(decision.owner_ref, "owner_ref");
    if (current && current.owner_ref !== owner) throw new Error("Owner mismatch for " + decision.purpose_id);
    const methods = list(decision.methods, "methods").map((method) => ({
      pattern_family: required(method.pattern_family, "pattern_family"),
      approach: required(method.approach, "approach"),
    }));
    const objectives = list(decision.objectives, "objectives").map((item) => required(item, "objective"));
    if (!objectives.length || !methods.length) throw new Error("A purpose requires objectives and methods");
    const { copies, ...record } = accepted;
    if (resolved.has(record.shard_id)) throw new Error("Shard already resolved");
    shards.set(record.shard_id, record);
    if (current && current.accepted_shard_ref !== record.shard_id) {
      resolved.set(current.accepted_shard_ref, {
        purpose_id: row.purpose_id, shard_ref: current.accepted_shard_ref,
        outcome: "superseded", replacement_ref: record.shard_id,
      });
    }
    entries.set(row.purpose_id, {
      purpose_id: row.purpose_id, parent_id: row.parent_id, depth: row.depth,
      accepted_shard_ref: record.shard_id, owner_ref: owner, objectives, methods,
    });
    decisions.add(row.purpose_id);
  }

  const pending = proposal.purposes.flatMap((row) => row.shards
    .filter((shard) => entries.get(row.purpose_id)?.accepted_shard_ref !== shard.shard_id)
    .map(({ copies, ...shard }) => {
      shards.set(shard.shard_id, shard);
      return { purpose_id: row.purpose_id, shard_ref: shard.shard_id, placement: row.placement };
    }));
  const persistedPending = new Map(priorPending
    .map((row) => [row.shard_ref, row]));
  for (const row of pending) persistedPending.set(row.shard_ref, row);
  for (const entry of entries.values()) persistedPending.delete(entry.accepted_shard_ref);
  for (const decision of list(batch.dismissals ?? [], "dismissals")) {
    const row = persistedPending.get(decision.shard_ref);
    if (!row || resolved.has(row.shard_ref)) throw new Error("Shard is not pending review");
    const current = entries.get(row.purpose_id);
    if (decision.expected_shard_ref !== (current?.accepted_shard_ref ?? null)) {
      throw new Error("Stale dismissal for " + row.purpose_id);
    }
    resolved.set(row.shard_ref, {
      purpose_id: row.purpose_id, shard_ref: row.shard_ref, outcome: "dismissed",
      reason: required(decision.reason, "dismissal reason"),
    });
  }
  for (const ref of resolved.keys()) persistedPending.delete(ref);
  for (const row of persistedPending.values()) {
    const owner = entries.get(row.purpose_id)?.owner_ref;
    if (owner) persistedPending.set(row.shard_ref, { ...row, placement: { kind: "existing_owner", owner_ref: owner } });
  }
  return {
    ...state,
    purposes: [...entries.values()].sort((a, b) => a.purpose_id.localeCompare(b.purpose_id)),
    shards: [...shards.values()].sort((a, b) => a.shard_id.localeCompare(b.shard_id)),
    pending: [...persistedPending.values()].sort((a, b) => a.shard_ref.localeCompare(b.shard_ref)),
    resolved: [...resolved.values()].sort((a, b) => a.shard_ref.localeCompare(b.shard_ref)),
  };
}
