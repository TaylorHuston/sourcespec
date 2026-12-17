Feature: Initialize SourceSpec and update its optional CLI skill
  As a developer adopting SourceSpec in a repository
  I want clean CLI-only initialization with an optional opt-in SourceSpec skill
  So that SourceSpec stays independent of SDD and never touches unrelated skills or user docs

  Rule: Default initialization is CLI-only and warms the local graph cache
    Scenario: Bare sourcespec init creates gitignored cache, README, and stack summary without installing skills
      Given a TypeScript repository with no SourceSpec files
      When I run sourcespec init
      Then the command succeeds
      And ".sourcespec/.gitignore" ignores "cache/"
      And ".sourcespec/cache/graph.json" exists
      And ".sourcespec/README.md" documents list, inspect, and impact
      And no skills directory is created in ".agents/skills"

  Rule: Passing --skill installs only the single thin sourcespec skill
    Scenario: sourcespec init --skill installs only sourcespec/SKILL.md and never installs SDD or sspc-* skills
      Given a TypeScript repository with no SourceSpec files
      When I run sourcespec init with --skill
      Then the command succeeds
      And ".agents/skills/sourcespec/SKILL.md" exists with managed-by sourcespec metadata
      And no sspc-* or sdd-* skill directories were installed by SourceSpec

    Scenario: sourcespec init --skill supports a custom --skills-dir path
      Given a TypeScript repository with no SourceSpec files
      When I run sourcespec init with --skill and --skills-dir "custom-skills"
      Then the command succeeds
      And "custom-skills/sourcespec/SKILL.md" exists with managed-by sourcespec metadata

    Scenario: Legacy pack flags are removed and rejected
      Given a TypeScript repository with no SourceSpec files
      When I run sourcespec init with "--delivery"
      Then the command fails with an unknown option error

  Rule: Updating refreshes the managed sourcespec skill safely without touching SDD or deleting legacy sspc-* folders
    Scenario: sourcespec update refreshes an older managed sourcespec skill and leaves sdd-* and user docs intact
      Given a repository with an older managed sourcespec skill, an sdd-change skill, and a custom README
      When I run sourcespec update
      Then the command succeeds
      And ".agents/skills/sourcespec/SKILL.md" is updated to the latest bundled skill
      And ".agents/skills/sdd-change/SKILL.md" is unchanged
      And "README.md" is unchanged

    Scenario: sourcespec update warns about legacy sspc-* directories without deleting them
      Given a repository with a managed sourcespec skill and a legacy "sspc-behaviors" directory
      When I run sourcespec update
      Then the command succeeds
      And the output warns about legacy sspc-* directories
      And ".agents/skills/sspc-behaviors/SKILL.md" still exists untouched

    Scenario: sourcespec update refuses to overwrite an unmarked custom sourcespec skill unless --force is passed
      Given a repository with a custom unmarked ".agents/skills/sourcespec/SKILL.md"
      When I run sourcespec update
      Then the command fails refusing to overwrite an unmanaged skill file
      And ".agents/skills/sourcespec/SKILL.md" still contains the custom content
      When I run sourcespec update with --force
      Then the command succeeds
      And ".agents/skills/sourcespec/SKILL.md" is updated to the latest bundled skill

    Scenario: sourcespec update reports cleanly when the sourcespec skill is not installed
      Given a TypeScript repository with no SourceSpec files
      When I run sourcespec update
      Then the command succeeds
      And the output notes that no sourcespec skill is installed

    Scenario: Local edits survive a normal update even when the management marker is intact
      Given a TypeScript repository with no SourceSpec files
      When I run sourcespec init with --skill
      Then the command succeeds
      When I customize the installed skill without removing its management marker
      And I run sourcespec update
      Then the update refuses to replace the customized skill
      When I run sourcespec update with --force
      Then the command succeeds
      And ".agents/skills/sourcespec/SKILL.md" is updated to the latest bundled skill

    Scenario: An older managed copy without a verifiable baseline is kept
      Given a repository with an unverified managed skill
      When I run sourcespec update
      Then the update refuses to replace the customized skill
