---
name: sspc-close-change
description: Verify Concern 1 and Concern 2 reconciliation for an implemented (or abandoned) behavioral Change, set its status frontmatter, record concise completion evidence, and archive the Change folder out of active changes.
---

# Close out a behavioral Change

Conclude an active Change proposal (`workflow: sspc-change`) once its approved behavior has been implemented and reconciled — or when the user explicitly decides to abandon it. Keep active Changes cleanly separated from historical records without inventing heavy lifecycle machinery.

## Boundaries

- Close out **one selected Change** at a time. Never sweep unrelated Change folders or close a Change merely because code was written.
- Never silently fabricate passing tests or catalog checks. Report any unrun, failed, or skipped checks explicitly and ask before closing if verification is incomplete.
- Do not move or copy private planning records into a public repository without explicit authorization.
- Do not commit, push, or mutate Git history unless explicitly authorized.

## Change status values

Use a lightweight `status` frontmatter property in `change.md`:

- `draft` — proposal in progress, not yet approved
- `approved` — behavioral proposal accepted by the human
- `completed` — implemented, reconciled with Concern 1 and Concern 2, verified, and archived
- `abandoned` — deliberately dropped without implementing, with rationale recorded, and archived

## Verify before closing as `completed`

Before closing an implemented Change, confirm:

1. **Concern 1 (Behaviors):** Every approved **Add / Modify / Remove / Preserve** delta in `change.md` is reflected in the app's current-state behavioral baseline (`features/*.feature` or declared YAML Requirements), and the BDD / test suite passes (or any environment limit is explicitly reported and accepted).
2. **Concern 2 (Implementation & Decisions):**
   - Applicable SourceSpec catalogs (`sspc-functions check`, `sspc-tests check`, and `sspc-data-models check` where SQLite is used) pass against current source and schema.
   - Any consequential technical decision made during implementation is captured in an ADR (`sspc-adr`) if warranted.
3. **Working tree sanity:** Inspect `git status` in the owning repository so no unintended scratch files or broken temporary databases are left behind.

If closing as `abandoned`, skip implementation/reconciliation verification and confirm the user's explicit decision and reason for dropping the Change.

## Record closeout and archive

1. **Update `change.md` in place:**
   - Set frontmatter `status: completed` (or `status: abandoned`).
   - Preserve the original proposal body and approval notes.
   - Append a concise `## Closeout` section recording:
     - Date (`YYYY-MM-DD`) and outcome (`completed` or `abandoned`)
     - For `completed`: pointer(s) to updated Concern 1 `.feature`/requirement files, verified commands/results (BDD, unit tests, typecheck/lint, catalog checks), and any explicitly accepted gaps or follow-ups
     - For `abandoned`: brief rationale
2. **Archive the Change directory:**
   - Move the Change directory (including any sibling `implementation-brief.md`) from its active home (for example, `docs/changes/<slug>/`) into the sibling `archive/` directory (`docs/changes/archive/<slug>/`).
   - Follow the app's declared Change home (or verified private Idea `proposals/sspc/archive/<slug>/` if private).
   - Fail closed if the archive destination already exists; ask before overwriting or renaming.
   - Keep `change.md` intact as history — do not delete it.

## Return handoff

Report the archived path, updated `status`, verification summary (including any unrun checks or follow-up items), and readiness for the user to review and commit. Stop before any Git mutation.
