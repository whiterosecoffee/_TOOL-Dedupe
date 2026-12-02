# Next steps - _TOOL-Dedupe
Ordered; done when every box is checked.
- [ ] 1. Review EXCLUDED.md; move any needed large files to OneDrive, Releases or Git LFS
- [ ] 2. If anything in EXCLUDED.md was ever committed elsewhere: rotate that credential
- [ ] 3. Open a PR from `backup/20261201-melissa` and review the diff; split into topic branches if large
- [ ] 4. Add `.gitignore` entries for generated or local-only paths

- [ ] 5. Prove independence: clone fresh into an empty folder and confirm the work builds/reads
- [ ] 6. Re-run the protocol at the end of each session (script is idempotent: new stamp, new branch)