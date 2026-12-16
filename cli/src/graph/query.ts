import type {
  BehaviorNode,
  EndpointNode,
  FunctionNode,
  GraphEdge,
  GraphNode,
  NodeKind,
  SourceSpecGraph,
  TableNode,
  TestNode,
} from './types.js'

export interface InspectResult {
  query: string
  matchedKind: NodeKind | 'column' | 'feature' | 'ambiguous' | 'not-found'
  node?: GraphNode
  column?: string
  feature?: string
  matches?: GraphNode[]
  data?: Record<string, unknown>
  text: string
}

interface TableTouch {
  ownerId: string
  ownerLabel: string
  kind: 'reads' | 'writes'
  columns: string[]
  fullRow: boolean
  detail?: string
  via?: string
}

function labelOf(node: GraphNode): string {
  switch (node.kind) {
    case 'function':
      return `${node.file}#${node.name} (L${node.line})`
    case 'endpoint':
      return `${node.method} ${node.path} (${node.file}:L${node.line})`
    case 'table':
      return `${node.name} (${node.file}:L${node.line})`
    case 'test':
      return node.framework === 'cucumber-step'
        ? `${node.name} (${node.file}:L${node.line})`
        : `${node.suite.length ? `${node.suite.join(' > ')} > ` : ''}${node.name} (${node.file}:L${node.line})`
    case 'behavior':
      return `[${node.feature}] ${node.scenario} (${node.file}:L${node.line})`
  }
}

function buildAdjacency(graph: SourceSpecGraph) {
  const out = new Map<string, GraphEdge[]>()
  const inc = new Map<string, GraphEdge[]>()
  for (const e of graph.edges) {
    let o = out.get(e.from)
    if (!o) {
      o = []
      out.set(e.from, o)
    }
    o.push(e)
    let i = inc.get(e.to)
    if (!i) {
      i = []
      inc.set(e.to, i)
    }
    i.push(e)
  }
  return { out, inc }
}

interface EndpointSpecificity {
  totalScenarios: number
  hitsByEndpoint: Map<string, number>
  isShared: (endpointId: string) => boolean
  hitCount: (endpointId: string) => number
}

function computeEndpointSpecificity(graph: SourceSpecGraph, out: Map<string, GraphEdge[]>): EndpointSpecificity {
  const scenariosWithEndpoints = new Set<string>()
  const hitsByEndpoint = new Map<string, Set<string>>()

  for (const node of Object.values(graph.nodes)) {
    if (node.kind !== 'behavior') continue
    const epIds = new Set<string>()
    for (const e of out.get(node.id) ?? []) {
      if (e.kind === 'verifies' && graph.nodes[e.to]?.kind === 'endpoint') {
        epIds.add(e.to)
      } else if (e.kind === 'matches-step') {
        for (const se of out.get(e.to) ?? []) {
          if (graph.nodes[se.to]?.kind === 'endpoint') epIds.add(se.to)
        }
      }
    }
    if (epIds.size) {
      scenariosWithEndpoints.add(node.id)
      for (const epId of epIds) {
        let set = hitsByEndpoint.get(epId)
        if (!set) {
          set = new Set()
          hitsByEndpoint.set(epId, set)
        }
        set.add(node.id)
      }
    }
  }

  const totalScenarios = scenariosWithEndpoints.size
  const counts = new Map<string, number>()
  for (const [epId, set] of hitsByEndpoint.entries()) counts.set(epId, set.size)

  return {
    totalScenarios,
    hitsByEndpoint: counts,
    hitCount: (epId: string) => counts.get(epId) ?? 0,
    isShared: (epId: string) => totalScenarios >= 3 && (counts.get(epId) ?? 0) / totalScenarios >= 0.5,
  }
}

function isMutatingMethod(method: string): boolean {
  return method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS'
}

/** Walk upstream callers (`calls`, `handles`, `middleware`, `tests`, `verifies`, `matches-step`) from a starting node. */
function collectUpstream(
  graph: SourceSpecGraph,
  inc: Map<string, GraphEdge[]>,
  startId: string,
  maxDepth = 8,
) {
  const visited = new Map<string, { depth: number; path: string[]; viaProvenance: Set<string> }>()
  const queue: { id: string; depth: number; path: string[]; provenance: string }[] = [
    { id: startId, depth: 0, path: [startId], provenance: 'static' },
  ]

  while (queue.length) {
    const cur = queue.shift()!
    if (cur.depth >= maxDepth) continue
    for (const edge of inc.get(cur.id) ?? []) {
      if (
        edge.kind !== 'calls' &&
        edge.kind !== 'handles' &&
        edge.kind !== 'middleware' &&
        edge.kind !== 'tests' &&
        edge.kind !== 'verifies' &&
        edge.kind !== 'matches-step'
      ) {
        continue
      }
      const nextId = edge.from
      const nextDepth = cur.depth + 1
      const existing = visited.get(nextId)
      if (!existing) {
        visited.set(nextId, {
          depth: nextDepth,
          path: [nextId, ...cur.path],
          viaProvenance: new Set([edge.provenance]),
        })
        queue.push({ id: nextId, depth: nextDepth, path: [nextId, ...cur.path], provenance: edge.provenance })
      } else {
        existing.viaProvenance.add(edge.provenance)
      }
    }
  }
  return visited
}

/** Walk downstream (`handles`, `middleware`, `calls`) from a starting node to collect reachable functions & table touches. */
function collectDownstream(
  graph: SourceSpecGraph,
  out: Map<string, GraphEdge[]>,
  startIds: string[],
  maxDepth = 8,
) {
  const functions = new Map<string, number>() // fnId -> min depth
  const reads: TableTouch[] = []
  const writes: TableTouch[] = []
  const visited = new Set<string>(startIds)
  const queue: { id: string; depth: number }[] = startIds.map((id) => ({ id, depth: 0 }))

  while (queue.length) {
    const cur = queue.shift()!
    const curNode = graph.nodes[cur.id]
    for (const edge of out.get(cur.id) ?? []) {
      if (edge.kind === 'reads' || edge.kind === 'writes') {
        const targetTable = graph.nodes[edge.to]
        if (targetTable?.kind === 'table') {
          const touch: TableTouch = {
            ownerId: cur.id,
            ownerLabel: curNode ? labelOf(curNode) : cur.id,
            kind: edge.kind,
            columns: edge.columns ?? [],
            fullRow: Boolean(edge.fullRow),
            detail: edge.detail,
            via: cur.depth === 0 ? undefined : curNode ? labelOf(curNode) : cur.id,
          }
          if (edge.kind === 'reads') reads.push({ ...touch, ownerId: targetTable.id, ownerLabel: targetTable.name })
          else writes.push({ ...touch, ownerId: targetTable.id, ownerLabel: targetTable.name })
        }
      } else if (
        (edge.kind === 'calls' || edge.kind === 'handles' || edge.kind === 'tests') &&
        cur.depth < maxDepth
      ) {
        const target = graph.nodes[edge.to]
        if (target?.kind === 'function') {
          const prevDepth = functions.get(target.id)
          if (prevDepth === undefined || cur.depth + 1 < prevDepth) {
            functions.set(target.id, cur.depth + 1)
          }
        }
        if (!visited.has(edge.to)) {
          visited.add(edge.to)
          queue.push({ id: edge.to, depth: cur.depth + 1 })
        }
      }
    }
  }

  return { functions, reads, writes }
}

function appendCappedTestLines(
  lines: string[],
  items: { file: string; lineText: string }[],
  cap = 15,
) {
  if (items.length <= cap) {
    for (const item of items) lines.push(item.lineText)
    return
  }
  for (const item of items.slice(0, 10)) lines.push(item.lineText)
  const rest = items.slice(10)
  const byFile = new Map<string, number>()
  for (const item of rest) byFile.set(item.file, (byFile.get(item.file) ?? 0) + 1)
  const summary = [...byFile.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([f, n]) => `${f} (${n})`)
    .join(', ')
  lines.push(`  ... +${rest.length} more across ${byFile.size} files: ${summary}${byFile.size > 8 ? ', ...' : ''}`)
}

function summarizeTableTouches(touches: TableTouch[]): { table: string; columns: string[]; fullRow: boolean; via: string[] }[] {
  const byTable = new Map<string, { columns: Set<string>; fullRow: boolean; via: Set<string> }>()
  for (const t of touches) {
    let entry = byTable.get(t.ownerLabel)
    if (!entry) {
      entry = { columns: new Set(), fullRow: false, via: new Set() }
      byTable.set(t.ownerLabel, entry)
    }
    for (const c of t.columns) entry.columns.add(c)
    if (t.fullRow) entry.fullRow = true
    if (t.via) entry.via.add(t.via)
  }
  return [...byTable.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([table, info]) => ({
      table,
      columns: [...info.columns].sort(),
      fullRow: info.fullRow,
      via: [...info.via].sort(),
    }))
}

