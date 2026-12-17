import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs'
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

export const cacheIgnoreRule = 'cache/\n'

// Queries can run before init. Never replace a custom ignore file or follow a
// symlink to write cache data. An unprotected checkout can still be queried.
function prepareCache(root: string): boolean {
  const dir = join(root, '.sourcespec')
  const ignore = join(dir, '.gitignore')
  const cache = join(dir, 'cache')
  try {
    mkdirSync(dir, { recursive: true })
    if (!lstatSync(dir).isDirectory()) return false
    const rules = lstatSync(ignore, { throwIfNoEntry: false })
    if (!rules) {
      writeFileSync(ignore, cacheIgnoreRule, { flag: 'wx' })
    } else {
      if (!rules.isFile()) return false
      const entries = readFileSync(ignore, 'utf8').split(/\r?\n/)
      let ignored = false
      for (const rule of entries) {
        if (/^\/?cache\/?$/.test(rule)) ignored = true
        if (rule.startsWith('!')) ignored = false
      }
      if (!ignored) return false
    }
    mkdirSync(cache, { recursive: true })
    return lstatSync(cache).isDirectory()
  } catch {
    return false
  }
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

  const wantsWrite = options.writeCache ?? !options.noCache
  const canWrite = wantsWrite && prepareCache(appRoot)
  if (wantsWrite && !canWrite) {
    console.warn('Skipping graph cache. Check directory permissions and the cache/ rule in .sourcespec/.gitignore.')
  }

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

  if (canWrite) {
    try {
      const tmp = `${cachePath}.${process.pid}.tmp`
      writeFileSync(tmp, JSON.stringify(graph, null, 2) + '\n', { flag: 'wx' })
      renameSync(tmp, cachePath)
    } catch {
      // Cache write failure should not break read-only inspection
    }
  }

  return { graph, cacheHit: false }
}
