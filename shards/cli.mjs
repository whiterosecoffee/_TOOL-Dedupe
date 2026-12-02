import { readFileSync, writeFileSync } from "node:fs";
import { proposeShards } from "./index.mjs";

try {
  const [source, destination, ...rest] = process.argv.slice(2);
  if (!source || rest.length) throw new Error("Usage: node shards/cli.mjs <input.json|-> [new-state.json]");
  const body = readFileSync(source === "-" ? 0 : source, "utf8").replace(/^\uFEFF/u, "");
  const state = proposeShards(JSON.parse(body));
  const output = JSON.stringify(state, null, 2) + "\n";
  if (destination) writeFileSync(destination, output, { flag: "wx" });
  else process.stdout.write(output);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