export function formatList(
  graph: SourceSpecGraph,
  filter?: string,
  options: { all?: boolean; match?: string } = {},
): { text: string; items: GraphNode[] } {
  const kindMap: Record<string, NodeKind> = {
    behavior: 'behavior',
    behaviors: 'behavior',
    endpoint: 'endpoint',
    endpoints: 'endpoint',
    function: 'function',
    functions: 'function',
    fn: 'function',
    table: 'table',
    tables: 'table',
    test: 'test',
    tests: 'test',
  }
  const targetKind = filter ? kindMap[filter.toLowerCase()] : undefined
  if (filter && !targetKind) {
    throw new Error(`Unknown list kind "${filter}". Use: behaviors, endpoints, functions, tables, or tests.`)
  }

  const matchLower = options.match?.toLowerCase()
  const allNodes = Object.values(graph.nodes)
  const filterNodes = (kind: NodeKind): GraphNode[] => {
    let list = allNodes.filter((n) => n.kind === kind)
    if (kind === 'function' && !options.all) {
      list = list.filter((n) => (n as FunctionNode).scope === 'application')
    }
    if (matchLower) {
      list = list.filter((n) => {
        if (n.kind === 'behavior') {
          return (
            n.id.toLowerCase().includes(matchLower) ||
            n.feature.toLowerCase().includes(matchLower) ||
            n.scenario.toLowerCase().includes(matchLower)
          )
        }
        return n.id.toLowerCase().includes(matchLower) || labelOf(n).toLowerCase().includes(matchLower)
      })
    }
    return list.sort((a, b) => a.id.localeCompare(b.id))
  }

  // Bare `list` stays compact on large repos: omit functions & tests unless explicitly requested or filtered via --match.
  const sections: NodeKind[] = targetKind
    ? [targetKind]
    : matchLower
      ? ['behavior', 'endpoint', 'table', 'function']
      : ['behavior', 'table', 'endpoint']

  const lines: string[] = []
  lines.push(
    `SourceSpec Graph (${graph.stats.files} TS/JS files | ${graph.stats.behaviors} behaviors | ${graph.stats.endpoints} endpoints | ${graph.stats.tables} tables | ${graph.stats.functions} functions | ${graph.stats.tests} tests | ${graph.stats.edges} edges${graph.stats.hasRuntimeEdges ? ' | runtime-edges: loaded' : ''})`,
  )
  if (!targetKind && !matchLower) {
    lines.push('Tip: use `list <behaviors|tables|endpoints|functions|tests>` or `list --match <substring>` to filter.')
  }

  const returnedItems: GraphNode[] = []
  const maxPerSection = targetKind || options.all ? Infinity : 80

  for (const kind of sections) {
    const items = filterNodes(kind)
    returnedItems.push(...items)
    lines.push('')
    const heading =
      kind === 'function' && !options.all
        ? `Functions (application scope: ${items.length}; pass --all to include test/tooling helpers)`
        : `${kind[0].toUpperCase()}${kind.slice(1)}s (${items.length})`
    lines.push(`## ${heading}`)
    if (!items.length) {
      lines.push('  (none)')
      continue
    }
    const shown = items.slice(0, maxPerSection)
    for (const item of shown) {
      if (item.kind === 'behavior') {
        lines.push(`  - ${item.id}  [${item.feature}] ${item.scenario}`)
      } else if (item.kind === 'endpoint') {
        lines.push(`  - ${item.id}  (${item.file}:L${item.line})`)
      } else if (item.kind === 'table') {
        lines.push(`  - ${item.id}  (${item.columns.length} cols, ${item.foreignKeys.length} FKs)`)
      } else if (item.kind === 'function') {
        lines.push(`  - ${item.id}  (L${item.line}${item.exported ? ', exported' : ''})`)
      } else {
        lines.push(`  - ${item.id}  [${item.framework}] (L${item.line})`)
      }
    }
    if (items.length > shown.length) {
      lines.push(`  ... +${items.length - shown.length} more (pass \`list ${kind}s\` or \`--match <query>\` to see them)`)
    }
  }

  return { text: lines.join('\n'), items: returnedItems }
}

function resolveTarget(
  graph: SourceSpecGraph,
  rawQuery: string,
): { kind: 'node'; node: GraphNode } | { kind: 'column'; table: TableNode; column: string } | { kind: 'feature'; file: string; behaviors: BehaviorNode[] } | { kind: 'ambiguous'; matches: GraphNode[] } | { kind: 'not-found' } {
  const q = rawQuery.trim()
  const all = Object.values(graph.nodes)

  // 1. Exact node ID match
  if (graph.nodes[q]) return { kind: 'node', node: graph.nodes[q] }

  // 2. Column match: table:Review.hiddenReason or Review.hiddenReason
  const colMatch = /^(?:table:)?([A-Za-z_][A-Za-z0-9_]*)\.([A-Za-z_][A-Za-z0-9_]*)$/.exec(q)
  if (colMatch) {
    const [, tName, colName] = colMatch
    const table = all.find((n): n is TableNode => n.kind === 'table' && n.name.toLowerCase() === tName.toLowerCase())
    if (table) {
      const col = table.columns.find((c) => c.name.toLowerCase() === colName.toLowerCase())
      if (col) return { kind: 'column', table, column: col.name }
    }
  }

  // 3. Feature file match: features/my-library.feature
  if (q.endsWith('.feature')) {
    const matches = all.filter((n): n is BehaviorNode => n.kind === 'behavior' && (n.file === q || n.file.endsWith(`/${q}`)))
    if (matches.length) return { kind: 'feature', file: matches[0].file, behaviors: matches }
  }

  // 4. Shorthand endpoint match: "GET /api/books" or "endpoint:GET:/api/books"
  const epSpaceMatch = /^(GET|POST|PUT|PATCH|DELETE)\s+(\/\S*)$/i.exec(q)
  if (epSpaceMatch) {
    const targetId = `endpoint:${epSpaceMatch[1].toUpperCase()}:${epSpaceMatch[2]}`
    if (graph.nodes[targetId]) return { kind: 'node', node: graph.nodes[targetId] }
  }

  // 5. Shorthand function match: "server/library.ts#finishedInYear" -> fn:server/library.ts#finishedInYear
  if (graph.nodes[`fn:${q}`]) return { kind: 'node', node: graph.nodes[`fn:${q}`] }
  if (graph.nodes[`table:${q}`]) return { kind: 'node', node: graph.nodes[`table:${q}`] }
  if (graph.nodes[`behavior:${q}`]) return { kind: 'node', node: graph.nodes[`behavior:${q}`] }

  // 6. Exact name match (case-insensitive) on table, function, endpoint path, or behavior scenario/feature
  const lower = q.toLowerCase()
  const exactTable = all.find((n): n is TableNode => n.kind === 'table' && n.name.toLowerCase() === lower)
  if (exactTable) return { kind: 'node', node: exactTable }

  const exactFns = all.filter((n): n is FunctionNode => n.kind === 'function' && n.name.toLowerCase() === lower)
  if (exactFns.length === 1) return { kind: 'node', node: exactFns[0] }
  if (exactFns.length > 1) return { kind: 'ambiguous', matches: exactFns }

  const exactBehaviors = all.filter(
    (n): n is BehaviorNode => n.kind === 'behavior' && n.scenario.toLowerCase() === lower,
  )
  if (exactBehaviors.length === 1) return { kind: 'node', node: exactBehaviors[0] }

  // Feature title exact match
  const byFeatureTitle = all.filter(
    (n): n is BehaviorNode => n.kind === 'behavior' && n.feature.toLowerCase() === lower,
  )
  if (byFeatureTitle.length) return { kind: 'feature', file: byFeatureTitle[0].file, behaviors: byFeatureTitle }

  // 7. Substring match across behaviors, endpoints, functions, tables
  const subMatches = all.filter((n) => {
    if (n.kind === 'behavior') {
      return n.scenario.toLowerCase().includes(lower) || n.feature.toLowerCase().includes(lower) || n.id.toLowerCase().includes(lower)
    }
    if (n.kind === 'endpoint') {
      return `${n.method} ${n.path}`.toLowerCase().includes(lower) || n.id.toLowerCase().includes(lower)
    }
    if (n.kind === 'function') {
      return n.name.toLowerCase().includes(lower) || n.id.toLowerCase().includes(lower)
    }
    if (n.kind === 'table') {
      return n.name.toLowerCase().includes(lower)
    }
    return n.name.toLowerCase().includes(lower) || n.id.toLowerCase().includes(lower)
  })

  if (subMatches.length === 1) return { kind: 'node', node: subMatches[0] }
  if (subMatches.length > 1) return { kind: 'ambiguous', matches: subMatches.slice(0, 20) }

  return { kind: 'not-found' }
}

