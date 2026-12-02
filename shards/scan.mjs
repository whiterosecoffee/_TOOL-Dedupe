import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { extname, join, relative, resolve, sep } from "node:path";
import { proposeShards } from "./index.mjs";

const extensions = new Set([".md", ".txt", ".json", ".jsonl", ".js", ".mjs", ".cjs", ".ts", ".py", ".ps1", ".sh"]);
const ignored = new Set([".git", "node_modules", ".venv", "venv", "__pycache__", ".next", "dist", "build", "coverage"]);
const maxBytes = 2 * 1024 * 1024;
const sha = (data) => createHash("sha256").update(data).digest("hex");
const posix = (path) => path.split(sep).join("/");
const sort = (a, b) => a < b ? -1 : a > b ? 1 : 0;

function extract(body, extension) {
  if (extension === ".json") {
    const value = JSON.parse(body);
    const keys = value && typeof value === "object" && !Array.isArray(value) ? Object.keys(value).sort(sort) : [];
    const inputs = value?.schema_version === 1 && Array.isArray(value.inputs) ? value.inputs
      : ["conversation", "session"].includes(value?.kind) ? [value]
      : Array.isArray(value?.messages) ? [{ kind: "conversation", messages: value.messages }] : [];
    const metadata = {};
    for (const key of ["id", "purpose", "objectives", "methods"]) {
      if (keys.includes(key)) metadata[key] = value[key];
    }
    return { kind: "json", keys, metadata, inputs };
  }
  if (extension === ".jsonl") {
    const messages = [];
    let otherRecords = 0;
    for (const line of body.split(/\r?\n/u)) {
      if (!line.trim()) continue;
      const row = JSON.parse(line);
      if (row && typeof row.role === "string") messages.push(row);
      else otherRecords++;
    }
    return { kind: "jsonl", messages: messages.length, other_records: otherRecords,
      inputs: messages.length ? [{ kind: "conversation", messages }] : [] };
  }
  if (extension === ".md" || extension === ".txt") {
    const headings = [];
    let fence;
    for (const line of body.split(/\r?\n/u)) {
      const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(line);
      if (marker) {
        if (!fence) fence = marker[1];
        else if (marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = undefined;
        continue;
      }
      if (fence) continue;
      const heading = /^ {0,3}(#{1,6})\s+(.+)$/u.exec(line);
      if (heading) headings.push({ depth: heading[1].length, title: heading[2].trim() });
    }
    return { kind: extension === ".md" ? "markdown" : "text", headings,
      inputs: body.trim() ? [{ kind: "file", text: body }] : [] };
  }
  const symbols = [];
  for (const match of body.matchAll(/^\s*(?:(?:export\s+(?:default\s+)?)?(?:async\s+)?(?:function|class)|(?:async\s+)?def)\s+([\w$:-]+)/gmu)) {
    symbols.push(match[1]);
  }
  return { kind: "script", symbols: [...new Set(symbols)].sort(sort), inputs: [] };
}

export function scan(rootPath, outputPath, previous, previousPath) {
  const root = realpathSync(rootPath);
  const output = resolve(outputPath);
  const cached = new Map(previous?.root === root && previous.schema_version === 1
    ? previous.files.filter((row) => !row.error).map((row) => [row.path, row]) : []);
  const files = [];
  const skipped = [];
  const ideas = [];
  let reused = 0;
  function walk(dir) {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => sort(a.name, b.name));
    } catch (error) {
      skipped.push({ path: posix(relative(root, dir)), reason: error.code ?? error.message });
      return;
    }
    for (const entry of entries) {
      const full = join(dir, entry.name);
      const path = posix(relative(root, full));
      if (full === output || full === previousPath) continue;
      if (entry.isSymbolicLink() || ignored.has(entry.name) || entry.name.startsWith(".")) {
        skipped.push({ path, reason: "excluded" });
        continue;
      }
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      const extension = extname(entry.name).toLowerCase();
      if (!entry.isFile() || !extensions.has(extension)) continue;
      let fingerprint;
      try {
        if (lstatSync(full).size > maxBytes) {
          skipped.push({ path, reason: "over_size_limit" });
          continue;
        }
        const bytes = readFileSync(full);
        fingerprint = sha(bytes);
        const old = cached.get(path);
        if (old?.sha256 === fingerprint) {
          files.push(old);
          ideas.push(...old.ideas);
          reused++;
          continue;
        }
        const body = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        const { inputs, ...metadata } = extract(body, extension);
        const proposal = proposeShards({ schema_version: 1, inputs });
        const found = proposal.purposes.flatMap((purpose) => purpose.shards.map(
          ({ shard_id, copies, ...idea }) => idea,
        ));
        ideas.push(...found);
        files.push({ path, sha256: fingerprint, bytes: bytes.length, ...metadata, ideas: found,
          needs_extraction_review: found.length === 0 });
      } catch (error) {
        files.push({ path, sha256: fingerprint, error: error.code ?? error.message });
      }
    }
  }
  walk(root);
  const hashes = new Map();
  for (const row of files) {
    if (!row.sha256) continue;
    if (!hashes.has(row.sha256)) hashes.set(row.sha256, []);
    hashes.get(row.sha256).push(row.path);
  }
  return {
    schema_version: 1, kind: "organizer_scan", root, reused, files, skipped,
    duplicate_files: [...hashes.entries()].filter(([, paths]) => paths.length > 1)
      .map(([sha256, paths]) => ({ sha256, paths })),
    intake_batch: { schema_version: 1, inputs: [{ kind: "file", ideas }] },
  };
}

export function runScan(root, output, previousPath) {
  const target = resolve(output);
  if (previousPath && resolve(previousPath) === target) throw new Error("Use a new output path for each scan");
  const previous = previousPath ? JSON.parse(readFileSync(previousPath, "utf8")) : undefined;
  const result = scan(root, target, previous, previousPath && realpathSync(previousPath));
  writeFileSync(target, JSON.stringify(result, null, 2) + "\n", { flag: "wx" });
  return result;
}
