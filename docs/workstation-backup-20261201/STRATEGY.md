# Strategy - _TOOL-Dedupe
**Objective:** make this work independent of one workstation; survive an OS reinstall with zero loss.

**Why a dedicated branch per repo:** nothing else writes to `backup/20261201-melissa`, so it cannot conflict with other branches or sessions; default branches are untouched, so the push is fully reversible (delete the branch).

**Safety posture:** secrets, browser data, binaries and files over 50 MB are excluded (EXCLUDED.md). Never force-pushed. Visibility at snapshot: PUBLIC.

**Integration options (pick one per repo):**
1. Open a PR from `backup/20261201-melissa` into the default branch and review the diff (recommended).
2. Cherry-pick selected commits or paths onto a fresh work branch.
3. Keep as a pure archive branch if the changes were exploratory.

**Improvement loop:** the protocol and script live in the Claude repo (`tools/ws-backup`, `docs/workstation-independence`); fix gaps there and re-run.