export function inspectTarget(graph: SourceSpecGraph, rawQuery: string): InspectResult {
  const { out, inc } = buildAdjacency(graph)
  const resolved = resolveTarget(graph, rawQuery)

  if (resolved.kind === 'not-found') {
    return {
      query: rawQuery,
      matchedKind: 'not-found',
      text: `No node matched "${rawQuery}". Run \`sourcespec list\` to see available behaviors, endpoints, tables, and functions.`,
    }
  }

  if (resolved.kind === 'ambiguous') {
    const lines = [`Multiple nodes matched "${rawQuery}" (${resolved.matches.length}):`, '']
    for (const m of resolved.matches) lines.push(`  - ${m.id}  — ${labelOf(m)}`)
    lines.push('', 'Re-run with one of the exact IDs above.')
    return {
      query: rawQuery,
      matchedKind: 'ambiguous',
      matches: resolved.matches,
      text: lines.join('\n'),
    }
  }

  if (resolved.kind === 'column') {
    return renderTableOrColumn(graph, out, inc, resolved.table, resolved.column)
  }

  if (resolved.kind === 'feature') {
    return renderFeature(graph, out, inc, resolved.file, resolved.behaviors)
  }

  const node = resolved.node
  switch (node.kind) {
    case 'function':
      return renderFunction(graph, out, inc, node)
    case 'table':
      return renderTableOrColumn(graph, out, inc, node)
    case 'endpoint':
      return renderEndpoint(graph, out, inc, node)
    case 'behavior':
      return renderBehavior(graph, out, inc, node)
    case 'test':
      return renderTest(graph, out, inc, node)
  }
}

function renderFunction(
  graph: SourceSpecGraph,
  out: Map<string, GraphEdge[]>,
  inc: Map<string, GraphEdge[]>,
  fn: FunctionNode,
): InspectResult {
  const directCallers = (inc.get(fn.id) ?? [])
    .filter((e) => e.kind === 'calls' || e.kind === 'handles' || e.kind === 'middleware')
    .map((e) => ({ edge: e, node: graph.nodes[e.from] }))
    .filter((x) => x.node)

  const directCallees = (out.get(fn.id) ?? [])
    .filter((e) => e.kind === 'calls')
    .map((e) => ({ edge: e, node: graph.nodes[e.to] }))
    .filter((x) => x.node)

  const directReads = (out.get(fn.id) ?? []).filter((e) => e.kind === 'reads')
  const directWrites = (out.get(fn.id) ?? []).filter((e) => e.kind === 'writes')

  const upstream = collectUpstream(graph, inc, fn.id)
  const relyingEndpoints: { node: EndpointNode; depth: number }[] = []
  const directTests: { node: TestNode; provenance: string }[] = []
  const transitiveTests: { node: TestNode; depth: number; provenance: string }[] = []
  const behaviors: { node: BehaviorNode; provenance: string[] }[] = []

  for (const [id, info] of upstream.entries()) {
    const n = graph.nodes[id]
    if (!n) continue
    if (n.kind === 'endpoint') {
      relyingEndpoints.push({ node: n, depth: info.depth })
    } else if (n.kind === 'test' && n.framework === 'test-block') {
      const prov = [...info.viaProvenance].join(', ')
      if (info.depth === 1) directTests.push({ node: n, provenance: prov })
      else transitiveTests.push({ node: n, depth: info.depth, provenance: prov })
    } else if (n.kind === 'behavior') {
      behaviors.push({ node: n, provenance: [...info.viaProvenance] })
    }
  }

  relyingEndpoints.sort((a, b) => a.depth - b.depth || a.node.id.localeCompare(b.node.id))
  directTests.sort((a, b) => a.node.id.localeCompare(b.node.id))
  transitiveTests.sort((a, b) => a.depth - b.depth || a.node.id.localeCompare(b.node.id))
  behaviors.sort((a, b) => a.node.id.localeCompare(b.node.id))

  const lines: string[] = []
  lines.push(`# Function: ${fn.id}`)
  lines.push(`Location: ${fn.file}:L${fn.line}-${fn.endLine} | Scope: ${fn.scope} | Exported: ${fn.exported ? 'yes' : 'no'}`)

  lines.push('', '## Called by (direct, static)')
  if (!directCallers.length) {
    lines.push('  (none — 0 static app callers found; no mapped static caller does not prove code is unused)')
  } else {
    for (const { edge, node } of directCallers) {
      lines.push(`  - ${node.id}  [${edge.kind}, ${edge.provenance}] at ${edge.file}:L${edge.line}`)
    }
  }

  lines.push('', '## Calls (direct, static)')
  if (!directCallees.length) {
    lines.push('  (none — leaf function for project-owned calls)')
  } else {
    for (const { edge, node } of directCallees) {
      lines.push(`  - ${node.id}  [${edge.provenance}] at ${edge.file}:L${edge.line}`)
    }
  }

  lines.push('', '## REST Endpoints relying on this function')
  if (!relyingEndpoints.length) {
    lines.push('  (none)')
  } else {
    for (const { node, depth } of relyingEndpoints) {
      lines.push(`  - ${node.method} ${node.path}  (${node.file}:L${node.line}, ${depth === 1 ? 'direct' : `${depth} hops`})`)
    }
  }

  lines.push('', '## Data touched (direct, static)')
  if (!directReads.length && !directWrites.length) {
    lines.push('  (no direct table reads/writes)')
  } else {
    for (const e of directWrites) {
      const cols = e.columns?.length ? ` cols=[${e.columns.join(', ')}]` : ''
      lines.push(`  - WRITES ${e.to}${cols}  (${e.detail ?? 'write'} at L${e.line})`)
    }
    for (const e of directReads) {
      const cols = e.columns?.length ? ` cols=[${e.columns.join(', ')}]` : ''
      const rowNote = e.fullRow ? ' [full row]' : ''
      lines.push(`  - READS  ${e.to}${cols}${rowNote}  (${e.detail ?? 'read'} at L${e.line})`)
    }
  }

  lines.push('', `## Tests reaching this function (${directTests.length} direct, ${transitiveTests.length} transitive)`)
  if (!directTests.length && !transitiveTests.length) {
    lines.push('  (no static unit/HTTP tests found reaching this function)')
  } else {
    const formatted = [
      ...directTests.map((t) => ({ file: t.node.file, lineText: `  - [direct, ${t.provenance}] ${labelOf(t.node)}` })),
      ...transitiveTests.map((t) => ({
        file: t.node.file,
        lineText: `  - [transitive ${t.depth} hops, ${t.provenance}] ${labelOf(t.node)}`,
      })),
    ]
    appendCappedTestLines(lines, formatted)
  }

  lines.push('', '## Behaviors (Gherkin scenarios)')
  if (!behaviors.length) {
    lines.push(
      graph.stats.behaviors && !graph.stats.hasRuntimeEdges
        ? '  (none statically linked — run BDD with runtime-edges capture to link browser scenarios to endpoints)'
        : '  (none)',
    )
  } else {
    for (const b of behaviors) {
      lines.push(`  - [${b.provenance.join(', ')}] ${labelOf(b.node)}`)
    }
    lines.push(`  Tip: run \`sourcespec impact ${fn.name}\` for a Rule-grouped recheck list.`)
  }

  return {
    query: fn.id,
    matchedKind: 'function',
    node: fn,
    data: {
      calledBy: directCallers.map((c) => ({ id: c.node.id, kind: c.edge.kind, provenance: c.edge.provenance })),
      calls: directCallees.map((c) => ({ id: c.node.id, provenance: c.edge.provenance })),
      endpoints: relyingEndpoints.map((e) => ({ id: e.node.id, depth: e.depth })),
      writes: directWrites,
      reads: directReads,
      directTests: directTests.map((t) => ({ id: t.node.id, provenance: t.provenance })),
      transitiveTests: transitiveTests.map((t) => ({ id: t.node.id, depth: t.depth, provenance: t.provenance })),
      behaviors: behaviors.map((b) => ({ id: b.node.id, provenance: b.provenance })),
    },
    text: lines.join('\n'),
  }
}

