import { existsSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import type { TableColumn, TableForeignKey, TableNode } from './types.js'

const SCALAR_TYPES = new Set([
  'String',
  'Boolean',
  'Int',
  'BigInt',
  'Float',
  'Decimal',
  'DateTime',
  'Json',
  'Bytes',
])

export function extractPrismaTables(appRoot: string): TableNode[] {
  const candidates = [
    join(appRoot, 'prisma/schema.prisma'),
    join(appRoot, 'schema.prisma'),
  ]
  const schemaPath = candidates.find((p) => existsSync(p))
  if (!schemaPath) return []

  const relFile = relative(appRoot, schemaPath).replaceAll('\\', '/')
  const content = readFileSync(schemaPath, 'utf8')
  const lines = content.split(/\r?\n/)

  const enumNames = new Set<string>()
  for (const line of lines) {
    const m = /^\s*enum\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{/.exec(line)
    if (m) enumNames.add(m[1])
  }

  const tables: TableNode[] = []
  let current: { name: string; line: number; bodyLines: { text: string; line: number }[] } | null = null
  let braceDepth = 0

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]
    const stripped = raw.replace(/\/\/.*$/, '')
    if (!current) {
      const m = /^\s*model\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{/.exec(stripped)
      if (m) {
        current = { name: m[1], line: i + 1, bodyLines: [] }
        braceDepth = 1
      }
      continue
    }

    for (const ch of stripped) {
      if (ch === '{') braceDepth++
      else if (ch === '}') braceDepth--
    }
    if (braceDepth <= 0) {
      tables.push(parsePrismaModel(current.name, relFile, current.line, current.bodyLines, enumNames))
      current = null
      braceDepth = 0
    } else {
      current.bodyLines.push({ text: stripped.trim(), line: i + 1 })
    }
  }

  return tables
}

function parsePrismaModel(
  name: string,
  file: string,
  line: number,
  bodyLines: { text: string; line: number }[],
  enumNames: Set<string>,
): TableNode {
  const columns: TableColumn[] = []
  const foreignKeys: TableForeignKey[] = []
  const compositeIdCols = new Set<string>()

  for (const { text } of bodyLines) {
    const idMatch = /^@@id\(\s*\[([^\]]+)\]/.exec(text)
    if (idMatch) {
      for (const col of idMatch[1].split(',').map((s) => s.trim()).filter(Boolean)) {
        compositeIdCols.add(col)
      }
    }
  }

  for (const { text } of bodyLines) {
    if (!text || text.startsWith('@@')) continue
    const fieldMatch = /^([A-Za-z_][A-Za-z0-9_]*)\s+([A-Za-z_][A-Za-z0-9_]*)(\[\]|\?)?(.*)$/.exec(text)
    if (!fieldMatch) continue
    const [, fieldName, baseType, modifier = '', rest] = fieldMatch
    const isList = modifier === '[]'
    const optional = modifier === '?'

    const relMatch = /@relation\(([^)]*)\)/.exec(rest)
    if (relMatch) {
      const args = relMatch[1]
      const fieldsMatch = /fields\s*:\s*\[([^\]]+)\]/.exec(args)
      const refsMatch = /references\s*:\s*\[([^\]]+)\]/.exec(args)
      const onDeleteMatch = /onDelete\s*:\s*([A-Za-z]+)/.exec(args)
      if (fieldsMatch && refsMatch) {
        foreignKeys.push({
          columns: fieldsMatch[1].split(',').map((s) => s.trim()).filter(Boolean),
          toTable: baseType,
          toColumns: refsMatch[1].split(',').map((s) => s.trim()).filter(Boolean),
          ...(onDeleteMatch ? { onDelete: onDeleteMatch[1] } : {}),
        })
      }
      continue
    }

    // Skip back-relation fields referencing another model (neither scalar nor enum).
    if (!SCALAR_TYPES.has(baseType) && !enumNames.has(baseType)) {
      continue
    }

    columns.push({
      name: fieldName,
      type: baseType,
      optional,
      isList,
      isId: rest.includes('@id') || compositeIdCols.has(fieldName),
    })
  }

  return {
    id: `table:${name}`,
    kind: 'table',
    name,
    file,
    line,
    columns,
    foreignKeys,
  }
}
