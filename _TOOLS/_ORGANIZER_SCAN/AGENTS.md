# _ORGANIZER_SCAN

## Purpose

Inventory files and extract explicit standalone ideas from files, conversations, and sessions into a reviewable intake batch.

## Objectives

- Reuse extraction for byte-identical files on repeat scans
- Track skipped and unreadable inputs
- Feed the organizing index without modifying source material

## Methods

- **Incremental indexing**. Hash source bytes and reuse unchanged extraction.
- **Structured extraction**. Extract Markdown headings, JSON purpose fields, script declaration names and annotated shards.

Read the [component state](state.json) for the runnable artifact pins and the next verification.
