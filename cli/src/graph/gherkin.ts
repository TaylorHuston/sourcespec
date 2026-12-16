import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import {
  CucumberExpression,
  type Expression,
  ParameterTypeRegistry,
  RegularExpression,
} from '@cucumber/cucumber-expressions'
import { AstBuilder, compile, GherkinClassicTokenMatcher, Parser } from '@cucumber/gherkin'
import { IdGenerator, type Feature, type Scenario, type Step } from '@cucumber/messages'
import type { BehaviorNode, BehaviorStep, GraphEdge, TestNode } from './types.js'

const IGNORED_DIRS = new Set([
  '.git',
  '.sourcespec',
  '.data',
  '.next',
  '.turbo',
  'node_modules',
  'dist',
  'build',
  'coverage',
  'playwright-report',
  'test-results',
])

function findFeatureFiles(root: string, dir = root): string[] {
  if (!existsSync(dir)) return []
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(entry.name)) out.push(...findFeatureFiles(root, full))
    } else if (entry.isFile() && entry.name.endsWith('.feature')) {
      out.push(full)
    }
  }
  return out
}

function slug(text: string): string {
  return (
    text
      .toLowerCase()
      .normalize('NFKC')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'scenario'
  )
}

function normalizeKeyword(raw: string, fallback: string): string {
  const kw = raw.trim()
  if (kw === 'Given' || kw === 'When' || kw === 'Then') return kw
  return fallback
}

function indexFeatureAst(feature: Feature) {
  const scenarioMeta = new Map<string, { scenario: Scenario; rule?: string }>()
  const stepMeta = new Map<string, { line: number; keyword: string }>()

  const recordSteps = (steps: readonly Step[]) => {
    let lastKw = 'Given'
    for (const s of steps) {
      const kw = normalizeKeyword(s.keyword, lastKw)
      lastKw = kw
      stepMeta.set(s.id, { line: s.location.line, keyword: kw })
    }
  }

  for (const child of feature.children) {
    if (child.background) {
      recordSteps(child.background.steps)
    } else if (child.scenario) {
      scenarioMeta.set(child.scenario.id, { scenario: child.scenario })
      recordSteps(child.scenario.steps)
    } else if (child.rule) {
      const ruleName = child.rule.name.trim() || undefined
      for (const rChild of child.rule.children) {
        if (rChild.background) {
          recordSteps(rChild.background.steps)
        } else if (rChild.scenario) {
          scenarioMeta.set(rChild.scenario.id, { scenario: rChild.scenario, rule: ruleName })
          recordSteps(rChild.scenario.steps)
        }
      }
    }
  }

  return { scenarioMeta, stepMeta }
}

export function extractGherkinBehaviors(appRoot: string): BehaviorNode[] {
  const files = findFeatureFiles(appRoot)
  const behaviors: BehaviorNode[] = []

  for (const filePath of files) {
    const relFile = relative(appRoot, filePath).replaceAll('\\', '/')
    const source = readFileSync(filePath, 'utf8')
    const newId = IdGenerator.incrementing()

    let gherkinDoc
    try {
      const parser = new Parser(new AstBuilder(newId), new GherkinClassicTokenMatcher())
      gherkinDoc = parser.parse(source)
    } catch {
      // Skip syntactically invalid .feature files without crashing graph extraction
      continue
    }

    const feature = gherkinDoc.feature
    if (!feature) continue

    const featureName = feature.name.trim() || relFile
    const { scenarioMeta, stepMeta } = indexFeatureAst(feature)
    const pickles = compile(gherkinDoc, relFile, newId)

    // Group compiled pickles back to their owning Scenario / Scenario Outline AST node
    const picklesByScenario = new Map<string, Array<(typeof pickles)[number]>>()
    for (const pickle of pickles) {
      const ownerId = pickle.astNodeIds[0]
      if (!ownerId) continue
      let list = picklesByScenario.get(ownerId)
      if (!list) {
        list = []
        picklesByScenario.set(ownerId, list)
      }
      list.push(pickle)
    }

    const usedIds = new Set<string>()
    for (const [scenarioId, { scenario, rule }] of scenarioMeta.entries()) {
      const scenarioName = scenario.name.trim() || `Line ${scenario.location.line}`
      const baseId = `behavior:${relFile}#${slug(scenarioName)}`
      let id = baseId
      let n = 2
      while (usedIds.has(id)) {
        id = `${baseId}-${n++}`
      }
      usedIds.add(id)

      const ownedPickles = picklesByScenario.get(scenarioId) ?? []
      const tagSet = new Set<string>()
      const steps: BehaviorStep[] = []
      const seenStepKeys = new Set<string>()

      if (ownedPickles.length) {
        for (const pickle of ownedPickles) {
          for (const tag of pickle.tags) tagSet.add(tag.name)
          for (const pStep of pickle.steps) {
            const astStepId = pStep.astNodeIds[0]
            const meta = astStepId ? stepMeta.get(astStepId) : undefined
            const line = meta?.line ?? scenario.location.line
            const keyword = meta?.keyword ?? 'Given'
            const text = pStep.text.trim()
            const key = `${line}:${text}`
            if (!seenStepKeys.has(key)) {
              seenStepKeys.add(key)
              steps.push({ keyword, text, line })
            }
          }
        }
      } else {
        // Fallback when a Scenario Outline has no Examples rows yet
        for (const tag of feature.tags) tagSet.add(tag.name)
        for (const tag of scenario.tags) tagSet.add(tag.name)
        for (const s of scenario.steps) {
          const meta = stepMeta.get(s.id)
          steps.push({
            keyword: meta?.keyword ?? 'Given',
            text: s.text.trim(),
            line: s.location.line,
          })
        }
      }

      behaviors.push({
        id,
        kind: 'behavior',
        feature: featureName,
        ...(rule ? { rule } : {}),
        scenario: scenarioName,
        file: relFile,
        line: scenario.location.line,
        tags: [...tagSet],
        steps,
      })
    }
  }

  return behaviors
}

function compileStepExpression(pattern: string, registry: ParameterTypeRegistry): Expression | null {
  if (!pattern) return null
  if (pattern.startsWith('/') && pattern.lastIndexOf('/') > 0) {
    const lastSlash = pattern.lastIndexOf('/')
    const body = pattern.slice(1, lastSlash)
    const flags = pattern.slice(lastSlash + 1)
    try {
      return new RegularExpression(new RegExp(body, flags), registry)
    } catch {
      return null
    }
  }

  try {
    return new CucumberExpression(pattern, registry)
  } catch {
    return null
  }
}

export function matchBehaviorsToSteps(behaviors: BehaviorNode[], stepNodes: TestNode[]): GraphEdge[] {
  const registry = new ParameterTypeRegistry()
  const compiled = stepNodes
    .filter((t) => t.framework === 'cucumber-step' && t.stepPattern)
    .map((t) => ({ node: t, expr: compileStepExpression(t.stepPattern!, registry) }))
    .filter((entry): entry is { node: TestNode; expr: Expression } => entry.expr !== null)

  const edges: GraphEdge[] = []
  const seen = new Set<string>()

  for (const behavior of behaviors) {
    for (const step of behavior.steps) {
      for (const { node, expr } of compiled) {
        if (expr.match(step.text)) {
          const key = `${behavior.id}=>${node.id}`
          if (!seen.has(key)) {
            seen.add(key)
            edges.push({
              from: behavior.id,
              to: node.id,
              kind: 'matches-step',
              provenance: 'gherkin-match',
              file: behavior.file,
              line: step.line,
              detail: `${step.keyword} ${step.text}`,
            })
          }
          break
        }
      }
    }
  }

  return edges
}