function renderTableOrColumn(
  graph: SourceSpecGraph,
  out: Map<string, GraphEdge[]>,
  inc: Map<string, GraphEdge[]>,
  table: TableNode,
  column?: string,
): InspectResult {
  const incomingEdges = inc.get(table.id) ?? []
  const writes = incomingEdges.filter((e) => e.kind === 'writes')
  const reads = incomingEdges.filter((e) => e.kind === 'reads')

  const outgoingFks = table.foreignKeys
  const incomingFks = Object.values(graph.nodes)
    .filter((n): n is TableNode => n.kind === 'table' && n.id !== table.id)
    .flatMap((other) =>
      other.foreignKeys
        .filter((fk) => fk.toTable === table.name)
        .map((fk) => ({ fromTable: other.name, columns: fk.columns, toColumns: fk.toColumns, onDelete: fk.onDelete })),
    )

  const matchesCol = (e: GraphEdge) => !column || (e.columns?.includes(column) ?? false)
  const explicitWrites = writes.filter(matchesCol)
  const explicitReads = reads.filter(matchesCol)
  const fullRowReads = column ? reads.filter((e) => e.fullRow && !e.columns?.includes(column)) : []

  // Collect upstream endpoints, tests, and behaviors touching the writers/readers
  const affectedOwners = new Set<string>([
    ...explicitWrites.map((e) => e.from),
    ...explicitReads.map((e) => e.from),
    ...fullRowReads.map((e) => e.from),
  ])
  const endpoints = new Set<string>()
  const behaviors = new Map<string, Set<string>>()
  const tests = new Map<string, Set<string>>()

  for (const ownerId of affectedOwners) {
    const ownerNode = graph.nodes[ownerId]
    if (ownerNode?.kind === 'endpoint') endpoints.add(ownerId)
    const up = collectUpstream(graph, inc, ownerId)
    for (const [id, info] of up.entries()) {
      const n = graph.nodes[id]
      if (!n) continue
      if (n.kind === 'endpoint') endpoints.add(id)
      else if (n.kind === 'behavior') {
        let s = behaviors.get(id)
        if (!s) {
          s = new Set()
          behaviors.set(id, s)
        }
        for (const p of info.viaProvenance) s.add(p)
      } else if (n.kind === 'test' && n.framework === 'test-block') {
        let s = tests.get(id)
        if (!s) {
          s = new Set()
          tests.set(id, s)
        }
        for (const p of info.viaProvenance) s.add(p)
      }
    }
  }

  const lines: string[] = []
  lines.push(column ? `# Column: ${table.name}.${column}` : `# Table: ${table.name}`)
  lines.push(`Schema: ${table.file}:L${table.line}`)

  if (!column) {
    lines.push(
      `Columns (${table.columns.length}): ${table.columns.map((c) => `${c.name}:${c.type}${c.optional ? '?' : ''}${c.isId ? ' [id]' : ''}`).join(', ')}`,
    )
  } else {
    const colInfo = table.columns.find((c) => c.name === column)
    if (colInfo) {
      lines.push(`Type: ${colInfo.type}${colInfo.optional ? '?' : ''}${colInfo.isId ? ' [primary key]' : ''}`)
    }
  }

  lines.push('', '## Foreign Key Relationships')
  if (!outgoingFks.length && !incomingFks.length) {
    lines.push('  (none)')
  } else {
    for (const fk of outgoingFks) {
      lines.push(`  - ${table.name}(${fk.columns.join(', ')}) -> ${fk.toTable}(${fk.toColumns.join(', ')})${fk.onDelete ? ` [onDelete: ${fk.onDelete}]` : ''}`)
    }
    for (const fk of incomingFks) {
      lines.push(`  - ${fk.fromTable}(${fk.columns.join(', ')}) -> ${table.name}(${fk.toColumns.join(', ')})${fk.onDelete ? ` [onDelete: ${fk.onDelete}]` : ''}`)
    }
  }

  const isTestOwner = (id: string) => {
    const n = graph.nodes[id]
    return n?.kind === 'test' || (n?.kind === 'function' && n.scope === 'test')
  }
  const appWrites = explicitWrites.filter((e) => !isTestOwner(e.from))
  const testWrites = explicitWrites.filter((e) => isTestOwner(e.from))
  const appReads = explicitReads.filter((e) => !isTestOwner(e.from))
  const testReads = explicitReads.filter((e) => isTestOwner(e.from))
  const appFullRowReads = fullRowReads.filter((e) => !isTestOwner(e.from))

  lines.push('', column ? `## Application writers explicitly touching ${table.name}.${column} (static)` : '## Application writers (static)')
  if (!appWrites.length) {
    lines.push('  (none)')
  } else {
    for (const e of appWrites) {
      const owner = graph.nodes[e.from]
      const cols = e.columns?.length ? ` cols=[${e.columns.join(', ')}]` : ''
      lines.push(`  - ${owner ? labelOf(owner) : e.from}  via ${e.detail}${cols} (L${e.line})`)
    }
  }

  lines.push('', column ? `## Application readers explicitly referencing ${table.name}.${column} (static)` : '## Application readers (static)')
  if (!appReads.length) {
    lines.push('  (none)')
  } else {
    for (const e of appReads) {
      const owner = graph.nodes[e.from]
      const cols = e.columns?.length ? ` cols=[${e.columns.join(', ')}]` : ''
      const rowNote = e.fullRow ? ' [full row]' : ''
      lines.push(`  - ${owner ? labelOf(owner) : e.from}  via ${e.detail}${cols}${rowNote} (L${e.line})`)
    }
  }

  if (column && appFullRowReads.length) {
    lines.push('', `## Application full-table readers (no select — implicitly read ${table.name}.${column})`)
    for (const e of appFullRowReads) {
      const owner = graph.nodes[e.from]
      lines.push(`  - ${owner ? labelOf(owner) : e.from}  via ${e.detail} (L${e.line})`)
    }
  }

  if (testWrites.length || testReads.length) {
    lines.push('', `## Direct test-fixture access (${testWrites.length} writes, ${testReads.length} reads)`)
    for (const e of testWrites) {
      const owner = graph.nodes[e.from]
      lines.push(`  - WRITES ${owner ? labelOf(owner) : e.from}  via ${e.detail} (L${e.line})`)
    }
    for (const e of testReads) {
      const owner = graph.nodes[e.from]
      lines.push(`  - READS  ${owner ? labelOf(owner) : e.from}  via ${e.detail} (L${e.line})`)
    }
  }

  lines.push('', `## Endpoints affected (${endpoints.size})`)
  if (!endpoints.size) lines.push('  (none)')
  else {
    for (const id of [...endpoints].sort()) {
      const ep = graph.nodes[id] as EndpointNode
      lines.push(`  - ${ep.method} ${ep.path}  (${ep.file}:L${ep.line})`)
    }
  }

  lines.push('', `## Behaviors & Tests affected (${behaviors.size} behaviors, ${tests.size} unit/HTTP tests)`)
  if (!behaviors.size && !tests.size) {
    lines.push('  (none linked)')
  } else {
    for (const [id, prov] of [...behaviors.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      lines.push(`  - [behavior, ${[...prov].join(', ')}] ${labelOf(graph.nodes[id])}`)
    }
    if (behaviors.size) {
      const impactRef = column ? `${table.name}.${column}` : table.name
      lines.push(`  Tip: run \`sourcespec impact ${impactRef}\` for a Rule-grouped recheck list.`)
    }
    const testLines = [...tests.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([id, prov]) => {
        const n = graph.nodes[id] as TestNode
        return { file: n.file, lineText: `  - [test, ${[...prov].join(', ')}] ${labelOf(n)}` }
      })
    appendCappedTestLines(lines, testLines)
  }

  void out
  return {
    query: column ? `table:${table.name}.${column}` : table.id,
    matchedKind: column ? 'column' : 'table',
    node: table,
    ...(column ? { column } : {}),
    data: {
      table: table.name,
      ...(column ? { column } : {}),
      writes: explicitWrites,
      reads: explicitReads,
      fullRowReads,
      endpoints: [...endpoints].sort(),
      behaviors: [...behaviors.keys()].sort(),
      tests: [...tests.keys()].sort(),
    },
    text: lines.join('\n'),
  }
}

function renderEndpoint(
  graph: SourceSpecGraph,
  out: Map<string, GraphEdge[]>,
  inc: Map<string, GraphEdge[]>,
  ep: EndpointNode,
): InspectResult {
  const outEdges = out.get(ep.id) ?? []
  const middleware = outEdges.filter((e) => e.kind === 'middleware').map((e) => graph.nodes[e.to]).filter(Boolean)
  const handlers = outEdges.filter((e) => e.kind === 'handles').map((e) => graph.nodes[e.to]).filter(Boolean)

  const downstream = collectDownstream(graph, out, [ep.id])
  const readsSummary = summarizeTableTouches(downstream.reads)
  const writesSummary = summarizeTableTouches(downstream.writes)

  const incEdges = inc.get(ep.id) ?? []
  const directTests = incEdges
    .filter((e) => e.kind === 'tests')
    .map((e) => ({ node: graph.nodes[e.from], provenance: e.provenance, detail: e.detail }))
    .filter((x) => x.node)
  const directBehaviors = incEdges
    .filter((e) => e.kind === 'verifies')
    .map((e) => ({ node: graph.nodes[e.from], provenance: e.provenance, detail: e.detail }))
    .filter((x) => x.node)

  // Also include behaviors linked via step definitions that statically call this endpoint
  const upstream = collectUpstream(graph, inc, ep.id)
  const allBehaviors = new Map<string, Set<string>>()
  for (const b of directBehaviors) {
    let s = allBehaviors.get(b.node.id)
    if (!s) {
      s = new Set()
      allBehaviors.set(b.node.id, s)
    }
    s.add(b.provenance)
  }
  for (const [id, info] of upstream.entries()) {
    if (graph.nodes[id]?.kind === 'behavior') {
      let s = allBehaviors.get(id)
      if (!s) {
        s = new Set()
        allBehaviors.set(id, s)
      }
      for (const p of info.viaProvenance) s.add(p)
    }
  }

  const lines: string[] = []
  lines.push(`# Endpoint: ${ep.method} ${ep.path}`)
  lines.push(`ID: ${ep.id} | Defined: ${ep.file}:L${ep.line}-${ep.endLine}`)

  lines.push('', '## Middleware & Handlers (static)')
  if (!middleware.length && !handlers.length) {
    lines.push('  - (inline route handler in ' + `${ep.file}:L${ep.line}` + ')')
  } else {
    for (const m of middleware) lines.push(`  - [middleware] ${labelOf(m)}`)
    for (const h of handlers) lines.push(`  - [handler]    ${labelOf(h)}`)
  }

  lines.push('', `## Downstream functions (${downstream.functions.size}, static)`)
  if (!downstream.functions.size) {
    lines.push('  (none)')
  } else {
    const sorted = [...downstream.functions.entries()].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))
    for (const [fnId, depth] of sorted) {
      lines.push(`  - [depth ${depth}] ${labelOf(graph.nodes[fnId])}`)
    }
  }

  lines.push('', '## Data touched (static across handler + downstream)')
  if (!writesSummary.length && !readsSummary.length) {
    lines.push('  (no Prisma table access detected)')
  } else {
    for (const w of writesSummary) {
      lines.push(`  - WRITES table:${w.table}${w.columns.length ? ` cols=[${w.columns.join(', ')}]` : ''}`)
    }
    for (const r of readsSummary) {
      lines.push(`  - READS  table:${r.table}${r.columns.length ? ` cols=[${r.columns.join(', ')}]` : ''}${r.fullRow ? ' [full row]' : ''}`)
    }
  }

  lines.push('', `## Mapped tests (${directTests.length})`)
  if (!directTests.length) lines.push('  (none statically linked)')
  else {
    appendCappedTestLines(
      lines,
      directTests.map((t) => ({ file: (t.node as TestNode).file, lineText: `  - [${t.provenance}] ${labelOf(t.node)}` })),
    )
  }

  lines.push('', `## Behaviors exercising this endpoint (${allBehaviors.size})`)
  if (!allBehaviors.size) {
    lines.push(
      graph.stats.behaviors && !graph.stats.hasRuntimeEdges
        ? '  (none — run BDD with runtime-edges capture to record browser scenarios hitting this endpoint)'
        : '  (none)',
    )
  } else {
    for (const [bId, prov] of [...allBehaviors.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      lines.push(`  - [${[...prov].join(', ')}] ${labelOf(graph.nodes[bId])}`)
    }
    lines.push(`  Tip: run \`sourcespec impact "${ep.method} ${ep.path}"\` for a Rule-grouped recheck list.`)
  }

  return {
    query: ep.id,
    matchedKind: 'endpoint',
    node: ep,
    data: {
      middleware: middleware.map((m) => m.id),
      handlers: handlers.map((h) => h.id),
      downstreamFunctions: [...downstream.functions.entries()].map(([id, depth]) => ({ id, depth })),
      writes: writesSummary,
      reads: readsSummary,
      tests: directTests.map((t) => ({ id: t.node.id, provenance: t.provenance })),
      behaviors: [...allBehaviors.entries()].map(([id, p]) => ({ id, provenance: [...p] })),
    },
    text: lines.join('\n'),
  }
}

