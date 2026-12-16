Feature: Reverse impact lookup from code to candidate user-facing rules
  As a maintainer changing a function, endpoint, table, or column
  I want a concise list of candidate user-facing Rules to recheck with evidence paths
  So that I can spot cross-feature invariants before editing without grepping every feature file

  Rule: Impact maps functions and endpoints to candidate Rules grouped by feature with evidence paths
    Scenario: Shared read-path helper lists candidate Rules across features with evidence paths
      Given an app with a shared read-path helper, a hub endpoint, a specific read endpoint, and feature rules
      When I run sourcespec impact on the shared read-path helper
      Then the impact command succeeds
      And the output lists candidate Rules grouped by feature with evidence paths and a recheck feature list
      And JSON impact output includes the structured candidate Rules and evidence paths

    Scenario: REST endpoint impact lists candidate Rules exercising that endpoint
      Given an app with a shared read-path helper, a hub endpoint, a specific read endpoint, and feature rules
      When I run sourcespec impact on the specific read endpoint
      Then the impact command succeeds
      And the output lists the Rules exercising that endpoint with observed runtime provenance

  Rule: Table and column impact distinguishes explicit column touches from full-row reads
    Scenario: Column impact labels explicit touches and full-row ORM reads distinctly
      Given an app with both an explicit column reader and a full-row ORM reader on Review
      When I run sourcespec impact on column "Review.hiddenAt"
      Then the impact command succeeds
      And the output includes Rules reached via the explicit column touch and via the full-row read
      And the full-row path is explicitly labeled as a full-row read

  Rule: High-fan-out hub endpoints are summarized by default and expanded with --all
    Scenario: Hub-only Rules stay summarized by default while specific-path Rules stay inline
      Given an app where a hub endpoint is exercised by more than half of all scenarios
      When I run sourcespec impact on the shared helper used by both a specific endpoint and the hub endpoint
      Then the impact command succeeds
      And Rules reached via the specific endpoint appear inline
      And Rules reached only via the hub endpoint are summarized under the hub section with a --all hint
      When I run sourcespec impact on the shared helper with --all
      Then the hub-only Rules are expanded inline

  Rule: Missing or stale runtime-edges produce a non-fatal warning without hiding static paths
    Scenario: Missing runtime-edges warns while keeping statically matched Rules
      Given an app with feature files, statically matched step endpoints, and no runtime-edges cache
      When I run sourcespec impact on the statically linked helper
      Then the impact command succeeds
      And the output warns that runtime-edges.json is missing
      And the output still lists the statically linked Rule

    Scenario: Stale runtime-edges older than a feature file emits a staleness warning
      Given an app whose runtime-edges cache is older than its newest feature file
      When I run sourcespec impact on the shared read-path helper
      Then the impact command succeeds
      And the output warns that runtime-edges.json is older than the newest feature file

  Rule: Non-code or unknown impact targets give clear guidance
    Scenario: Passing a behavior to impact points the caller to sourcespec inspect
      Given an app with a shared read-path helper, a hub endpoint, a specific read endpoint, and feature rules
      When I run sourcespec impact on a behavior scenario name
      Then the impact command exits cleanly with a hint to use sourcespec inspect

    Scenario: Passing an unknown target reports no match cleanly
      Given an app with a shared read-path helper, a hub endpoint, a specific read endpoint, and feature rules
      When I run sourcespec impact on "nonExistentSymbol"
      Then the impact command fails with a not-found message

  Rule: Inspect points callers to sourcespec impact when behaviors are mapped
    Scenario: Inspecting a function with mapped behaviors includes a pointer to sourcespec impact
      Given an app with a shared read-path helper, a hub endpoint, a specific read endpoint, and feature rules
      When I run sourcespec inspect on the shared read-path helper
      Then the inspect output includes a pointer to run sourcespec impact
