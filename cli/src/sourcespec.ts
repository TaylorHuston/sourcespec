#!/usr/bin/env node
import { loadOrBuildGraph } from './graph/cache.js'
import { resolveAppRoot } from './graph/extract-ts.js'
import { formatList, inspectTarget } from './graph/query.js'
import { runInit, runUpdate } from './init.js'

const [command, ...rest] = process.argv.slice(2)

const usage =
  'Usage:\n' +
  '  sourcespec inspect <target> [--app <path>] [--json] [--no-cache]\n' +
  '  sourcespec list [behaviors|endpoints|functions|tables|tests] [--app <path>] [--all] [--json] [--no-cache]\n' +
  '  sourcespec init [--app <path>] [--delivery] [--workflow] [--all-skills] [--skills-dir <dir>] [--force]\n' +
  '  sourcespec update [--app <path>] [--delivery] [--workflow] [--all-skills] [--skills-dir <dir>]\n'

function parseGraphFlags(args: string[]) {
  let appPath: string | undefined
  let json = false
  let noCache = false
  let all = false
  const positionals: string[] = []

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--app') {
      const next = args[++i]
      if (!next) throw new Error('--app requires a directory path')
      appPath = next
    } else if (arg === '--json') {
      json = true
    } else if (arg === '--no-cache') {
      noCache = true
    } else if (arg === '--all') {
      all = true
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`)
    } else {
      positionals.push(arg)
    }
  }

  return { appRoot: resolveAppRoot(appPath), json, noCache, all, positionals }
}

try {
  if (!command || command === '-h' || command === '--help') {
    console.log(usage)
  } else if (command === 'init') {
    runInit(rest)
  } else if (command === 'update') {
    runUpdate(rest)
  } else if (command === 'list') {
    const { appRoot, json, noCache, all, positionals } = parseGraphFlags(rest)
    if (positionals.length > 1) throw new Error('list accepts at most one optional kind filter')
    const { graph, cacheHit } = loadOrBuildGraph(appRoot, { noCache })
    const result = formatList(graph, positionals[0], { all })
    if (json) {
      console.log(JSON.stringify({ cacheHit, stats: graph.stats, items: result.items }, null, 2))
    } else {
      console.log(result.text)
    }
  } else if (command === 'inspect') {
    const { appRoot, json, noCache, positionals } = parseGraphFlags(rest)
    if (!positionals.length) {
      console.error('inspect requires a target (behavior, endpoint, function, table, or table.column)\n\n' + usage)
      process.exitCode = 2
    } else {
      const target = positionals.join(' ')
      const { graph, cacheHit } = loadOrBuildGraph(appRoot, { noCache })
      const result = inspectTarget(graph, target)
      if (json) {
        console.log(JSON.stringify({ cacheHit, ...result, text: undefined }, null, 2))
      } else {
        console.log(result.text)
      }
      if (result.matchedKind === 'not-found') process.exitCode = 1
    }
  } else {
    console.error(`Unknown command: ${command}\n\n${usage}`)
    process.exitCode = 2
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
}