function renderBehavior(
  graph: SourceSpecGraph,
  out: Map<string, GraphEdge[]>,
  inc: Map<string, GraphEdge[]>,
  behavior: BehaviorNode,
): InspectResult {
  const specificity = computeEndpointSpecificity(graph, out)
  const outEdges = out.get(behavior.id) ?? []
  const matchedSteps = outEdges
    .filter((e) => e.kind === 'matches-step')
    .map((e) => ({ edge: e, node: graph.nodes[e.to] as TestNode }))
    .filter((x) => x.node)

  const observedEndpoints = outEdges
    .filter((e) => e.kind === 'verifies')
    .map((e) => ({ edge: e, node: graph.nodes[e.to] as EndpointNode }))
    .filter((x) => x.node)

  // Also check any endpoints or functions statically reached from the matched step definitions
  const staticEndpointIds = new Set<string>()
  const stepIds = matchedSteps.map((s) => s.node.id)
  const stepDownstream = collectDownstream(graph, out, stepIds)
  for (const stepId of stepIds) {
    for (const e of out.get(stepId) ?? []) {
      if (graph.nodes[e.to]?.kind === 'endpoint') staticEndpointIds.add(e.to)
    }
  }

  const allEndpointIds = new Map<string, Set<string>>()
  for (const ep of observedEndpoints) {
    let s = allEndpointIds.get(ep.node.id)
    if (!s) {
      s = new Set()
      allEndpointIds.set(ep.node.id, s)
    }
    s.add(ep.edge.provenance)
  }
  for (const epId of staticEndpointIds) {
    let s = allEndpointIds.get(epId)
    if (!s) {
      s = new Set()
      allEndpointIds.set(epId, s)
    }
    s.add('static-http')
  }

  // Partition endpoints into behavior-specific vs. shared/ambient (>=50% of recorded scenarios when N>=3)
  const sortEndpoints = (a: [string, Set<string>], b: [string, Set<string>]) => {
    const epA = graph.nodes[a[0]] as EndpointNode
    const epB = graph.nodes[b[0]] as EndpointNode
    const mutA = isMutatingMethod(epA.method) ? 0 : 1
    const mutB = isMutatingMethod(epB.method) ? 0 : 1
    if (mutA !== mutB) return mutA - mutB
    const hitsDiff = specificity.hitCount(a[0]) - specificity.hitCount(b[0])
    if (hitsDiff !== 0) return hitsDiff
    return a[0].localeCompare(b[0])
  }

  const specificEndpoints = [...allEndpointIds.entries()]
    .filter(([epId]) => !specificity.isShared(epId))
    .sort(sortEndpoints)
  const sharedEndpoints = [...allEndpointIds.entries()]
    .filter(([epId]) => specificity.isShared(epId))
    .sort(sortEndpoints)

  // Trace primary functions & data models from behavior-specific endpoints (+ direct step calls)
  const primaryEpIds = specificEndpoints.length ? specificEndpoints.map(([id]) => id) : [...allEndpointIds.keys()]
  const primaryDownstream = collectDownstream(graph, out, primaryEpIds)
  const sharedDownstream = sharedEndpoints.length
    ? collectDownstream(graph, out, sharedEndpoints.map(([id]) => id))
    : { functions: new Map<string, number>(), reads: [], writes: [] }

  const primaryReads = summarizeTableTouches([...stepDownstream.reads, ...primaryDownstream.reads])
  const primaryWrites = summarizeTableTouches([...stepDownstream.writes, ...primaryDownstream.writes])

  const appFunctions = new Map<string, { depth: number; provenance: Set<string> }>()
  for (const [fnId, depth] of stepDownstream.functions.entries()) {
    const fn = graph.nodes[fnId] as FunctionNode
    if (fn.scope === 'application') {
      appFunctions.set(fnId, { depth, provenance: new Set(['static via step']) })
    }
  }
  for (const [fnId, depth] of primaryDownstream.functions.entries()) {
    const fn = graph.nodes[fnId] as FunctionNode
    if (fn.scope !== 'application') continue
    const existing = appFunctions.get(fnId)
    if (!existing) {
      appFunctions.set(fnId, { depth, provenance: new Set(['static via exercised endpoint']) })
    } else {
      existing.provenance.add('static via exercised endpoint')
      if (depth < existing.depth) existing.depth = depth
    }
  }

  const sharedOnlyFunctions = [...sharedDownstream.functions.keys()]
    .filter((fnId) => (graph.nodes[fnId] as FunctionNode)?.scope === 'application' && !appFunctions.has(fnId))
    .sort()

  const formatHitTag = (epId: string) =>
    specificity.totalScenarios >= 2
      ? `${specificity.hitCount(epId)}/${specificity.totalScenarios} scenarios`
      : null

  const lines: string[] = []
  lines.push(`# Behavior: ${behavior.scenario}`)
  lines.push(`Feature: ${behavior.feature}${behavior.rule ? ` | Rule: ${behavior.rule}` : ''}`)
  lines.push(`ID: ${behavior.id} | File: ${behavior.file}:L${behavior.line}${behavior.tags.length ? ` | Tags: ${behavior.tags.join(' ')}` : ''}`)

  lines.push('', `## Matched step definitions (${matchedSteps.length}, gherkin-match)`)
  if (!matchedSteps.length) lines.push('  (no step definitions matched)')
  else {
    for (const { node } of matchedSteps) {
      lines.push(`  - ${node.name}  (${node.file}:L${node.line})`)
    }
  }

  lines.push('', `## Behavior-specific endpoints (${specificEndpoints.length})`)
  if (!specificEndpoints.length && !sharedEndpoints.length) {
    lines.push(
      behavior.tags.includes('@browser') && !graph.stats.hasRuntimeEdges
        ? '  (none — browser scenario crosses HTTP; capture .sourcespec/cache/runtime-edges.json during `npm run bdd` to bridge)'
        : '  (none)',
    )
  } else if (!specificEndpoints.length) {
    lines.push('  (none — all exercised endpoints are shared across >=50% of scenarios; see Shared section below)')
  } else {
    for (const [epId, prov] of specificEndpoints) {
      const ep = graph.nodes[epId] as EndpointNode
      const hitTag = formatHitTag(epId)
      lines.push(`  - ${ep.method} ${ep.path}  [${[...prov, ...(hitTag ? [hitTag] : [])].join(', ')}] (${ep.file}:L${ep.line})`)
    }
  }

  lines.push('', `## Primary application functions (${appFunctions.size})`)
  if (!appFunctions.size) lines.push('  (none reached)')
  else {
    const sorted = [...appFunctions.entries()].sort((a, b) => a[1].depth - b[1].depth || a[0].localeCompare(b[0]))
    for (const [fnId, info] of sorted) {
      lines.push(`  - [depth ${info.depth}, ${[...info.provenance].join(', ')}] ${labelOf(graph.nodes[fnId])}`)
    }
  }

  lines.push('', '## Primary data models involved')
  if (!primaryWrites.length && !primaryReads.length) {
    lines.push('  (none reached)')
  } else {
    for (const w of primaryWrites) {
      lines.push(`  - WRITES table:${w.table}${w.columns.length ? ` cols=[${w.columns.join(', ')}]` : ''}`)
    }
    for (const r of primaryReads) {
      lines.push(`  - READS  table:${r.table}${r.columns.length ? ` cols=[${r.columns.join(', ')}]` : ''}${r.fullRow ? ' [full row]' : ''}`)
    }
  }

  if (sharedEndpoints.length) {
    lines.push('', `## Shared / ambient infrastructure (${sharedEndpoints.length} endpoints hit by >=50% of recorded scenarios)`)
    for (const [epId, prov] of sharedEndpoints) {
      const ep = graph.nodes[epId] as EndpointNode
      const hitTag = formatHitTag(epId)
      lines.push(`  - ${ep.method} ${ep.path}  [shared: ${hitTag}, ${[...prov].join(', ')}] (${ep.file}:L${ep.line})`)
    }
    if (sharedOnlyFunctions.length) {
      lines.push(`  - Additional shared functions (${sharedOnlyFunctions.length}): ${sharedOnlyFunctions.map((id) => (graph.nodes[id] as FunctionNode).name).join(', ')}`)
    }
  }

  void inc
  return {
    query: behavior.id,
    matchedKind: 'behavior',
    node: behavior,
    data: {
      steps: matchedSteps.map((s) => s.node.id),
      specificEndpoints: specificEndpoints.map(([id, p]) => ({ id, provenance: [...p], hits: specificity.hitCount(id), totalScenarios: specificity.totalScenarios })),
      sharedEndpoints: sharedEndpoints.map(([id, p]) => ({ id, provenance: [...p], hits: specificity.hitCount(id), totalScenarios: specificity.totalScenarios })),
      endpoints: [...allEndpointIds.entries()].map(([id, p]) => ({ id, provenance: [...p] })),
      functions: [...appFunctions.entries()].map(([id, info]) => ({ id, depth: info.depth, provenance: [...info.provenance] })),
      sharedOnlyFunctions,
      writes: primaryWrites,
      reads: primaryReads,
    },
    text: lines.join('\n'),
  }
}

