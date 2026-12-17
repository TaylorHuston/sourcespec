Feature: List and inspect the SourceSpec Behavior ↔ Code graph
  As a developer or agent exploring a repository
  I want to list indexed graph entities and inspect functions, tables, endpoints, and Gherkin behaviors
  So that I can trace deterministic static and runtime relationships with honest provenance

  Rule: sourcespec list stays compact by default and supports kind and substring filtering
    Scenario: Bare list prints graph counts plus behaviors, tables, and endpoints while omitting functions
      Given a full-stack fixture app with Prisma tables, Express endpoints, functions, tests, and Gherkin features
      When I run sourcespec list
      Then the list command succeeds
      And the list output includes Behaviors, Tables, and Endpoints sections
      And the list output omits the Functions section until requested

    Scenario: Filtered list supports kind filters and --match substring search
      Given a full-stack fixture app with Prisma tables, Express endpoints, functions, tests, and Gherkin features
      When I run sourcespec list functions
      Then the list command succeeds
      And the list output includes application function "normalizeScore"
      When I run sourcespec list with --match "rating"
      Then the list command succeeds
      And the list output matches rating-related behaviors and functions

  Rule: Inspecting a function folds inline callbacks and reports honest provenance
    Scenario: Function inspect folds .map callback callers and distinguishes direct vs transitive tests
      Given a full-stack fixture app with Prisma tables, Express endpoints, functions, tests, and Gherkin features
      When I run sourcespec inspect on "normalizeScore"
      Then the inspect command succeeds
      And the inspect output attributes the caller to enclosing function "averageRating"
      And the inspect output shows REST endpoint "GET /api/books/:isbn13"
      And the inspect output lists the direct unit test for "normalizeScore"

    Scenario: Function with zero static callers reports an honest non-dead-code note
      Given a full-stack fixture app with Prisma tables, Express endpoints, functions, tests, and Gherkin features
      When I run sourcespec inspect on "unusedHelper"
      Then the inspect command succeeds
      And the inspect output notes that no mapped static caller does not prove code is unused

  Rule: Inspecting tables, columns, and endpoints traces bidirectional dependencies
    Scenario: Column inspect lists explicit readers and upstream endpoints
      Given a full-stack fixture app with Prisma tables, Express endpoints, functions, tests, and Gherkin features
      When I run sourcespec inspect on "table:Review.hiddenAt"
      Then the inspect command succeeds
      And the inspect output lists reader "averageRating" and endpoint "GET /api/books/:isbn13"

    Scenario: Endpoint inspect lists downstream functions, tables, and mapped tests
      Given a full-stack fixture app with Prisma tables, Express endpoints, functions, tests, and Gherkin features
      When I run sourcespec inspect on "endpoint:GET:/api/books/:isbn13"
      Then the inspect command succeeds
      And the inspect output shows downstream function "averageRating" and table "Review"
      And the inspect output shows a Mapped tests section

  Rule: Forward behavior inspect uses the official Gherkin parser and Cucumber expressions
    Scenario: Official Gherkin parser expands Scenario Outlines, handles Rule Backgrounds, and ignores DocString pseudo-steps
      Given a fixture app with a Scenario Outline, a Rule-scoped Background, and a DocString containing "Given fake step"
      When I run sourcespec inspect on the outline scenario
      Then the inspect command succeeds
      And the outline step matches the Cucumber expression step definition and reaches the backing function
      And the Rule-scoped Background step is included
      And the DocString text "Given fake step" is not parsed as a Gherkin step

    Scenario: Observed runtime HTTP edges link a browser scenario to its endpoints, functions, and tables
      Given a full-stack fixture app with Prisma tables, Express endpoints, functions, tests, and Gherkin features
      When I run sourcespec inspect on behavior "Reader views a book rating summary"
      Then the inspect command succeeds
      And the inspect output links the behavior to "GET /api/books/:isbn13" via observed-runtime-http
      And the inspect output traces downstream into "averageRating" and table "Review"

  Rule: Graph queries keep generated files out of version control even before initialization
    Scenario: First query protects the graph without installing a skill or project README
      Given a TypeScript repository with no SourceSpec files
      When I query the repository using the default cache
      Then the command succeeds
      And ".sourcespec/.gitignore" ignores "cache/"
      And ".sourcespec/cache/graph.json" exists
      And no project README or agent skill was installed

    Scenario: A one-off query leaves a clean checkout untouched
      Given a TypeScript repository with no SourceSpec files
      When I query the repository without caching
      Then the command succeeds
      And the repository has no SourceSpec directory

    Scenario: A custom ignore file without a cache rule is preserved
      Given a TypeScript repository with a custom SourceSpec ignore file
      When I query the repository using the default cache
      Then the command succeeds
      And the original ignore file is intact and no graph was written
