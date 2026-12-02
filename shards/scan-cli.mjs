import { runScan } from "./scan.mjs";

try {
  const [root, output, previous, ...extra] = process.argv.slice(2);
  if (!output || extra.length) throw new Error("Usage: node shards/scan-cli.mjs <folder> <new-index.json> [prior-index.json]");
  const result = runScan(root, output, previous);
  const errors = result.files.filter(({ error }) => error).length;
  console.log(JSON.stringify({
    files: result.files.length, reused: result.reused, skipped: result.skipped.length, errors,
    exact_duplicate_groups: result.duplicate_files.length,
    extracted_ideas: result.intake_batch.inputs[0].ideas.length,
  }));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
