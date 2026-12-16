# SourceSpec Agent Skill

This directory contains SourceSpec's single optional agent skill:

- [`sourcespec/SKILL.md`](sourcespec/SKILL.md) — thin guide teaching coding agents when and how to run `sourcespec list`, `sourcespec inspect`, and `sourcespec impact`, plus how to record per-feature `.sourcespec/cache/runtime-edges.json` during browser BDD runs.

Install it explicitly into a repository with:

```bash
sourcespec init --skill
```

Refresh it later (without touching unrelated skills or user docs) with:

```bash
sourcespec update
```

SDD discovery and delivery workflow skills (`sdd-*`) are packaged and maintained independently of SourceSpec.