function renderFeature(
  graph: SourceSpecGraph,
  out: Map<string, GraphEdge[]>,
  inc: Map<string, GraphEdge[]>,
  file: string,
  behaviors: BehaviorNode[],
): InspectResult {
  const endpointIds = new Map<string, Set<string>>()
  const appFunctionIds = new Set<string>()
  const allReads: TableTouch[] = []
  const allWrites: TableTouch[] = []

  for (const b of behaviors) {
    const res = renderBehavior(graph, out, inc, b)
    const d = res.data as {
      endpoints: { id: string; provenance: string[] }[]
      functions: { id: string }[]
    }
    for (const ep of d.endpoints) {
      let s = endpointIds.get(ep.id)
      if (!s) {
        s = new Set()
        endpointIds.set(ep.id, s)
      }
      for (const p of ep.provenance) s.add(p)
    }
    for (const fn of d.functions) appFunctionIds.add(fn.id)
    const down = collectDownstream(graph, out, d.endpoints.map((e) => e.id))
    allReads.push(...down.reads)
    allWrites.push(...down.writes)
  }

  const readsSummary = summarizeTableTouches(allReads)
  const writesSummary = summarizeTableTouches(allWrites)

  const lines: string[] = []
  lines.push(`# Feature: ${behaviors[0].feature}`)
  lines.push(`File: ${file} | Scenarios: ${behaviors.length}`)

  lines.push('', '## Scenarios')
  for (const b of behaviors) {
    lines.push(`  - ${b.id}  (L${b.line})${b.rule ? ` [Rule: ${b.rule}]` : ''}`)
  }

  lines.push('', `## Endpoints exercised (${endpointIds.size})`)
  if (!endpointIds.size) lines.push('  (none)')
  else {
    for (const [epId, prov] of [...endpointIds.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      const ep = graph.nodes[epId] as EndpointNode
      lines.push(`  - ${ep.method} ${ep.path}  [${[...prov].join(', ')}] (${ep.file}:L${ep.line})`)
    }
  }

  lines.push('', `## Application functions involved (${appFunctionIds.size})`)
  if (!appFunctionIds.size) lines.push('  (none)')
  else {
    for (const fnId of [...appFunctionIds].sort()) {
      lines.push(`  - ${labelOf(graph.nodes[fnId])}`)
    }
  }

  lines.push('', '## Data models involved')
  if (!writesSummary.length && !readsSummary.length) lines.push('  (none)')
  else {
    for (const w of writesSummary) lines.push(`  - WRITES table:${w.table}${w.columns.length ? ` cols=[${w.columns.join(', ')}]` : ''}`)
    for (const r of readsSummary) lines.push(`  - READS  table:${r.table}${r.columns.length ? ` cols=[${r.columns.join(', ')}]` : ''}${r.fullRow ? ' [full row]' : ''}`)
  }

  return {
    query: file,
    matchedKind: 'feature',
    feature: behaviors[0].feature,
    data: {
      file,
      scenarios: behaviors.map((b) => b.id),
      endpoints: [...endpointIds.keys()].sort(),
      functions: [...appFunctionIds].sort(),
      writes: writesSummary,
      reads: readsSummary,
    },
    text: lines.join('\n'),
  }
}

function renderTest(
  graph: SourceSpecGraph,
  out: Map<string, GraphEdge[]>,
  inc: Map<string, GraphEdge[]>,
  testNode: TestNode,
): InspectResult {
  const outEdges = out.get(testNode.id) ?? []
  const directEndpoints = outEdges.filter((e) => graph.nodes[e.to]?.kind === 'endpoint')
  const downstream = collectDownstream(graph, out, [testNode.id, ...directEndpoints.map((e) => e.to)])
  const readsSummary = summarizeTableTouches(downstream.reads)
  const writesSummary = summarizeTableTouches(downstream.writes)
  const matchingBehaviors = (inc.get(testNode.id) ?? [])
    .filter((e) => e.kind === 'matches-step')
    .map((e) => graph.nodes[e.from])
    .filter(Boolean)

  const lines: string[] = []
  lines.push(`# Test: ${testNode.name}`)
  lines.push(`ID: ${testNode.id} | File: ${testNode.file}:L${testNode.line}-${testNode.endLine} | Framework: ${testNode.framework}`)

  if (matchingBehaviors.length) {
    lines.push('', `## Matched behaviors (${matchingBehaviors.length})`)
    for (const b of matchingBehaviors) lines.push(`  - ${labelOf(b)}`)
  }

  lines.push('', `## Endpoints called (${directEndpoints.length})`)
  if (!directEndpoints.length) lines.push('  (none)')
  else {
    for (const e of directEndpoints) {
      const ep = graph.nodes[e.to] as EndpointNode
      lines.push(`  - ${ep.method} ${ep.path}  [${e.provenance}]`)
    }
  }

  lines.push('', `## Functions reached (${downstream.functions.size})`)
  if (!downstream.functions.size) lines.push('  (none)')
  else {
    for (const [fnId, depth] of [...downstream.functions.entries()].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))) {
      lines.push(`  - [depth ${depth}] ${labelOf(graph.nodes[fnId])}`)
    }
  }

  lines.push('', '## Data models touched')
  if (!writesSummary.length && !readsSummary.length) lines.push('  (none)')
  else {
    for (const w of writesSummary) lines.push(`  - WRITES table:${w.table}${w.columns.length ? ` cols=[${w.columns.join(', ')}]` : ''}`)
    for (const r of readsSummary) lines.push(`  - READS  table:${r.table}${r.columns.length ? ` cols=[${r.columns.join(', ')}]` : ''}`)
  }

  return {
    query: testNode.id,
    matchedKind: 'test',
    node: testNode,
    data: {
      endpoints: directEndpoints.map((e) => e.to),
      functions: [...downstream.functions.entries()].map(([id, depth]) => ({ id, depth })),
      writes: writesSummary,
      reads: readsSummary,
    },
    text: lines.join('\n'),
  }
}

