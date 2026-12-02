import { readFileSync, writeFileSync } from "node:fs";
import { advanceIndex } from "./organize.mjs";

try {
  const [statePath, batchPath, outputPath, ...extra] = process.argv.slice(2);
  if (!outputPath || extra.length) throw new Error("Usage: node shards/index-cli.mjs <state.json> <batch.json> <new-state.json>");
  const read = (path) => JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/u, ""));
  const input = read(batchPath);
  const next = advanceIndex(read(statePath), input.kind === "organizer_scan" ? input.intake_batch : input);
  writeFileSync(outputPath, JSON.stringify(next, null, 2) + "\n", { flag: "wx" });
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
