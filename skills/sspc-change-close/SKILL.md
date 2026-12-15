---
name: sspc-change-close
description: Verify behavioral reconciliation, audit existing scenario/test diffs against the approved delta, record concise completion evidence, and archive the Change folder out of active changes.
---

# Close out a behavioral Change

Conclude an active Change proposal (`workflow: sspc-change`) once its approved behavior has been implemented and verified — or when the user explicitly decides to abandon it. Keep active Changes cleanly separated from historical records without adding maintenance drag.

## Boundaries

- Close out **one selected Change** at a time. Never sweep unrelated Change folders or close a Change merely because code was written.
- Never silently fabricate passing tests or skip auditing scenario diffs. Report any unrun, failed, or skipped checks explicitly and ask before closing if verification is incomplete.
- Do not move or copy private planning records into a public repository without explicit authorization.
- Do not commit, push, or mutate Git history unless explicitly authorized.

## Change status values

Use a lightweight `status` frontmatter property in `change.md`:

- `draft` — proposal in progress, not yet approved
- `approved` — behavioral proposal accepted by the human
- `completed` — implemented, verified, scenario-audited, and archived
- `abandoned` — deliberately dropped without implementing, with rationale recorded, and archived

## Verify before closing as `completed`

Before closing an implemented Change, confirm:

1. **Concern 1 (Behaviors & Scenario-Diff Audit):**
   - Every approved **Add / Modify / Remove / Preserve** delta in `change.md` is reflected in the app's current-state behavioral baseline (`features/*.feature` or declared behavioral spec).
   - **Mandatory regression audit:** Inspect `git diff` on existing `features/*.feature` files and existing test assertions against the approved Change delta. If any previously existing scenario, step, or assertion was weakened, narrowed, or deleted without explicit authorization in the approved Change's **Modify** or **Remove** sections, **block closeout and surface the exact diff to the human** before archiving.
   - Fresh **full** BDD suite (not only targeted `.feature` runs — or an explicit passing CI full-suite run when CI owns full E2E verification), unit/integration tests, typecheck, and lint pass (or any environment limit is explicitly reported and accepted).
2. **Decisions (ADR check):**
   - Briefly check whether any consequential architectural, schema, or security tradeoff was made during implementation; if so, note it as a candidate for [sspc-adr](../sspc-adr/SKILL.md) (do not force ADRs for routine changes).
3. **Working tree sanity:**
   - Inspect `git status` in the owning repository so no unintended scratch files or broken temporary databases are left behind.
   - No committed YAML catalog reconciliation is required (the CLI's local `.sourcespec/cache/graph.json` is gitignored and refreshes automatically).

If closing as `abandoned`, skip implementation/reconciliation verification and confirm the user's explicit decision and reason for dropping the Change.

## Record closeout and archive

1. **Update `change.md` in place:**
   - Set frontmatter `status: completed` (or `status: abandoned`).
   - Preserve the original proposal body and approval notes.
   - Append a concise `## Closeout` section recording:
     - Date (`YYYY-MM-DD`) and outcome (`completed` or `abandoned`)
     - For `completed`: pointer(s) to updated `.feature`/test files, confirmation of the scenario-diff audit, verified commands/results (BDD, unit tests, typecheck/lint), any ADR pointer/candidate, and any explicitly accepted gaps
     - For `abandoned`: brief rationale
2. **Archive the Change directory:**
   - Move the Change directory (including any sibling `implementation-brief.md`) from its active home (for example, `docs/changes/<slug>/`) into the sibling `archive/` directory (`docs/changes/archive/<slug>/`).
   - Follow the app's declared Change home (or verified private Idea `proposals/sspc/archive/<slug>/` if private).
   - Fail closed if the archive destination already exists; ask before overwriting or renaming.
   - Keep `change.md` intact as history — do not delete it.

## Return handoff

Report the archived path, updated `status`, scenario-diff audit result, verification summary, and readiness for the user to review and commit. Stop before any Git mutation.
