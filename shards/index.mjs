import { createHash } from "node:crypto";

const idPattern = /^[a-z0-9]+(?:[-/][a-z0-9]+)*$/u;
const fields = ["purpose", "idea", "acceptance"];
const adapters = new Set(["file", "conversation", "session"]);

function array(value, label) {
  if (!Array.isArray(value)) throw new TypeError(label + " must be an array");
  return value;
}

function text(value, label) {
  if (typeof value !== "string" || !value.trim()) {
    throw new TypeError(label + " must be nonempty text");
  }
  return value.trim();
}

function id(value, label) {
  if (!idPattern.test(text(value, label)) || value.length > 120) {
    throw new TypeError(label + " must be a lowercase slash-delimited identifier");
  }
  return value;
}

function candidate(value) {
  const result = { purpose_id: id(value?.purpose_id, "purpose_id") };
  for (const field of fields) result[field] = text(value?.[field], field);
  return result;
}

function markdownCandidates(body) {
  const results = [];
  let current;
  let fence;
  for (const line of body.split(/\r?\n/u)) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(line);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = undefined;
      continue;
    }
    if (fence) continue;
    const heading = /^#{1,6}\s+Shard:\s*(\S+)\s*$/u.exec(line);
    if (heading) {
      current = { purpose_id: heading[1] };
      results.push(current);
    } else if (/^#{1,6}\s/u.test(line)) {
      current = undefined;
    } else if (current) {
      const entry = /^(Purpose|Idea|Acceptance):\s*(.*)$/u.exec(line);
      if (!entry) continue;
      const key = entry[1].toLowerCase();
      if (Object.hasOwn(current, key)) throw new TypeError("Repeated shard field " + key);
      current[key] = entry[2];
    }
  }
  return results;
}

function collect(inputs) {
  const ideas = [];
  const intake = { items: 0, candidates: 0, unannotated_items: 0, ignored_turns: 0 };
  function read(item, allowed) {
    if (!allowed.has(item?.kind)) throw new TypeError("Unsupported intake kind");
    if (item.kind === "session") {
      if (item.ideas !== undefined) add(item.ideas);
      for (const child of array(item.items ?? [], "session.items")) {
        read(child, new Set(["file", "conversation"]));
      }
      return;
    }
    if (item.kind === "conversation") {
      if (item.ideas !== undefined) add(item.ideas);
      for (const turn of array(item.messages ?? [], "conversation.messages")) {
        if (!["user", "assistant", "system", "developer", "tool"].includes(turn?.role)) {
          throw new TypeError("Unknown message role");
        }
        if (!["user", "assistant"].includes(turn.role)) {
          intake.ignored_turns++;
          continue;
        }
        readItem(turn);
      }
      return;
    }
    readItem(item);
  }
  function add(items) {
    for (const entry of array(items, "ideas")) ideas.push(candidate(entry));
  }
  function readItem(item) {
    intake.items++;
    const before = ideas.length;
    if (item.ideas !== undefined) add(item.ideas);
    if (item.text !== undefined) add(markdownCandidates(text(item.text, "input text")));
    if (ideas.length === before) intake.unannotated_items++;
  }
  for (const input of array(inputs, "inputs")) read(input, adapters);
  intake.candidates = ideas.length;
  return { ideas, intake };
}

function revision(idea) {
  return createHash("sha256").update(JSON.stringify(idea)).digest("hex");
}

function compareText(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function parentOf(key) {
  const lastSlash = key.lastIndexOf("/");
  return lastSlash < 0 ? null : key.slice(0, lastSlash);
}

function catalogOf(entries) {
  const catalog = new Map();
  for (const entry of array(entries, "catalog")) {
    const key = id(entry?.purpose_id, "catalog purpose_id");
    if (catalog.has(key)) throw new TypeError("Duplicate catalog purpose " + key);
    catalog.set(key, text(entry.owner_ref, "owner_ref"));
  }
  return catalog;
}

export function proposeShards({ schema_version, inputs, catalog = [] }) {
  if (schema_version !== 1) throw new TypeError("Expected schema_version 1");
  const owners = catalogOf(catalog);
  const { ideas, intake } = collect(inputs);
  const groups = new Map();
  for (const idea of ideas) {
    const key = idea.purpose_id;
    if (!groups.has(key)) groups.set(key, new Map());
    const variants = groups.get(key);
    const hash = revision(idea);
    if (!variants.has(hash)) variants.set(hash, { shard_id: "sha256:" + hash, ...idea, copies: 0 });
    variants.get(hash).copies++;
  }

  const byParent = new Map();
  for (const key of new Set([...owners.keys(), ...groups.keys()])) {
    const parent = parentOf(key);
    if (!byParent.has(parent)) byParent.set(parent, []);
    byParent.get(parent).push(key);
  }
  const siblingGroups = [...byParent.entries()]
    .sort(([a], [b]) => compareText(a ?? "", b ?? ""))
    .map(([parent_id, purpose_ids]) => ({ parent_id, purpose_ids: purpose_ids.sort(compareText) }));
  const purposes = [...groups.entries()].sort(([a], [b]) => compareText(a, b)).map(([key, variants]) => {
    const shards = [...variants.values()].sort((a, b) => compareText(a.shard_id, b.shard_id));
    const representative = shards[0];
    const differences = shards.slice(1).map((variant) => ({
      from_shard_id: representative.shard_id,
      to_shard_id: variant.shard_id,
      fields: fields.filter((field) => representative[field] !== variant[field])
        .map((field) => ({ field, before: representative[field], after: variant[field] })),
    }));
    const owner = owners.get(key);
    return {
      purpose_id: key,
      parent_id: parentOf(key),
      depth: key.split("/").length - 1,
      status: differences.length ? "review_variants" : "proposed",
      placement: owner ? { kind: "existing_owner", owner_ref: owner }
        : { kind: "seed_candidate", branch: "work/shards/" + key },
      shard_refs: shards.map(({ shard_id }) => shard_id),
      shards,
      differences,
    };
  });
  return { schema_version: 1, kind: "shard_state_proposal", intake, sibling_groups: siblingGroups, purposes };
}
