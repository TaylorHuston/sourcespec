Feature: Refresh a reviewed catalog
  As a maintainer
  I want catalog refreshes to preserve reviewed work or tell me when they cannot
  So that existing navigation links and annotations do not change silently

  Rule: Normal refresh preserves matching identities and reviewed annotations
    Scenario Outline: An additive edit keeps reviewed entries
      Given a reviewed <catalog> catalog
      When I add a definition and refresh the catalog normally
      Then the refresh succeeds and keeps the previous identity and reviewed annotations

      Examples:
        | catalog  |
        | function |
        | test     |

  Rule: Normal check and refresh fail without writing when a prior identity stops matching
    Scenario Outline: Removing a definition leaves the catalog unchanged
      Given a reviewed <catalog> catalog
      When I remove its reviewed definition and try to check and refresh the catalog
      Then both commands report the unmatched prior identity and leave the catalog unchanged

      Examples:
        | catalog  |
        | function |
        | test     |

    Scenario: Moving a position-identified callback leaves the catalog unchanged
      Given a reviewed function catalog for a position-identified callback
      When I shift that callback without changing its body and try to check and refresh the catalog
      Then both commands report the unmatched prior identity and leave the catalog unchanged

  Rule: Explicit replacement discards old catalog metadata without rewriting authored links
    Scenario Outline: Forced refresh replaces the old catalog and warns
      Given a reviewed <catalog> catalog with an authored reference to its entry
      When I replace the reviewed definition and explicitly force a refresh
      Then the refresh replaces the catalog and warns that reviewed data is lost
      And the authored reference is unchanged

      Examples:
        | catalog  |
        | function |
        | test     |

    Scenario: Explicit replacement does not bypass ambiguous source
      Given a reviewed test catalog
      When I introduce an ambiguous test declaration and explicitly force a refresh
      Then the command reports the ambiguity and leaves the catalog unchanged
