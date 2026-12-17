# SourceSpec Agent Skill

This directory contains SourceSpec's single optional agent skill:

- [`sourcespec/SKILL.md`](sourcespec/SKILL.md) — thin guide teaching coding agents when and how to run `sourcespec list`, `sourcespec inspect`, and `sourcespec impact`, plus how to record per-feature `.sourcespec/cache/runtime-edges.json` during browser BDD runs.

Install it explicitly into a repository with:

```bash
sourcespec init --skill
```

## Updating an installation

Run this from the target project to refresh just the installed skill.

```bash
sourcespec update
```

The installer adds a SHA-256 checksum in an HTML comment at the end of the installed `SKILL.md`. An update checks that the file still matches the installed version. An older copy without a checksum can be marked automatically if it matches the current bundle exactly.

If the copy has changed or cannot be verified, review it and save any edits you want to keep. Use `sourcespec update --force` only when you intend to replace the file. For a custom installation, pass the same `--skills-dir` on each update.
