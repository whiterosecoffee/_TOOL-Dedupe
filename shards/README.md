# Purpose shards

Run the example from the repository root.

    node shards/cli.mjs shards/example.json
    node shards/cli.mjs shards/example.json proposed-state.json
    node --test test/shards.test.mjs

The CLI emits a versioned state proposal. The optional output path must be new. Review the proposal before incorporating shard references and placement into the owning component's state.json.

## Intake contract v1

A shard is a standalone idea with a declared purpose ID, a purpose, an idea, and an observable acceptance condition. Source lineage is optional and the proposal carries no source blobs or offsets.

The input has schema_version 1 and an inputs array. A file entry supplies text or an ideas array. A conversation supplies messages with role plus text or ideas. User and assistant turns are eligible. A session combines file and conversation entries in items and can also supply session-level ideas. Convert exports to this envelope before processing.

Structured ideas use purpose_id, purpose, idea, and acceptance. Text can use a Markdown heading of the form "## Shard: parent/child" followed by one line each for Purpose, Idea, and Acceptance. Put longer fields in structured ideas. Unannotated text is counted for manual intake. A reviewer extracts and assigns the purpose for free-form conversation or file text.

The optional catalog array binds known purpose_id values to existing owner_ref values. Supply it from the current owning state. The workflow groups by the explicit ID, derives hierarchy and siblings from the ID, groups identical trimmed field values, and returns field differences against a deterministic comparison anchor. A difference sends the variants to review. Review can keep both, accept one, or formulate a new standalone shard under a distinct purpose. A purpose without a catalogued owner gets a proposed branch and awaits ownership review.

## Qualification

The scenario tests require identical ideas across input types to share a shard ID and conflicting acceptance conditions to remain inspectable. Identical language under different purposes stays separately addressable. Fenced examples and tool turns are excluded. An incomplete shard fails validation. The stress case combines 12,000 candidates, 2,000 purposes, and 2,000 variants of one purpose.

Microsoft's behavior engineering guidance separates the contract, scenario library, and implementation. The scenario suite verifies this intake contract. A separately reviewed set of real conversations is needed to evaluate the quality of human purpose labels, the intake coverage, and the usefulness of seed proposals.

[Microsoft behavior engineering](https://learn.microsoft.com/en-us/azure/architecture/ai-ml/guide/agentic-behavior-engineering)

## Advance the organizing index

Run this from the repository root with a fresh output path.

    node shards/index-cli.mjs shards/empty-state.json shards/example.json proposed-state.json

Subsequent batches use the current organizer state as input. Pending shards carry forward, and accepted purposes point to standalone shard records. A batch can include reviewed decisions. Each decision supplies purpose_id, accepted_shard_ref, expected_shard_ref (null for a new purpose), owner_ref, objectives as an array of text, and methods as an array of pattern_family and approach records. Select a shard from the current intake or from pending state. A stale accepted reference or conflicting owner stops the write.

The catalog of accepted purposes is the organizing layer's responsibility. Use the comparison CLI to review variants and formulate a distinct shard when it serves a separate outcome. The index CLI records reviewed assignments and preserves unresolved variants. A proposed branch remains pending until the owning workflow approves and publishes it.

Replacing an accepted shard records the previous shard as superseded and links to its replacement. To dismiss a pending variant, include a dismissals array with shard_ref, expected_shard_ref, and reason. The expected reference is checked after acceptance decisions in the same batch. Resolved shards stay addressable and repeated intake of the same shard leaves the review queue closed.

## Scan a folder into an intake index

    node shards/scan-cli.mjs . scan-1.json
    node shards/scan-cli.mjs . scan-2.json scan-1.json
    node shards/index-cli.mjs shards/empty-state.json scan-2.json proposed-state.json

Use a dedicated output directory outside the scanned data for repeated runs. A new scan inventories the current tree, rehashes files, reuses unchanged extraction, and drops paths that disappeared. It records exact byte duplicates, Markdown headings, JSON structure and purpose fields, script declaration names, and explicitly authored shards. It accepts the existing JSON intake envelope, conversation objects with messages, and JSONL records with role and text or ideas fields.

The scan skips hidden paths, symlinks, common generated directories, and supported files over 2 MiB. Extract and parse errors are listed per file. Script symbol discovery uses declaration patterns. Review unannotated material to extract standalone ideas before assigning purposes. Keep scan output local to the intended reviewers because headings, metadata, and explicit ideas may contain private text.
