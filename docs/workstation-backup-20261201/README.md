# Workstation backup snapshot 20261201 - _TOOL-Dedupe
Branch `backup/20261201-melissa` is an **isolated backup branch** created 2026-12-01 22:33 -07:00 on `melissa` so this repository is recoverable without that workstation. It does not modify any existing branch.
- Base: `41729d4` (was on `main`) | Visibility: PUBLIC
- Committed: 14 files (0.1 MB) | Excluded: 0 files (see EXCLUDED.md)

| Doc | Purpose |
|---|---|
| SESSION.md | What this snapshot contains and the machine state |
| STRATEGY.md | Why it is shaped this way and how to integrate it |
| NEXT-STEPS.md | Ordered checklist to finish the objectives |
| EXCLUDED.md | Everything intentionally not pushed, with reasons |

Restore: `git clone https://github.com/whiterosecoffee/_TOOL-Dedupe.git` then `git switch backup/20261201-melissa`.