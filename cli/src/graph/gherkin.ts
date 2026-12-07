import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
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
  return text
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'scenario'
}

export function extractGherkinBehaviors(appRoot: string): BehaviorNode[] {
  const files = findFeatureFiles(appRoot)
  const behaviors: BehaviorNode[] = []

  for (const filePath of files) {
    const relFile = relative(appRoot, filePath).replaceAll('\\', '/')
    const lines = readFileSync(filePath, 'utf8').split(/\r?\n/)

    let featureName = relFile
    let featureTags: string[] = []
    let currentRule: string | undefined
    let ruleTags: string[] = []
    let pendingTags: string[] = []
    let backgroundSteps: BehaviorStep[] = []
    let inBackground = false
    let currentScenario: BehaviorNode | null = null
    let lastStepKeyword = 'Given'
    const usedIds = new Set<string>()

    const flushScenario = () => {
      if (currentScenario) {
        behaviors.push(currentScenario)
        currentScenario = null
      }
    }

    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim()
      const lineNo = i + 1
      if (!trimmed || trimmed.startsWith('#')) continue

      if (trimmed.startsWith('@')) {
        const tags = trimmed.split(/\s+/).filter((t) => t.startsWith('@'))
        pendingTags.push(...tags)
        continue
      }

      const featureMatch = /^Feature:\s*(.*)$/.exec(trimmed)
      if (featureMatch) {
        flushScenario()
        featureName = featureMatch[1].trim() || relFile
        featureTags = [...pendingTags]
        pendingTags = []
        currentRule = undefined
        ruleTags = []
        backgroundSteps = []
        inBackground = false
        continue
      }

      const ruleMatch = /^Rule:\s*(.*)$/.exec(trimmed)
      if (ruleMatch) {
        flushScenario()
        currentRule = ruleMatch[1].trim()
        ruleTags = [...pendingTags]
        pendingTags = []
        inBackground = false
        continue
      }

      if (/^Background:/.test(trimmed)) {
        flushScenario()
        inBackground = true
        backgroundSteps = []
        pendingTags = []
        lastStepKeyword = 'Given'
        continue
      }

      const scenarioMatch = /^(?:Scenario Outline|Scenario Template|Scenario|Example):\s*(.*)$/.exec(trimmed)
      if (scenarioMatch) {
        flushScenario()
        inBackground = false
        const scenarioName = scenarioMatch[1].trim() || `Line ${lineNo}`
        const baseId = `behavior:${relFile}#${slug(scenarioName)}`
        let id = baseId
        let n = 2
        while (usedIds.has(id)) {
          id = `${baseId}-${n++}`
        }
        usedIds.add(id)
        const tags = [...new Set([...featureTags, ...ruleTags, ...pendingTags])]
        pendingTags = []
        lastStepKeyword = 'Given'
        currentScenario = {
          id,
          kind: 'behavior',
          feature: featureName,
          ...(currentRule ? { rule: currentRule } : {}),
          scenario: scenarioName,
          file: relFile,
          line: lineNo,
          tags,
          steps: [...backgroundSteps],
        }
        continue
      }

      if (/^(?:Examples|Scenarios):/.test(trimmed)) {
        pendingTags = []
        continue
      }

      const stepMatch = /^(Given|When|Then|And|But|\*)\s+(.*)$/.exec(trimmed)
      if (stepMatch) {
        const rawKw = stepMatch[1]
        const keyword = rawKw === 'And' || rawKw === 'But' || rawKw === '*' ? lastStepKeyword : rawKw
        lastStepKeyword = keyword
        const step: BehaviorStep = { keyword, text: stepMatch[2].trim(), line: lineNo }
        if (inBackground) backgroundSteps.push(step)
        else if (currentScenario) currentScenario.steps.push(step)
      }
    }

    flushScenario()
  }

  return behaviors
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Compile a Cucumber expression or regex literal string into a RegExp.
 * Handles common placeholders ({string}, {int}, {float}, {word}, {}),
 * optional text like "(s)", and alternative text like "book/books".
 */
function compileStepPattern(pattern: string): RegExp | null {
  if (!pattern) return null
  if (pattern.startsWith('/') && pattern.lastIndexOf('/') > 0) {
    const lastSlash = pattern.lastIndexOf('/')
    const body = pattern.slice(1, lastSlash)
    const flags = pattern.slice(lastSlash + 1)
    try {
      return new RegExp(body, flags)
    } catch {
      return null
    }
  }

  let expr = ''
  let i = 0
  while (i < pattern.length) {
    const ch = pattern[i]
    if (ch === '\\' && i + 1 < pattern.length) {
      expr += escapeRegex(pattern[i + 1])
      i += 2
    } else if (ch === '{') {
      const end = pattern.indexOf('}', i + 1)
      if (end === -1) {
        expr += escapeRegex(ch)
        i++
      } else {
        const token = pattern.slice(i + 1, end).trim()
        if (token === 'string') expr += `(?:"[^"]*"|'[^']*')`
        else if (token === 'int') expr += `-?\\d+`
        else if (token === 'float') expr += `-?\\d+(?:\\.\\d+)?`
        else if (token === 'word') expr += `[^\\s]+`
        else expr += `.+?`
        i = end + 1
      }
    } else if (ch === '(') {
      const end = pattern.indexOf(')', i + 1)
      if (end === -1) {
        expr += escapeRegex(ch)
        i++
      } else {
        expr += `(?:${escapeRegex(pattern.slice(i + 1, end))})?`
        i = end + 1
      }
    } else {
      expr += escapeRegex(ch)
      i++
    }
  }

  // Handle simple Cucumber word alternatives like "a/the" or "book/books".
  expr = expr.replace(/([A-Za-z0-9_-]+(?:\\\/[A-Za-z0-9_-]+)+)/g, (m) => {
    const parts = m.split('\\/')
    return `(?:${parts.join('|')})`
  })

  try {
    return new RegExp(`^${expr}$`)
  } catch {
    return null
  }
}

export function matchBehaviorsToSteps(
  behaviors: BehaviorNode[],
  stepNodes: TestNode[],
): GraphEdge[] {
  const compiled = stepNodes
    .filter((t) => t.framework === 'cucumber-step' && t.stepPattern)
    .map((t) => ({ node: t, regex: compileStepPattern(t.stepPattern!) }))
    .filter((entry): entry is { node: TestNode; regex: RegExp } => entry.regex !== null)

  const edges: GraphEdge[] = []
  const seen = new Set<string>()

  for (const behavior of behaviors) {
    for (const step of behavior.steps) {
      for (const { node, regex } of compiled) {
        if (regex.test(step.text)) {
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
