import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { collectSourceFiles, extractGraph } from './extract-ts.js'
import type { SourceSpecGraph } from './types.js'

const GRAPH_CACHE_REL = '.sourcespec/cache/graph.json'
const RUNTIME_EDGES_REL = '.sourcespec/cache/runtime-edges.json'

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

function collectFeatureFiles(root: string, dir = root): string[] {
  if (!existsSync(dir)) return []
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(entry.name)) out.push(...collectFeatureFiles(root, full))
    } else if (entry.isFile() && entry.name.endsWith('.feature')) {
      out.push(full)
    }
  }
  return out
}

export function computeFingerprint(appRoot: string, scopeSubdir?: string): string {
  const hash = createHash('sha256')
  hash.update(`sourcespec-graph-v1:${scopeSubdir ?? '*'}\n`)

  const tracked = [
    ...collectSourceFiles(appRoot, appRoot, scopeSubdir),
    ...collectFeatureFiles(appRoot),
  ]

  for (const extra of [
    join(appRoot, 'prisma/schema.prisma'),
    join(appRoot, 'schema.prisma'),
    join(appRoot, 'tsconfig.json'),
    join(appRoot, RUNTIME_EDGES_REL),
  ]) {
    if (existsSync(extra)) tracked.push(extra)
  }

  tracked.sort()
  for (const file of tracked) {
    try {
      const st = statSync(file)
      const rel = relative(appRoot, file).replaceAll('\\', '/')
      hash.update(`${rel}:${st.size}:${Math.trunc(st.mtimeMs)}\n`)
    } catch {
      // Skip vanished transient files
    }
  }
  return hash.digest('hex').slice(0, 16)
}

export function loadOrBuildGraph(
  appRootInput: string,
  options: { noCache?: boolean; writeCache?: boolean; scope?: string } = {},
): { graph: SourceSpecGraph; cacheHit: boolean } {
  const appRoot = realpathSync(appRootInput)
  const scopeSlug = options.scope ? options.scope.replace(/[^A-Za-z0-9_-]+/g, '-') : ''
  const cacheRel = scopeSlug ? `.sourcespec/cache/graph-${scopeSlug}.json` : GRAPH_CACHE_REL
  const cachePath = join(appRoot, cacheRel)
  const fingerprint = computeFingerprint(appRoot, options.scope)

  if (!options.noCache && existsSync(cachePath)) {
    try {
      const cached = JSON.parse(readFileSync(cachePath, 'utf8')) as SourceSpecGraph
      if (cached?.version === 1 && cached.fingerprint === fingerprint && cached.appRoot === appRoot) {
        return { graph: cached, cacheHit: true }
      }
    } catch {
      // Fall through and rebuild
    }
  }

  const graph = extractGraph(appRoot, fingerprint, options.scope)

  if (options.writeCache ?? !options.noCache) {
    try {
      const cacheDir = join(appRoot, '.sourcespec/cache')
      mkdirSync(cacheDir, { recursive: true })
      const tmp = `${cachePath}.${process.pid}.tmp`
      writeFileSync(tmp, JSON.stringify(graph, null, 2) + '\n', 'utf8')
      renameSync(tmp, cachePath)
    } catch {
      // Cache write failure should not break read-only inspection
    }
  }

  return { graph, cacheHit: false }
}