interface ImpactEvidencePath {
  behaviorId: string
  endpointId?: string
  isHub: boolean
  provenance: string
  columnBasis?: 'explicit' | 'full-row'
  summary: string
}

interface ImpactRuleGroup {
  featureFile: string
  feature: string
  rule: string
  scenarios: { id: string; scenario: string; line: number }[]
  evidence: string[]
  provenance: string[]
  columnBasis?: ('explicit' | 'full-row')[]
}

function shortNodeName(graph: SourceSpecGraph, id: string): string {
  const n = graph.nodes[id]
  if (!n) return id
  switch (n.kind) {
    case 'function':
      return `${n.file}#${n.name}`
    case 'endpoint':
      return `${n.method} ${n.path}`
    case 'table':
      return n.name
    case 'test':
      return n.name
    case 'behavior':
      return `[${n.feature}] ${n.scenario}`
  }
}

export function impactTarget(
  graph: SourceSpecGraph,
  rawQuery: string,
  options: { all?: boolean } = {},
): InspectResult {
  const resolved = resolveTarget(graph, rawQuery)
  if (resolved.kind === 'not-found') {
    return {
      query: rawQuery,
      matchedKind: 'not-found',
      text: `No node matched "${rawQuery}". Run \`sourcespec list\` to see available functions, endpoints, and tables.`,
    }
  }
  if (resolved.kind === 'ambiguous') {
    const lines = [
      `Multiple nodes matched "${rawQuery}". Be more specific using one of these IDs:`,
      ...resolved.matches.slice(0, 20).map((m) => `  - ${m.id}  (${labelOf(m)})`),
    ]
    if (resolved.matches.length > 20) lines.push(`  ... +${resolved.matches.length - 20} more`)
    return {
      query: rawQuery,
      matchedKind: 'ambiguous',
      matches: resolved.matches,
      text: lines.join('\n'),
    }
  }
  if (resolved.kind === 'feature') {
    return {
      query: resolved.file,
      matchedKind: 'feature',
      feature: resolved.file,
      text: `"${rawQuery}" resolved to feature "${resolved.file}". \`sourcespec impact\` traces code -> rules; use \`sourcespec inspect ${resolved.file}\` to trace behavior -> code.`,
    }
  }
  if (resolved.kind === 'node' && (resolved.node.kind === 'behavior' || resolved.node.kind === 'test')) {
    const label = resolved.node.kind === 'behavior' ? 'behavior' : 'test'
    return {
      query: resolved.node.id,
      matchedKind: resolved.node.kind,
      node: resolved.node,
      text: `"${rawQuery}" resolved to ${label} "${resolved.node.id}". \`sourcespec impact\` traces functions, endpoints, tables, or columns -> candidate user-facing rules; use \`sourcespec inspect ${resolved.node.id}\` instead.`,
    }
  }

  const { out, inc } = buildAdjacency(graph)
  const specificity = computeEndpointSpecificity(graph, out)

  let targetQuery = rawQuery
  let targetHeading = rawQuery
  let matchedKind: 'function' | 'endpoint' | 'table' | 'column' = 'function'
  let targetNode: GraphNode
  let columnName: string | undefined
  let tableName: string | undefined

  // Entry code/endpoint anchors with optional column touch basis
  const entryAnchors: { id: string; prefix: string[]; columnBasis?: 'explicit' | 'full-row' }[] = []

  if (resolved.kind === 'column') {
    matchedKind = 'column'
    targetNode = resolved.table
    tableName = resolved.table.name
    columnName = resolved.column
    targetQuery = `table:${resolved.table.name}.${resolved.column}`
    targetHeading = `${resolved.table.name}.${resolved.column} (${resolved.table.file}:L${resolved.table.line})`

    const incomingEdges = inc.get(resolved.table.id) ?? []
    const explicitOwners = new Set<string>()
    const fullRowOwners = new Set<string>()
    for (const e of incomingEdges) {
      if (e.kind !== 'reads' && e.kind !== 'writes') continue
      if (e.columns?.includes(resolved.column)) explicitOwners.add(e.from)
      else if (e.kind === 'reads' && e.fullRow) fullRowOwners.add(e.from)
    }
    for (const ownerId of explicitOwners) {
      entryAnchors.push({
        id: ownerId,
        prefix: [`${resolved.table.name}.${resolved.column} [explicit]`],
        columnBasis: 'explicit',
      })
    }
    for (const ownerId of fullRowOwners) {
      if (explicitOwners.has(ownerId)) continue
      entryAnchors.push({
        id: ownerId,
        prefix: [`${resolved.table.name}.${resolved.column} [full-row read on ${resolved.table.name}]`],
        columnBasis: 'full-row',
      })
    }
  } else if (resolved.node.kind === 'table') {
    matchedKind = 'table'
    targetNode = resolved.node
    tableName = resolved.node.name
    targetQuery = resolved.node.id
    targetHeading = `${resolved.node.name} (${resolved.node.file}:L${resolved.node.line})`
    const owners = new Set<string>()
    for (const e of inc.get(resolved.node.id) ?? []) {
      if (e.kind === 'reads' || e.kind === 'writes') owners.add(e.from)
    }
    for (const ownerId of owners) {
      entryAnchors.push({ id: ownerId, prefix: [resolved.node.name] })
    }
  } else if (resolved.node.kind === 'endpoint') {
    matchedKind = 'endpoint'
    targetNode = resolved.node
    targetQuery = resolved.node.id
    targetHeading = `${resolved.node.method} ${resolved.node.path} (${resolved.node.file}:L${resolved.node.line})`
    entryAnchors.push({ id: resolved.node.id, prefix: [] })
  } else {
    const fnNode = resolved.node as FunctionNode
    matchedKind = 'function'
    targetNode = fnNode
    targetQuery = fnNode.id
    targetHeading = `${fnNode.name} (${fnNode.file}:L${fnNode.line})`
    entryAnchors.push({ id: fnNode.id, prefix: [] })
  }

  // Collect all upstream evidence paths to BehaviorNodes (keeping specific and hub paths distinct)
  const evidenceByBehavior = new Map<string, ImpactEvidencePath[]>()

  const pushEvidence = (ev: ImpactEvidencePath) => {
    let list = evidenceByBehavior.get(ev.behaviorId)
    if (!list) {
      list = []
      evidenceByBehavior.set(ev.behaviorId, list)
    }
    if (!list.some((existing) => existing.summary === ev.summary)) {
      list.push(ev)
    }
  }

  for (const anchor of entryAnchors) {
    // Walk upstream static call/handler/middleware edges to find every reachable endpoint or direct step
    const visited = new Map<string, string[]>() // nodeId -> chain from anchor to nodeId
    const queue: { id: string; chain: string[]; depth: number }[] = [
      { id: anchor.id, chain: [...anchor.prefix, shortNodeName(graph, anchor.id)], depth: 0 },
    ]
    visited.set(anchor.id, queue[0].chain)

    while (queue.length) {
      const cur = queue.shift()!
      const curNode = graph.nodes[cur.id]

      // If this node is an endpoint, attach all behaviors exercising it (runtime HTTP or static step)
      if (curNode?.kind === 'endpoint') {
        const isHub = specificity.isShared(curNode.id)
        const chainText = cur.chain.join(' <- ')
        for (const e of inc.get(curNode.id) ?? []) {
          if (e.kind === 'verifies' && graph.nodes[e.from]?.kind === 'behavior') {
            pushEvidence({
              behaviorId: e.from,
              endpointId: curNode.id,
              isHub,
              provenance: e.provenance,
              columnBasis: anchor.columnBasis,
              summary: `${chainText} [static] <- exercised during scenario [${e.provenance}]`,
            })
          } else if ((e.kind === 'tests' || e.kind === 'calls') && graph.nodes[e.from]?.kind === 'test') {
            // Check if a Cucumber step links to this test/step node
            for (const stepEdge of inc.get(e.from) ?? []) {
              if (stepEdge.kind === 'matches-step' && graph.nodes[stepEdge.from]?.kind === 'behavior') {
                pushEvidence({
                  behaviorId: stepEdge.from,
                  endpointId: curNode.id,
                  isHub,
                  provenance: `${e.provenance}, gherkin-match`,
                  columnBasis: anchor.columnBasis,
                  summary: `${chainText} [static] <- step calls endpoint [${e.provenance}, gherkin-match]`,
                })
              }
            }
          }
        }
      }

      // Also handle Cucumber step directly calling a function (no HTTP endpoint)
      if (curNode?.kind === 'test' && curNode.framework === 'cucumber-step') {
        const chainText = cur.chain.join(' <- ')
        for (const stepEdge of inc.get(curNode.id) ?? []) {
          if (stepEdge.kind === 'matches-step' && graph.nodes[stepEdge.from]?.kind === 'behavior') {
            pushEvidence({
              behaviorId: stepEdge.from,
              isHub: false,
              provenance: 'gherkin-match',
              columnBasis: anchor.columnBasis,
              summary: `${chainText} <- matched step [gherkin-match]`,
            })
          }
        }
      }

      if (cur.depth >= 8) continue
      // Stop walking upstream once we hit an endpoint or cucumber-step (their behavior links are already collected above).
      if (curNode?.kind === 'endpoint' || (curNode?.kind === 'test' && curNode.framework === 'cucumber-step')) {
        continue
      }
      for (const edge of inc.get(cur.id) ?? []) {
        if (
          edge.kind !== 'calls' &&
          edge.kind !== 'handles' &&
          edge.kind !== 'middleware' &&
          edge.kind !== 'tests'
        ) {
          continue
        }
        const nextId = edge.from
        if (visited.has(nextId)) continue
        const nextChain = [...cur.chain, shortNodeName(graph, nextId)]
        visited.set(nextId, nextChain)
        queue.push({ id: nextId, chain: nextChain, depth: cur.depth + 1 })
      }
    }
  }

  // Runtime-edges warning banner (non-fatal)
  let warning: string | undefined
  if (graph.stats.behaviors > 0) {
    if (!graph.stats.hasRuntimeEdges) {
      warning =
        'Warning: .sourcespec/cache/runtime-edges.json is missing — browser-only paths will not appear until BDD runs with runtime-edges capture.'
    } else if (graph.stats.runtimeEdgesStale) {
      warning = `Warning: .sourcespec/cache/runtime-edges.json is older than ${graph.stats.runtimeEdgesStale.newestFeatureFile} — browser-only paths may be stale.`
    }
  }

  // Partition behaviors into inline vs hub-only (unless --all is set)
  const inlineBehaviors: { node: BehaviorNode; paths: ImpactEvidencePath[] }[] = []
  const hubOnlyByEndpoint = new Map<string, { endpoint: EndpointNode; scenarios: Set<string>; features: Set<string> }>()
  const allRecheckFeatures = new Set<string>()

  for (const [bId, paths] of evidenceByBehavior.entries()) {
    const bNode = graph.nodes[bId]
    if (!bNode || bNode.kind !== 'behavior') continue
    allRecheckFeatures.add(bNode.file)

    const specificPaths = paths.filter((p) => !p.isHub)
    if (options.all || specificPaths.length > 0) {
      inlineBehaviors.push({
        node: bNode,
        paths: options.all ? paths : specificPaths,
      })
    } else {
      for (const p of paths) {
        if (!p.endpointId) continue
        const epNode = graph.nodes[p.endpointId]
        if (!epNode || epNode.kind !== 'endpoint') continue
        let entry = hubOnlyByEndpoint.get(epNode.id)
        if (!entry) {
          entry = { endpoint: epNode, scenarios: new Set(), features: new Set() }
          hubOnlyByEndpoint.set(epNode.id, entry)
        }
        entry.scenarios.add(bNode.id)
        entry.features.add(bNode.file)
      }
    }
  }

  // Group inline behaviors by featureFile -> Rule (deterministic alphabetical order; never ranking writes above reads)
  const ruleMap = new Map<string, ImpactRuleGroup>()
  for (const { node: bNode, paths } of inlineBehaviors) {
    const ruleName = bNode.rule?.trim() || '(Ungrouped scenarios)'
    const key = `${bNode.file}::${ruleName}`
    let group = ruleMap.get(key)
    if (!group) {
      group = {
        featureFile: bNode.file,
        feature: bNode.feature,
        rule: ruleName,
        scenarios: [],
        evidence: [],
        provenance: [],
        ...(columnName ? { columnBasis: [] } : {}),
      }
      ruleMap.set(key, group)
    }
    group.scenarios.push({ id: bNode.id, scenario: bNode.scenario, line: bNode.line })
    for (const p of paths) {
      if (!group.evidence.includes(p.summary)) group.evidence.push(p.summary)
      if (!group.provenance.includes(p.provenance)) group.provenance.push(p.provenance)
      if (p.columnBasis && group.columnBasis && !group.columnBasis.includes(p.columnBasis)) {
        group.columnBasis.push(p.columnBasis)
      }
    }
  }

  const ruleGroups = [...ruleMap.values()].sort(
    (a, b) => a.featureFile.localeCompare(b.featureFile) || a.rule.localeCompare(b.rule),
  )
  for (const g of ruleGroups) {
    g.scenarios.sort((a, b) => a.line - b.line || a.scenario.localeCompare(b.scenario))
    g.evidence.sort()
    g.provenance.sort()
  }

  const hubSummaries = [...hubOnlyByEndpoint.values()]
    .map((h) => ({
      endpointId: h.endpoint.id,
      endpoint: `${h.endpoint.method} ${h.endpoint.path}`,
      scenarioCount: h.scenarios.size,
      totalEndpointHits: specificity.hitCount(h.endpoint.id),
      totalScenarios: specificity.totalScenarios,
      features: [...h.features].sort(),
    }))
    .sort((a, b) => a.endpoint.localeCompare(b.endpoint))

  const recheckFeatures = [...allRecheckFeatures].sort()
  const inlineFeatureFiles = [...new Set(ruleGroups.map((g) => g.featureFile))].sort()
  const totalInlineScenarios = ruleGroups.reduce((sum, g) => sum + g.scenarios.length, 0)

  const lines: string[] = []
  lines.push(`# Impact: ${targetHeading}`)
  if (warning) lines.push(warning)

  const summaryParts = [
    `${ruleGroups.length} candidate Rule${ruleGroups.length === 1 ? '' : 's'} across ${inlineFeatureFiles.length} feature file${inlineFeatureFiles.length === 1 ? '' : 's'} (${totalInlineScenarios} scenario${totalInlineScenarios === 1 ? '' : 's'})`,
  ]
  if (hubSummaries.length) {
    const uniqueHubScenarios = new Set<string>()
    for (const h of hubOnlyByEndpoint.values()) {
      for (const sId of h.scenarios) uniqueHubScenarios.add(sId)
    }
    summaryParts.push(
      `+${uniqueHubScenarios.size} hub-only scenario${uniqueHubScenarios.size === 1 ? '' : 's'} across ${hubSummaries.length} shared/hub endpoint${hubSummaries.length === 1 ? '' : 's'}`,
    )
  }
  lines.push(summaryParts.join(' | '))

  if (!ruleGroups.length && !hubSummaries.length) {
    lines.push('', 'No mapped user-facing Rules reached this target. (Note: no mapped path does not prove code is unused or untested.)')
  } else if (ruleGroups.length) {
    let idx = 0
    for (const file of inlineFeatureFiles) {
      idx += 1
      lines.push('', `${idx}. ${file}`)
      for (const g of ruleGroups.filter((r) => r.featureFile === file)) {
        const scLabel = `${g.scenarios.length} scenario${g.scenarios.length === 1 ? '' : 's'}`
        lines.push(`   - Rule: ${g.rule} (${scLabel})`)
        for (const ev of g.evidence.slice(0, 4)) {
          lines.push(`     Why: ${ev}`)
        }
        if (g.evidence.length > 4) {
          lines.push(`     ... +${g.evidence.length - 4} more evidence paths`)
        }
      }
    }
  }

  if (hubSummaries.length) {
    lines.push('', '## Also reached via shared/hub endpoints (pass --all to expand)')
    for (const h of hubSummaries) {
      lines.push(
        `  - ${h.endpoint}  (${h.scenarioCount} hub-only scenario${h.scenarioCount === 1 ? '' : 's'}; endpoint hit by ${h.totalEndpointHits}/${h.totalScenarios} scenarios) — ${h.features.join(', ')}`,
      )
    }
  }

  if (recheckFeatures.length) {
    lines.push('', 'Recheck features:')
    for (const f of recheckFeatures) {
      lines.push(`  ${f}`)
    }
  }

  return {
    query: targetQuery,
    matchedKind,
    node: targetNode,
    ...(columnName ? { column: columnName } : {}),
    data: {
      ...(tableName ? { table: tableName } : {}),
      ...(columnName ? { column: columnName } : {}),
      ...(warning ? { warning } : {}),
      rules: ruleGroups,
      hubEndpoints: hubSummaries,
      recheckFeatures,
    },
    text: lines.join('\n'),
  }
}
