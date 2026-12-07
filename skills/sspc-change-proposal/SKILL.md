---
name: sspc-change-proposal
description: Turn a plain-language request into a reviewed behavioral Change proposal using existing Features, Rules and Scenarios. Pillar 3 planning only; no implementation plan or current-state spec edits.
---

# Behavioral Change planning

Help a developer, product manager, or composed caller describe what user-facing behavior should change and what must remain true. A Change can range from one rule to a capability spanning multiple Features or applications. Use Pillar 1 as the behavioral baseline; leave implementation discovery and execution to a separately authorized workflow.

## Inputs and scope

Accept the requested outcome, target product/app(s), an owning Idea if applicable, relevant behavioral records, and any constraints, requested destination, or existing Change. Reuse sufficient caller-provided context; do not require a technical plan or a ceremonial interview.

Read applicable workspace, Idea (if any), and repository guidance. Resolve the actual app and any Idea ownership from explicit input or verified mappings/front-door notes, not matching names. An app with a repository-owned Change convention does not need an Idea just to save a Change. Ask for essential missing scope; when composed, return the missing choice to the caller. If discussion-only, keep the result in chat; an unresolved destination need not block behavioral discussion.

Before saving, inspect the owning Git roots, branches and relevant status/diffs. Check the selected owner's existing Changes and relevant historical records for overlap; do not resume, overwrite or migrate one merely because it looks related. Revise an existing proposal only when selected by the user/caller, preserving unrelated content and prior decisions. Do not scaffold Ideas or change workspace mappings automatically.

## Understand the outcome

Work conversationally to establish:

- Why the change is wanted and who benefits.
- The observable difference between current and desired behavior.
- Scope, non-goals, compatibility, privacy and other durable constraints.
- Important success, failure, permission and recovery outcomes where relevant.

Ask questions only when answers materially affect the proposal. Label other assumptions and offer an early draft rather than forcing every unknown to be resolved first. Do not invent product decisions or treat an assumption as accepted behavior.

## Consult Pillar 1

Start with the relevant `.feature` files: Feature/User Story narratives, Rules, Scenarios, Backgrounds and Scenario Outlines/examples as applicable. Use file paths plus named elements to identify the baseline; preserve existing stable tags/IDs where present, without inventing a mandatory ID scheme. Search adjacent behavioral records only where needed to identify shared guarantees or conflicts.

An app's declared behavioral owner may still use Markdown Stories or YAML Requirements. Read those as legacy baseline evidence without silently converting them or requiring a parallel format. Missing or incomplete Pillar 1 records are a discovery gap, not proof that behavior is absent. Distinguish documented accepted behavior, requested behavior, and any supplied observations or test results. A passing run supports its exercised examples, not completeness.

No code blast-radius analysis, CLI check, or test run is a prerequisite for a behavioral proposal. Consult a contract or focused technical evidence only if needed to resolve a material behavioral constraint; record the resulting constraint or unresolved question, not an implementation plan. Never install tools, read user database rows, or activate services as a side effect.

## Describe the behavioral delta

For each relevant Feature, Rule or Scenario, identify:

- **Add:** new user-facing behavior or guarantee.
- **Modify:** existing behavior and how the accepted outcome should differ.
- **Remove:** behavior deliberately retired, including its user-facing consequences.
- **Preserve:** existing guarantees that must remain unchanged across this Change.

Use the fewest useful entries. Include concise proposed Story, Rule or Given/When/Then wording where it clarifies acceptance; a complete rewritten Feature is not required for every draft. Mark new names/paths as proposed. Explain categories with no identified changes briefly; do not manufacture entries for completeness.

Surface conflicts with existing guarantees, cross-Feature effects, assumptions, and unresolved decisions for human resolution. Preserve may overlap a modified Feature: name the particular guarantee that remains, not a blanket claim that the whole Feature is unchanged. Scope preservation to consequential invariants rather than copying the entire behavior inventory.

Do not prescribe functions, modules, migrations, step-definition implementations, test architecture, delivery slices, sequencing, or catalog refreshes. Observable constraints such as preserving existing users' saved data still belong in the proposal; how to satisfy them belongs to execution.

## Record and return one draft

Use [assets/change-template.md](assets/change-template.md). Resolve **one canonical home** for the Change:

1. Use an explicitly authorized destination for this Change, within applicable privacy and ownership rules.
2. Otherwise follow the app's declared Change convention (look in its `AGENTS.md` and the owning guide it links). A Change may live in the app repository, its Idea, or another named planning location. Do not invent a repo path when none is declared.
3. If no location is declared and a private Idea is verified, fall back to `<Idea>/proposals/sspc/<YYYY-MM-DD-short-slug>/change.md`. If no safe owner is known, or multiple apps disagree on the home, ask before saving. Discussion can continue in chat.

Keep one authoritative draft; link to it rather than keeping editable copies. Track lifecycle state with the lightweight `status` frontmatter field (`draft` while authoring, `approved` once the human explicitly approves the proposal, and `completed` or `abandoned` when closed out via `sspc-change-close`). Approval does not automatically move it. A planning invocation permits saving within the resolved scope, not implementation. Check collisions and use the owner's normal guarded write process. Honor discussion-only/no-write requests. Save only public-safe material in public repositories; moving or copying private planning there requires explicit approval for the material being transferred. Retain `workflow: sspc-change` as a pilot marker, not an SDD schema or CLI validation contract. Do not use inactive SDD Change stores.

Leave current `.feature` files, other accepted behavioral records, tests, code, contracts and databases unchanged. No new companion implementation plan, task ledger, CLI generator or lifecycle machinery is required. Do not migrate old proposal formats automatically.

Return the draft path (or chat-only proposal), outcome, add/modify/remove/preserve summary, and the material constraints/questions/gaps. Request human review; record approval or revisions only when explicitly given. When composed, return that decision requirement to the caller. Approval accepts the behavioral proposal; it does not authorize implementation, Git operations, deployment or service activation.

**Guided next-step handoff:** Once the human explicitly approves the Change (and `status: approved` is recorded), offer concrete next steps rather than stopping silently:
- **Recommended for changes touching existing behaviors, routes, or tables:** run [sspc-implementation-brief](../sspc-implementation-brief/SKILL.md) (which uses `sourcespec inspect` to map exact touchpoints and blast radius before editing code).
- **For trivial or isolated additions:** proceed directly to implementation and executable behavior updates via [sspc-behaviors](../sspc-behaviors/SKILL.md).
- Consequential technical decisions can be captured with [sspc-adr](../sspc-adr/SKILL.md), and once verified, close and archive the Change with [sspc-change-close](../sspc-change-close/SKILL.md). Stop and wait for the user's choice.

## First-pass verification

Review these cases without creating live product proposals:

- Small rule change: identify the modified outcome and preserved guarantees without a code plan.
- Cross-Feature capability: cover added/modified behavior across explicit app scopes without forcing delivery slices.
- Removal: name retired behavior and user-visible consequences; preserve unrelated behavior.
- Conflicting guarantee: expose the decision rather than silently weakening the baseline.
- Missing/legacy baseline: name the gap or legacy evidence; do not invent absence, migrate records or require catalog checks.
- Composed caller: use supplied context and approval; return unresolved decisions to the caller.
- Selected legacy proposal: preserve its history; revise only authorized content, without bulk migration.
- Destination: follow declared repo ownership without requiring an Idea; use the private Idea fallback when undeclared; ask for conflicting multi-app destinations or before transferring private material. Approval alone must not move the draft.

Check the template link and source/workspace-copy parity. Static review is not proof of live agent judgment; refine the pilot through actual authorized use.
