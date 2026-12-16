import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative, resolve, sep } from 'node:path'
import skillTs from 'typescript'
import type * as TS from 'typescript'
import { extractGherkinBehaviors, matchBehaviorsToSteps } from './gherkin.js'
import { extractPrismaTables } from './prisma.js'
import type {
  BehaviorNode,
  EndpointNode,
  FunctionNode,
  GraphEdge,
  GraphNode,
  RuntimeEdgeFile,
  SourceScope,
  SourceSpecGraph,
  TableNode,
  TestNode,
} from './types.js'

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
  'storybook-static',
  'playwright-report',
  'test-results',
])

const HTTP_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete'])

const PRISMA_READ_OPS = new Set([
  'findUnique',
  'findUniqueOrThrow',
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'count',
  'aggregate',
  'groupBy',
])

const PRISMA_WRITE_OPS = new Set([
  'create',
  'createMany',
  'createManyAndReturn',
  'update',
  'updateMany',
  'upsert',
  'delete',
  'deleteMany',
])

const PRISMA_FULL_ROW_READ_OPS = new Set([
  'findUnique',
  'findUniqueOrThrow',
  'findFirst',
  'findFirstOrThrow',
  'findMany',
])

const SEQUELIZE_READ_OPS = new Set([
  'findByPk',
  'findOne',
  'findAll',
  'findAndCountAll',
  'count',
  'max',
  'min',
  'sum',
  'findByIds',
])

const SEQUELIZE_WRITE_OPS = new Set([
  'create',
  'bulkCreate',
  'update',
  'upsert',
  'destroy',
  'restore',
  'increment',
  'decrement',
  'createWithCtx',
  'updateWithCtx',
  'destroyWithCtx',
  'save',
  'saveWithCtx',
  'archiveWithCtx',
  'unpublishWithCtx',
  'deleteWithCtx',
  'restoreWithCtx',
])

const SEQUELIZE_FULL_ROW_READ_OPS = new Set([
  'findByPk',
  'findOne',
  'findAll',
  'findAndCountAll',
])

const PRISMA_META_KEYS = new Set([
  'AND',
  'OR',
  'NOT',
  'in',
  'notIn',
  'lt',
  'lte',
  'gt',
  'gte',
  'contains',
  'startsWith',
  'endsWith',
  'equals',
  'not',
  'mode',
  'some',
  'every',
  'none',
  'is',
  'isNot',
  'connect',
  'create',
  'update',
  'upsert',
  'delete',
  'deleteMany',
  'set',
  'increment',
  'decrement',
])

export function collectSourceFiles(root: string, dir = root, scopeSubdir?: string): string[] {
  const startDir = scopeSubdir && dir === root ? join(root, scopeSubdir) : dir
  if (!existsSync(startDir)) return []
  const out: string[] = []
  for (const entry of readdirSync(startDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = join(startDir, entry.name)
    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(entry.name)) out.push(...collectSourceFiles(root, full))
    } else if (entry.isFile() && /\.[cm]?[jt]sx?$/.test(entry.name) && !/\.d\.[cm]?ts$/.test(entry.name)) {
      out.push(full)
    }
  }
  return out
}

function loadTypescript(appRoot: string): typeof skillTs {
  const pkgPath = join(appRoot, 'package.json')
  if (!existsSync(pkgPath)) return skillTs
  try {
    const req = createRequire(pkgPath)
    const resolved = req.resolve('typescript')
    const mod = req(resolved) as Partial<typeof skillTs> | null
    if (
      typeof mod?.readConfigFile === 'function' &&
      typeof mod.parseJsonConfigFileContent === 'function' &&
      typeof mod.createProgram === 'function'
    ) {
      return mod as typeof skillTs
    }
  } catch {
    // Fall back to bundled TypeScript.
  }
  return skillTs
}

function scopeFor(relPath: string): SourceScope {
  if (
    /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(relPath) ||
    /(?:^|\/)(?:__tests__|__mocks__|tests?|features)\//.test(relPath)
  ) {
    return 'test'
  }
  if (
    /(?:^|\/)(?:migrations|scripts|tools)\//.test(relPath) ||
    /(?:^|\/)[^/]+\.config\.[cm]?[jt]sx?$/.test(relPath) ||
    /^prisma\/(?:seed|backfill)/.test(relPath)
  ) {
    return 'tooling'
  }
  return 'application'
}

function lineOf(ts: typeof skillTs, sourceFile: TS.SourceFile, pos: number): number {
  return sourceFile.getLineAndCharacterOfPosition(pos).line + 1
}

function segment(text: string): string {
  return text.normalize('NFKC').replace(/[^A-Za-z0-9_$.-]+/g, '-').replace(/^[.-]+|[.-]+$/g, '') || 'unnamed'
}

export function normalizeRoutePath(prefix: string, subPath: string): string {
  const joined = `${prefix}/${subPath}`.replace(/\/+/g, '/')
  if (joined === '/') return '/'
  return joined.replace(/\/+$/, '') || '/'
}

export function matchEndpointPath(routePattern: string, concretePath: string): boolean {
  const cleaned = concretePath.split('?')[0].split('#')[0].replace(/\/+$/, '') || '/'
  const patParts = routePattern.split('/').filter(Boolean)
  const pathParts = cleaned.split('/').filter(Boolean)
  if (patParts.length !== pathParts.length) return false
  for (let i = 0; i < patParts.length; i++) {
    const p = patParts[i]
    if (p.startsWith(':') || (p.startsWith('[') && p.endsWith(']')) || p === '*') continue
    if (p !== pathParts[i]) return false
  }
  return true
}

function extractStringLiteral(ts: typeof skillTs, node: TS.Expression | undefined, checker?: TS.TypeChecker): string | null {
  if (!node) return null
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text
  if (checker && ts.isIdentifier(node)) {
    const sym = unwrapSymbol(ts, checker, checker.getSymbolAtLocation(node))
    const decl = sym?.valueDeclaration ?? sym?.declarations?.[0]
    if (decl && ts.isVariableDeclaration(decl) && decl.initializer) {
      if (ts.isStringLiteral(decl.initializer) || ts.isNoSubstitutionTemplateLiteral(decl.initializer)) {
        return decl.initializer.text
      }
    }
  }
  return null
}

function extractUrlTemplate(ts: typeof skillTs, node: TS.Expression | undefined): string | null {
  if (!node) return null
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text
  if (ts.isTemplateExpression(node)) {
    let result = node.head.text
    for (const span of node.templateSpans) {
      result += '*' + span.literal.text
    }
    return result
  }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = extractUrlTemplate(ts, node.left)
    const right = extractUrlTemplate(ts, node.right)
    if (left !== null || right !== null) return `${left ?? '*'}${right ?? '*'}`
  }
  return null
}

function extractPathFromUrl(rawUrl: string): string | null {
  const apiIdx = rawUrl.indexOf('/api/')
  if (apiIdx !== -1) return rawUrl.slice(apiIdx)
  if (rawUrl === '/health' || rawUrl.endsWith('/health')) return '/health'
  if (rawUrl.startsWith('/')) return rawUrl
  try {
    const u = new URL(rawUrl.replace(/\*/g, 'PARAM'))
    return u.pathname.replace(/PARAM/g, '*')
  } catch {
    return null
  }
}

function unwrapSymbol(ts: typeof skillTs, checker: TS.TypeChecker, sym: TS.Symbol | undefined): TS.Symbol | undefined {
  let cur = sym
  const seen = new Set<TS.Symbol>()
  while (cur && !seen.has(cur)) {
    seen.add(cur)
    if (cur.flags & ts.SymbolFlags.Alias) {
      try {
        cur = checker.getAliasedSymbol(cur)
        continue
      } catch {
        break
      }
    }
    // Follow `export default someFn` where symbol resolves to the ExportAssignment
    const decl = cur.valueDeclaration ?? cur.declarations?.[0]
    if (decl && ts.isExportAssignment(decl) && ts.isIdentifier(decl.expression)) {
      const inner = checker.getSymbolAtLocation(decl.expression)
      if (inner && inner !== cur) {
        cur = inner
        continue
      }
    }
    break
  }
  return cur
}

function isExportedDeclaration(ts: typeof skillTs, node: TS.Node): boolean {
  if (ts.canHaveModifiers(node)) {
    const mods = ts.getModifiers(node)
    if (mods?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) return true
  }
  if (ts.isVariableDeclaration(node) && node.parent && ts.isVariableDeclarationList(node.parent)) {
    const stmt = node.parent.parent
    if (stmt && ts.canHaveModifiers(stmt)) {
      const mods = ts.getModifiers(stmt)
      if (mods?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) return true
    }
  }
  return false
}

function extractTestCallee(ts: typeof skillTs, expr: TS.Expression): 'describe' | 'test' | null {
  const raw = expr.getText()
  if (/^(?:describe|test\.describe|suite)(?:\.(?:only|skip|each|concurrent|sequential))*$/.test(raw)) {
    return 'describe'
  }
  if (/^(?:test|it)(?:\.(?:only|skip|each|concurrent|sequential|todo))*$/.test(raw)) {
    return 'test'
  }
  if (ts.isCallExpression(expr)) {
    // Handle test.each([...])('title', fn)
    return extractTestCallee(ts, expr.expression)
  }
  return null
}

function extractCucumberStepKeyword(ts: typeof skillTs, expr: TS.Expression): 'Given' | 'When' | 'Then' | null {
  if (ts.isIdentifier(expr) && (expr.text === 'Given' || expr.text === 'When' || expr.text === 'Then')) {
    return expr.text
  }
  return null
}

function extractPrismaColumnsFromObject(
  ts: typeof skillTs,
  obj: TS.ObjectLiteralExpression,
  table: TableNode,
  tableByName: Map<string, TableNode>,
  outCols: Set<string>,
  nestedTouches: Map<string, { kind: 'reads' | 'writes'; cols: Set<string> }>,
  hasSelect: { value: boolean },
) {
  const relByField = new Map<string, TableNode>()
  for (const fk of table.foreignKeys) {
    const target = tableByName.get(fk.toTable)
    if (target) {
      relByField.set(fk.toTable.charAt(0).toLowerCase() + fk.toTable.slice(1), target)
      for (const c of fk.columns) {
        if (c.endsWith('Id')) relByField.set(c.slice(0, -2), target)
      }
    }
  }

  const visitObject = (
    node: TS.ObjectLiteralExpression,
    currentTable: TableNode,
    currentCols: Set<string>,
    mode: 'read' | 'write',
  ) => {
    const currentValidCols = new Set(currentTable.columns.map((c) => c.name))
    for (const prop of node.properties) {
      if (!ts.isPropertyAssignment(prop) && !ts.isShorthandPropertyAssignment(prop)) continue
      const key = ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name) ? prop.name.text : null
      if (!key) continue

      if (key === 'select') hasSelect.value = true

      if (key === 'select' || key === 'include' || key === 'where' || key === 'orderBy' || key === '_avg' || key === '_sum' || key === '_count' || key === '_min' || key === '_max') {
        if (ts.isPropertyAssignment(prop) && ts.isObjectLiteralExpression(prop.initializer)) {
          visitObject(prop.initializer, currentTable, currentCols, 'read')
        }
        continue
      }

      if (key === 'data' || key === 'create' || key === 'update' || key === 'upsert') {
        if (ts.isPropertyAssignment(prop) && ts.isObjectLiteralExpression(prop.initializer)) {
          visitObject(prop.initializer, currentTable, currentCols, 'write')
        }
        continue
      }

      if (PRISMA_META_KEYS.has(key)) {
        if (ts.isPropertyAssignment(prop) && ts.isObjectLiteralExpression(prop.initializer)) {
          visitObject(prop.initializer, currentTable, currentCols, mode)
        } else if (ts.isPropertyAssignment(prop) && ts.isArrayLiteralExpression(prop.initializer)) {
          for (const el of prop.initializer.elements) {
            if (ts.isObjectLiteralExpression(el)) visitObject(el, currentTable, currentCols, mode)
          }
        }
        continue
      }

      if (currentValidCols.has(key)) {
        currentCols.add(key)
        continue
      }

      // Composite key like userId_year: { userId, year }
      if (key.includes('_')) {
        const parts = key.split('_')
        if (parts.every((p) => currentValidCols.has(p))) {
          for (const p of parts) currentCols.add(p)
          continue
        }
      }

      // Nested relation inside select/include/where/data (e.g., book: { select: { title: true } } or reads: { create: ... })
      if (ts.isPropertyAssignment(prop) && ts.isObjectLiteralExpression(prop.initializer)) {
        const guess =
          relByField.get(key) ??
          tableByName.get(key.charAt(0).toUpperCase() + key.slice(1)) ??
          (key.endsWith('s') ? tableByName.get(key.charAt(0).toUpperCase() + key.slice(1, -1)) : undefined) ??
          (key === 'shelf' ? tableByName.get('ShelfEntry') : undefined) ??
          (key === 'reads' ? tableByName.get('ReadSession') : undefined) ??
          (key === 'tags' ? tableByName.get('ShelfTag') : undefined) ??
          (key === 'warnings' ? tableByName.get('ContentWarning') : undefined) ??
          (key === 'flags' ? tableByName.get('ReviewFlag') : undefined)
        if (guess) {
          const touchKind: 'reads' | 'writes' = mode === 'write' ? 'writes' : 'reads'
          const mapKey = `${guess.id}|${touchKind}`
          let nested = nestedTouches.get(mapKey)
          if (!nested) {
            nested = { kind: touchKind, cols: new Set<string>() }
            nestedTouches.set(mapKey, nested)
          }
          visitObject(prop.initializer, guess, nested.cols, mode)
        }
      }
    }
  }

  visitObject(obj, table, outCols, 'read')
}

function decoratorName(ts: typeof skillTs, dec: TS.Decorator): string | null {
  const expr = dec.expression
  if (ts.isIdentifier(expr)) return expr.text
  if (ts.isCallExpression(expr) && ts.isIdentifier(expr.expression)) return expr.expression.text
  return null
}

function extractSequelizeModel(
  ts: typeof skillTs,
  cls: TS.ClassDeclaration,
  sf: TS.SourceFile,
  relFile: string,
): TableNode | null {
  if (!cls.name || !ts.canHaveDecorators(cls)) return null
  const decs = ts.getDecorators(cls)
  if (!decs?.some((d) => decoratorName(ts, d) === 'Table')) return null

  const columns: TableNode['columns'] = []
  const foreignKeys: TableNode['foreignKeys'] = []

  for (const member of cls.members) {
    if (!ts.isPropertyDeclaration(member) || !ts.isIdentifier(member.name) || !ts.canHaveDecorators(member)) continue
    const mDecs = ts.getDecorators(member) ?? []
    const colDec = mDecs.find((d) => decoratorName(ts, d) === 'Column')
    const fkDec = mDecs.find((d) => decoratorName(ts, d) === 'ForeignKey')
    const isPk = mDecs.some((d) => decoratorName(ts, d) === 'PrimaryKey')

    if (colDec || fkDec) {
      const colName = member.name.text
      const typeText = member.type ? member.type.getText(sf) : 'unknown'
      const optional = Boolean(member.questionToken) || /\bnull\b/.test(typeText)
      columns.push({
        name: colName,
        type: typeText.replace(/\s*\|\s*null/g, '').trim(),
        optional,
        isId: isPk || colName === 'id',
        isList: typeText.includes('[]'),
      })
    }

    if (fkDec && ts.isCallExpression(fkDec.expression) && fkDec.expression.arguments.length >= 1) {
      const arg = fkDec.expression.arguments[0]
      let targetTable: string | null = null
      if (ts.isArrowFunction(arg) && ts.isIdentifier(arg.body)) {
        targetTable = arg.body.text
      } else if (ts.isIdentifier(arg)) {
        targetTable = arg.text
      }
      if (targetTable) {
        foreignKeys.push({
          columns: [member.name.text],
          toTable: targetTable,
          toColumns: ['id'],
        })
      }
    }
  }

  return {
    id: `table:${cls.name.text}`,
    kind: 'table',
    name: cls.name.text,
    file: relFile,
    line: lineOf(ts, sf, cls.getStart(sf)),
    columns,
    foreignKeys,
  }
}

function unwrapSequelizeModelRoot(ts: typeof skillTs, expr: TS.Expression): TS.Expression {
  // Unwrap Document.unscoped().findOne(...) or Document.scope('withDrafts').findAll(...)
  let cur = expr
  while (
    ts.isCallExpression(cur) &&
    ts.isPropertyAccessExpression(cur.expression) &&
    (cur.expression.name.text === 'unscoped' || cur.expression.name.text === 'scope')
  ) {
    cur = cur.expression.expression
  }
  return cur
}

export function extractGraph(appRootInput: string, fingerprint: string, scopeSubdir?: string): SourceSpecGraph {
  const appRoot = realpathSync(appRootInput)
  const ts = loadTypescript(appRoot)
  const files = collectSourceFiles(appRoot, appRoot, scopeSubdir)

  // Parse tsconfig.json if available, fixing relative typeRoots against appRoot.
  let compilerOptions: TS.CompilerOptions = {
    allowJs: true,
    noEmit: true,
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    jsx: ts.JsxEmit.ReactJSX,
  }
  const tsconfigPath = join(appRoot, 'tsconfig.json')
  if (existsSync(tsconfigPath)) {
    const config = ts.readConfigFile(tsconfigPath, ts.sys.readFile)
    if (!config.error) {
      const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, appRoot)
      if (!parsed.errors.length) {
        compilerOptions = { ...parsed.options, allowJs: true, noEmit: true }
        if (compilerOptions.typeRoots) {
          compilerOptions.typeRoots = compilerOptions.typeRoots.map((r) => resolve(appRoot, r))
        }
      }
    }
  }

  const program = ts.createProgram(files, compilerOptions)
  const checker = program.getTypeChecker()

  const ownedFiles = new Set(files.map((f) => realpathSync(f)))
  const sourceFiles = program
    .getSourceFiles()
    .filter((sf) => !sf.isDeclarationFile && existsSync(sf.fileName) && ownedFiles.has(realpathSync(sf.fileName)))

  const nodes: Record<string, GraphNode> = {}
  const edges: GraphEdge[] = []
  const edgeKeys = new Set<string>()

  const addEdge = (edge: GraphEdge) => {
    const colsKey = edge.columns ? [...edge.columns].sort().join(',') : ''
    const key = `${edge.from}|${edge.kind}|${edge.to}|${edge.provenance}|${colsKey}|${edge.fullRow ? '1' : '0'}`
    if (!edgeKeys.has(key)) {
      edgeKeys.add(key)
      edges.push(edge)
    }
  }

  // 1. Prisma Tables
  const tables = extractPrismaTables(appRoot)
  const tableByLower = new Map<string, TableNode>()
  const tableByName = new Map<string, TableNode>()
  for (const t of tables) {
    nodes[t.id] = t
    tableByName.set(t.name, t)
    tableByLower.set(t.name.toLowerCase(), t)
  }

  // 2. Gherkin Behaviors
  const behaviors: BehaviorNode[] = extractGherkinBehaviors(appRoot)
  for (const b of behaviors) nodes[b.id] = b

  // 3. Pass 1: Collect named Functions, Tests/Steps, and Express Router mount prefixes
  const declToFnId = new Map<TS.Node, string>()
  const symbolToFnId = new Map<TS.Symbol, string>()
  const testCallToId = new Map<TS.CallExpression, string>()
  const stepNodes: TestNode[] = []

  // Router mount prefix maps:
  // - routerFactoryFnId -> prefix (from app.use('/prefix', libraryRoutes()))
  // - routerVarDeclNode -> prefix (from app.use('/prefix', booksRouter))
  const routerFactoryPrefix = new Map<string, string>()
  const routerVarPrefix = new Map<TS.Node, string>()
  const rawMounts: { parentOwnerDecl?: TS.Node; prefix: string; targetExpr: TS.Expression; sourceFile: TS.SourceFile }[] = []

  const registerFunction = (
    name: string,
    declNode: TS.Node,
    bodyOwner: TS.Node,
    sf: TS.SourceFile,
    relFile: string,
    scope: SourceScope,
  ): FunctionNode => {
    const baseId = `fn:${relFile}#${name}`
    let id = baseId
    let n = 2
    while (nodes[id]) id = `${baseId}-${n++}`

    const fnNode: FunctionNode = {
      id,
      kind: 'function',
      name,
      file: relFile,
      line: lineOf(ts, sf, declNode.getStart(sf)),
      endLine: lineOf(ts, sf, declNode.getEnd()),
      exported: isExportedDeclaration(ts, declNode),
      scope,
    }
    nodes[id] = fnNode
    declToFnId.set(declNode, id)
    declToFnId.set(bodyOwner, id)

    const symNameNode =
      ts.isFunctionDeclaration(declNode) || ts.isVariableDeclaration(declNode) || ts.isMethodDeclaration(declNode)
        ? declNode.name
        : undefined
    if (symNameNode) {
      const sym = checker.getSymbolAtLocation(symNameNode)
      if (sym) symbolToFnId.set(sym, id)
    }
    return fnNode
  }

  for (const sf of sourceFiles) {
    const relFile = relative(appRoot, realpathSync(sf.fileName)).replaceAll('\\', '/')
    const scope = scopeFor(relFile)
    const suiteStack: string[] = []
    let enclosingFnDecl: TS.Node | undefined

    const visitPass1 = (node: TS.Node) => {
      // Sequelize @Table class models
      if (ts.isClassDeclaration(node) && scope !== 'test') {
        const seqTable = extractSequelizeModel(ts, node, sf, relFile)
        if (seqTable && !nodes[seqTable.id]) {
          nodes[seqTable.id] = seqTable
          tableByName.set(seqTable.name, seqTable)
          tableByLower.set(seqTable.name.toLowerCase(), seqTable)
        }
      }

      // Named FunctionDeclaration
      if (ts.isFunctionDeclaration(node) && node.name && node.body) {
        const fn = registerFunction(node.name.text, node, node, sf, relFile, scope)
        const prev = enclosingFnDecl
        enclosingFnDecl = node
        ts.forEachChild(node, visitPass1)
        enclosingFnDecl = prev
        void fn
        return
      }

      // Named arrow/function variable: const foo = (...) => ...
      if (
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        node.initializer &&
        (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
      ) {
        registerFunction(node.name.text, node, node.initializer, sf, relFile, scope)
        const prev = enclosingFnDecl
        enclosingFnDecl = node
        ts.forEachChild(node.initializer, visitPass1)
        enclosingFnDecl = prev
        return
      }

      // Class MethodDeclaration
      if (ts.isMethodDeclaration(node) && node.body && ts.isIdentifier(node.name)) {
        const clsName =
          ts.isClassDeclaration(node.parent) && node.parent.name ? `${node.parent.name.text}.` : ''
        registerFunction(`${clsName}${node.name.text}`, node, node, sf, relFile, scope)
        const prev = enclosingFnDecl
        enclosingFnDecl = node
        ts.forEachChild(node, visitPass1)
        enclosingFnDecl = prev
        return
      }

      // Test suites, test blocks, Cucumber steps, and router.use mounts
      if (ts.isCallExpression(node)) {
        // Test declarations (describe / test / it)
        if (scope === 'test') {
          const testKind = extractTestCallee(ts, node.expression)
          const titleArg = extractStringLiteral(ts, node.arguments[0])
          if (testKind === 'describe' && titleArg) {
            suiteStack.push(titleArg)
            ts.forEachChild(node, visitPass1)
            suiteStack.pop()
            return
          }
          if (testKind === 'test' && titleArg) {
            const baseId = `test:${relFile}#${[...suiteStack, titleArg].map(segment).join('.')}`
            let id = baseId
            let idx = 2
            while (nodes[id]) id = `${baseId}-${idx++}`
            const testNode: TestNode = {
              id,
              kind: 'test',
              name: titleArg,
              suite: [...suiteStack],
              file: relFile,
              line: lineOf(ts, sf, node.getStart(sf)),
              endLine: lineOf(ts, sf, node.getEnd()),
              framework: 'test-block',
            }
            nodes[id] = testNode
            testCallToId.set(node, id)
            ts.forEachChild(node, visitPass1)
            return
          }

          // Cucumber Given / When / Then step definitions
          const stepKw = extractCucumberStepKeyword(ts, node.expression)
          if (stepKw && node.arguments.length >= 2) {
            const firstArg = node.arguments[0]
            let pattern: string | null = extractStringLiteral(ts, firstArg)
            if (!pattern && ts.isRegularExpressionLiteral(firstArg)) pattern = firstArg.text
            if (pattern) {
              const baseId = `test:${relFile}#${stepKw}-${segment(pattern)}`
              let id = baseId
              let idx = 2
              while (nodes[id]) id = `${baseId}-${idx++}`
              const stepNode: TestNode = {
                id,
                kind: 'test',
                name: `${stepKw}(${pattern})`,
                suite: [],
                file: relFile,
                line: lineOf(ts, sf, node.getStart(sf)),
                endLine: lineOf(ts, sf, node.getEnd()),
                framework: 'cucumber-step',
                stepKeyword: stepKw,
                stepPattern: pattern,
              }
              nodes[id] = stepNode
              stepNodes.push(stepNode)
              testCallToId.set(node, id)
              ts.forEachChild(node, visitPass1)
              return
            }
          }
        }

        // Express router mounts: app.use('/api/books', catalogRoutes()) or app.use('/api/books', booksRouter)
        if (
          scope !== 'test' &&
          ts.isPropertyAccessExpression(node.expression) &&
          node.expression.name.text === 'use' &&
          node.arguments.length >= 2
        ) {
          const prefix = extractStringLiteral(ts, node.arguments[0])
          if (prefix) {
            for (const targetArg of node.arguments.slice(1)) {
              rawMounts.push({ parentOwnerDecl: enclosingFnDecl, prefix, targetExpr: targetArg, sourceFile: sf })
            }
          }
        }
      }

      ts.forEachChild(node, visitPass1)
    }

    visitPass1(sf)
  }

  const extractWrappedFnId = (expr: TS.Expression, depth = 0): string | undefined => {
    if (depth > 4) return undefined
    if (ts.isIdentifier(expr)) {
      const inner = unwrapSymbol(ts, checker, checker.getSymbolAtLocation(expr))
      if (!inner) return undefined
      const direct = symbolToFnId.get(inner)
      if (direct) return direct
      for (const d of inner.declarations ?? []) {
        const fromDecl = declToFnId.get(d)
        if (fromDecl) return fromDecl
      }
      return undefined
    }
    if (ts.isCallExpression(expr)) {
      // Handle HOF decorators like `export default traceFunction({ ... })(presentDocument)` or `memoize(myFn)`
      for (const arg of expr.arguments) {
        const hit = extractWrappedFnId(arg, depth + 1)
        if (hit) return hit
      }
    }
    if (ts.isParenthesizedExpression(expr)) return extractWrappedFnId(expr.expression, depth + 1)
    return undefined
  }

  const resolveFnId = (node: TS.Node): string | undefined => {
    const sym = unwrapSymbol(ts, checker, checker.getSymbolAtLocation(node))
    if (!sym) return undefined
    const direct = symbolToFnId.get(sym)
    if (direct) return direct
    for (const d of sym.declarations ?? []) {
      const fromDecl = declToFnId.get(d)
      if (fromDecl) return fromDecl
      if (ts.isExportAssignment(d)) {
        const wrapped = extractWrappedFnId(d.expression)
        if (wrapped) return wrapped
      }
      if (ts.isVariableDeclaration(d) && d.initializer) {
        const wrapped = extractWrappedFnId(d.initializer)
        if (wrapped) return wrapped
      }
    }
    return undefined
  }

  // Resolve router mount prefixes (up to 4 passes for nested routers)
  for (let pass = 0; pass < 4; pass++) {
    for (const mount of rawMounts) {
      const parentFnId = mount.parentOwnerDecl ? declToFnId.get(mount.parentOwnerDecl) : undefined
      const parentPrefix = parentFnId ? routerFactoryPrefix.get(parentFnId) ?? '' : ''
      const fullPrefix = normalizeRoutePath(parentPrefix, mount.prefix)

      if (ts.isCallExpression(mount.targetExpr)) {
        const targetFnId = resolveFnId(mount.targetExpr.expression)
        if (targetFnId) routerFactoryPrefix.set(targetFnId, fullPrefix)
      } else if (ts.isIdentifier(mount.targetExpr)) {
        const sym = unwrapSymbol(ts, checker, checker.getSymbolAtLocation(mount.targetExpr))
        const decl = sym?.valueDeclaration ?? sym?.declarations?.[0]
        if (decl) routerVarPrefix.set(decl, fullPrefix)
      }
    }
  }

  // 4. Pass 1b: Collect server-side Express/Next.js Endpoints
  const routeCallToEndpointIds = new Map<TS.CallExpression, string[]>()
  const endpoints: EndpointNode[] = []

  for (const sf of sourceFiles) {
    const relFile = relative(appRoot, realpathSync(sf.fileName)).replaceAll('\\', '/')
    const scope = scopeFor(relFile)
    if (scope === 'test') continue

    // Next.js App Router: app/api/**/route.{ts,js}
    const nextMatch = /(?:^|\/)app(\/api(?:\/[^/]+)*)\/route\.[cm]?[jt]sx?$/.exec(relFile)
    if (nextMatch) {
      const routePath = nextMatch[1].replace(/\[([^\]]+)\]/g, ':$1')
      for (const node of Object.values(nodes)) {
        if (node.kind === 'function' && node.file === relFile && node.exported && HTTP_METHODS.has(node.name.toLowerCase())) {
          const method = node.name.toUpperCase()
          const id = `endpoint:${method}:${routePath}`
          const ep: EndpointNode = {
            id,
            kind: 'endpoint',
            method,
            path: routePath,
            file: relFile,
            line: node.line,
            endLine: node.endLine,
          }
          nodes[id] = ep
          endpoints.push(ep)
          addEdge({ from: id, to: node.id, kind: 'handles', provenance: 'static', file: relFile, line: node.line })
        }
      }
    }

    let enclosingFnDecl: TS.Node | undefined

    const visitRoutes = (node: TS.Node) => {
      if (ts.isFunctionDeclaration(node) && node.name && node.body) {
        const prev = enclosingFnDecl
        enclosingFnDecl = node
        ts.forEachChild(node, visitRoutes)
        enclosingFnDecl = prev
        return
      }
      if (
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        node.initializer &&
        (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
      ) {
        const prev = enclosingFnDecl
        enclosingFnDecl = node
        ts.forEachChild(node.initializer, visitRoutes)
        enclosingFnDecl = prev
        return
      }

      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        HTTP_METHODS.has(node.expression.name.text) &&
        node.arguments.length >= 2
      ) {
        const method = node.expression.name.text.toUpperCase()
        const pathArg = node.arguments[0]
        const rawPaths: string[] = []
        const single = extractStringLiteral(ts, pathArg, checker)
        if (single) rawPaths.push(single)
        else if (ts.isArrayLiteralExpression(pathArg)) {
          for (const el of pathArg.elements) {
            const s = extractStringLiteral(ts, el, checker)
            if (s) rawPaths.push(s)
          }
        }

        // Determine mount prefix from receiver variable, enclosing router factory, or Koa server/routes/api convention
        let mountPrefix = ''
        const receiverSym = unwrapSymbol(ts, checker, checker.getSymbolAtLocation(node.expression.expression))
        const receiverDecl = receiverSym?.valueDeclaration ?? receiverSym?.declarations?.[0]
        if (receiverDecl && routerVarPrefix.has(receiverDecl)) {
          mountPrefix = routerVarPrefix.get(receiverDecl)!
        } else if (enclosingFnDecl) {
          const fnId = declToFnId.get(enclosingFnDecl)
          if (fnId && routerFactoryPrefix.has(fnId)) {
            mountPrefix = routerFactoryPrefix.get(fnId)!
          }
        }
        if (!mountPrefix && /(?:^|\/)routes\/api\//.test(relFile)) {
          mountPrefix = '/api'
        }

        const createdIds: string[] = []
        for (const rawPath of rawPaths) {
          // Skip SPA catch-all globs like /{*splat} or *
          if (rawPath.includes('*')) continue
          const fullPath = normalizeRoutePath(mountPrefix, rawPath)
          const baseId = `endpoint:${method}:${fullPath}`
          const id = nodes[baseId] ? `${baseId}@${relFile}:${lineOf(ts, sf, node.getStart(sf))}` : baseId
          const ep: EndpointNode = {
            id,
            kind: 'endpoint',
            method,
            path: fullPath,
            file: relFile,
            line: lineOf(ts, sf, node.getStart(sf)),
            endLine: lineOf(ts, sf, node.getEnd()),
          }
          nodes[id] = ep
          endpoints.push(ep)
          createdIds.push(id)

          const handlerArgs = node.arguments.slice(1)
          handlerArgs.forEach((arg, idx) => {
            const isLast = idx === handlerArgs.length - 1
            if (ts.isIdentifier(arg)) {
              const fnId = resolveFnId(arg)
              if (fnId) {
                addEdge({
                  from: id,
                  to: fnId,
                  kind: isLast ? 'handles' : 'middleware',
                  provenance: 'static',
                  file: relFile,
                  line: lineOf(ts, sf, arg.getStart(sf)),
                })
              }
            } else if (ts.isCallExpression(arg)) {
              const fnId = resolveFnId(arg.expression)
              if (fnId) {
                addEdge({
                  from: id,
                  to: fnId,
                  kind: 'middleware',
                  provenance: 'static',
                  file: relFile,
                  line: lineOf(ts, sf, arg.getStart(sf)),
                })
              }
            }
          })
        }

        if (createdIds.length) {
          routeCallToEndpointIds.set(node, createdIds)
        }
      }

      ts.forEachChild(node, visitRoutes)
    }

    visitRoutes(sf)
  }

  // 5. Pass 2: Extract call edges, Prisma reads/writes, and static-http test edges
  const matchEndpointsByMethodAndUrl = (method: string, rawUrl: string): EndpointNode[] => {
    const pathname = extractPathFromUrl(rawUrl)
    if (!pathname) return []
    const upper = method.toUpperCase()
    return endpoints.filter((ep) => ep.method === upper && matchEndpointPath(ep.path, pathname))
  }

  for (const sf of sourceFiles) {
    const relFile = relative(appRoot, realpathSync(sf.fileName)).replaceAll('\\', '/')
    const scope = scopeFor(relFile)
    const ownerStack: string[] = []

    const currentOwners = (): string[] => (ownerStack.length ? [ownerStack[ownerStack.length - 1]] : [])

    const emitFnReference = (targetNode: TS.Node, line: number) => {
      const owners = currentOwners()
      if (!owners.length) return
      const targetFnId = resolveFnId(targetNode)
      if (!targetFnId) return
      for (const ownerId of owners) {
        if (ownerId === targetFnId) continue
        const ownerNode = nodes[ownerId]
        const kind = ownerNode?.kind === 'test' ? 'tests' : 'calls'
        addEdge({ from: ownerId, to: targetFnId, kind, provenance: 'static', file: relFile, line })
      }
    }

    const visitPass2 = (node: TS.Node) => {
      // Push Endpoint owner for inline route handlers
      if (ts.isCallExpression(node) && routeCallToEndpointIds.has(node)) {
        const epIds = routeCallToEndpointIds.get(node)!
        // Walk each handler arg under each created endpoint ID
        for (const epId of epIds) {
          ownerStack.push(epId)
          for (const arg of node.arguments.slice(1)) {
            ts.forEachChild(arg, visitPass2)
          }
          ownerStack.pop()
        }
        return
      }

      // Push TestNode owner for test(...) / Given(...)
      if (ts.isCallExpression(node) && testCallToId.has(node)) {
        const testId = testCallToId.get(node)!
        ownerStack.push(testId)
        for (const arg of node.arguments) visitPass2(arg)
        ownerStack.pop()
        return
      }

      // Push FunctionNode owner for named functions / methods
      const fnId = declToFnId.get(node)
      if (
        fnId &&
        (ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node) || ts.isVariableDeclaration(node))
      ) {
        ownerStack.push(fnId)
        ts.forEachChild(node, visitPass2)
        ownerStack.pop()
        return
      }

      // Mark `export default fnName` or `export default wrap(...)(fnName)` as exported
      if (ts.isExportAssignment(node)) {
        const fnId = extractWrappedFnId(node.expression)
        if (fnId && nodes[fnId]?.kind === 'function') {
          ;(nodes[fnId] as FunctionNode).exported = true
        }
      }

      // Inspect CallExpressions for: (a) Prisma reads/writes, (b) Supertest/fetch HTTP calls, (c) function calls
      if (ts.isCallExpression(node)) {
        const line = lineOf(ts, sf, node.getStart(sf))
        const owners = currentOwners()

        // (a) Prisma: <client>.<model>.<op>(args)
        if (
          owners.length &&
          ts.isPropertyAccessExpression(node.expression) &&
          ts.isPropertyAccessExpression(node.expression.expression)
        ) {
          const opName = node.expression.name.text
          const modelProp = node.expression.expression.name.text
          const isRead = PRISMA_READ_OPS.has(opName)
          const isWrite = PRISMA_WRITE_OPS.has(opName)
          const table = tableByLower.get(modelProp.toLowerCase())

          if (table && (isRead || isWrite)) {
            const cols = new Set<string>()
            const nestedTouches = new Map<string, { kind: 'reads' | 'writes'; cols: Set<string> }>()
            const hasSelect = { value: false }
            const firstArg = node.arguments[0]
            if (firstArg && ts.isObjectLiteralExpression(firstArg)) {
              extractPrismaColumnsFromObject(ts, firstArg, table, tableByName, cols, nestedTouches, hasSelect)
            }
            const fullRow = isRead && PRISMA_FULL_ROW_READ_OPS.has(opName) && !hasSelect.value

            for (const ownerId of owners) {
              addEdge({
                from: ownerId,
                to: table.id,
                kind: isWrite ? 'writes' : 'reads',
                provenance: 'static',
                file: relFile,
                line,
                detail: `${modelProp}.${opName}`,
                ...(cols.size ? { columns: [...cols].sort() } : {}),
                ...(fullRow ? { fullRow: true } : {}),
              })
              for (const [mapKey, nested] of nestedTouches.entries()) {
                const nestedTableId = mapKey.split('|')[0]
                addEdge({
                  from: ownerId,
                  to: nestedTableId,
                  kind: nested.kind,
                  provenance: 'static',
                  file: relFile,
                  line,
                  detail: `${modelProp}.${opName} (nested)`,
                  ...(nested.cols.size ? { columns: [...nested.cols].sort() } : {}),
                })
              }
            }
          }
        }

        // (a2) Sequelize: Model.findOne / Document.unscoped().findAll / doc.saveWithCtx / Document.update
        if (owners.length && ts.isPropertyAccessExpression(node.expression)) {
          const opName = node.expression.name.text
          const isSeqRead = SEQUELIZE_READ_OPS.has(opName)
          const isSeqWrite = SEQUELIZE_WRITE_OPS.has(opName)
          if (isSeqRead || isSeqWrite) {
            const rootExpr = unwrapSequelizeModelRoot(ts, node.expression.expression)
            let seqTable: TableNode | undefined
            // Static model call: Document.findAll(...)
            if (ts.isIdentifier(rootExpr)) {
              seqTable = tableByName.get(rootExpr.text)
            }
            // Instance model call: document.saveWithCtx(...), collection.update(...)
            if (!seqTable) {
              try {
                const recvType = checker.getTypeAtLocation(rootExpr)
                const typeName = recvType.symbol?.name ?? recvType.aliasSymbol?.name
                if (typeName) seqTable = tableByName.get(typeName)
              } catch {
                // Ignore type lookup failures
              }
            }
            if (seqTable) {
              const cols = new Set<string>()
              const nestedTouches = new Map<string, { kind: 'reads' | 'writes'; cols: Set<string> }>()
              const hasSelect = { value: false }
              const firstArg = node.arguments[0]
              if (firstArg && ts.isObjectLiteralExpression(firstArg)) {
                extractPrismaColumnsFromObject(ts, firstArg, seqTable, tableByName, cols, nestedTouches, hasSelect)
              }
              const fullRow = isSeqRead && SEQUELIZE_FULL_ROW_READ_OPS.has(opName) && !hasSelect.value
              for (const ownerId of owners) {
                addEdge({
                  from: ownerId,
                  to: seqTable.id,
                  kind: isSeqWrite ? 'writes' : 'reads',
                  provenance: 'static',
                  file: relFile,
                  line,
                  detail: `${seqTable.name}.${opName}`,
                  ...(cols.size ? { columns: [...cols].sort() } : {}),
                  ...(fullRow ? { fullRow: true } : {}),
                })
              }
            }
          }
        }

        // (b) Static HTTP calls in tests/helpers: supertest .get('/api/...'), fetch('/api/...', { method })
        if (owners.length && scope === 'test') {
          if (ts.isPropertyAccessExpression(node.expression) && HTTP_METHODS.has(node.expression.name.text)) {
            const method = node.expression.name.text.toUpperCase()
            const rawUrl = extractUrlTemplate(ts, node.arguments[0])
            if (rawUrl) {
              const matched = matchEndpointsByMethodAndUrl(method, rawUrl)
              for (const ep of matched) {
                for (const ownerId of owners) {
                  addEdge({
                    from: ownerId,
                    to: ep.id,
                    kind: 'tests',
                    provenance: 'static-http',
                    file: relFile,
                    line,
                    detail: `${method} ${rawUrl}`,
                  })
                }
              }
            }
          } else if (ts.isIdentifier(node.expression) && node.expression.text === 'fetch') {
            const rawUrl = extractUrlTemplate(ts, node.arguments[0])
            let method = 'GET'
            const initArg = node.arguments[1]
            if (initArg && ts.isObjectLiteralExpression(initArg)) {
              for (const p of initArg.properties) {
                if (ts.isPropertyAssignment(p) && ts.isIdentifier(p.name) && p.name.text === 'method') {
                  const m = extractStringLiteral(ts, p.initializer)
                  if (m) method = m.toUpperCase()
                }
              }
            }
            if (rawUrl) {
              const matched = matchEndpointsByMethodAndUrl(method, rawUrl)
              for (const ep of matched) {
                for (const ownerId of owners) {
                  addEdge({
                    from: ownerId,
                    to: ep.id,
                    kind: 'tests',
                    provenance: 'static-http',
                    file: relFile,
                    line,
                    detail: `fetch ${method} ${rawUrl}`,
                  })
                }
              }
            }
          }
        }

        // (c) Direct function call
        emitFnReference(node.expression, line)

        // (d) Function identifiers passed as arguments (e.g. items.map(formatBook), forYear(fn))
        for (const arg of node.arguments) {
          if (ts.isIdentifier(arg)) {
            emitFnReference(arg, lineOf(ts, sf, arg.getStart(sf)))
          }
        }
      }

      // Tagged template SQL: prisma.$executeRaw`INSERT INTO Review ...` / prisma.$queryRaw`SELECT ... FROM Review`
      if (
        ts.isTaggedTemplateExpression(node) &&
        ts.isPropertyAccessExpression(node.tag) &&
        (node.tag.name.text === '$executeRaw' || node.tag.name.text === '$queryRaw')
      ) {
        const owners = currentOwners()
        if (owners.length) {
          const sqlText = node.template.getText(sf)
          const line = lineOf(ts, sf, node.getStart(sf))
          const writeMatches = [...sqlText.matchAll(/\b(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+["`]?([A-Za-z_][A-Za-z0-9_]*)["`]?/gi)]
          const readMatches = [...sqlText.matchAll(/\b(?:FROM|JOIN)\s+["`]?([A-Za-z_][A-Za-z0-9_]*)["`]?/gi)]
          for (const m of writeMatches) {
            const t = tableByLower.get(m[1].toLowerCase())
            if (t) {
              const cols = t.columns.map((c) => c.name).filter((c) => new RegExp(`\\b${c}\\b`).test(sqlText))
              for (const ownerId of owners) {
                addEdge({
                  from: ownerId,
                  to: t.id,
                  kind: 'writes',
                  provenance: 'static',
                  file: relFile,
                  line,
                  detail: `${node.tag.name.text} (SQL)`,
                  ...(cols.length ? { columns: cols.sort() } : {}),
                })
              }
            }
          }
          for (const m of readMatches) {
            const t = tableByLower.get(m[1].toLowerCase())
            if (t) {
              const cols = t.columns.map((c) => c.name).filter((c) => new RegExp(`\\b${c}\\b`).test(sqlText))
              for (const ownerId of owners) {
                addEdge({
                  from: ownerId,
                  to: t.id,
                  kind: 'reads',
                  provenance: 'static',
                  file: relFile,
                  line,
                  detail: `${node.tag.name.text} (SQL)`,
                  ...(cols.length ? { columns: cols.sort() } : {}),
                })
              }
            }
          }
        }
      }

      // JSX component usage: <ReadingStats />
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        if (ts.isIdentifier(node.tagName) && /^[A-Z]/.test(node.tagName.text)) {
          emitFnReference(node.tagName, lineOf(ts, sf, node.tagName.getStart(sf)))
        }
      }

      ts.forEachChild(node, visitPass2)
    }

    visitPass2(sf)
  }

  // 6. Match Gherkin scenarios -> step definitions
  for (const edge of matchBehaviorsToSteps(behaviors, stepNodes)) {
    addEdge(edge)
  }

  // 7. Optional runtime HTTP bridge (.sourcespec/cache/runtime-edges.json)
  let hasRuntimeEdges = false
  let runtimeEdgesStale: { runtimeEdgesMtimeMs: number; newestFeatureFile: string; newestFeatureMtimeMs: number } | undefined
  const runtimeEdgesPath = join(appRoot, '.sourcespec/cache/runtime-edges.json')
  if (existsSync(runtimeEdgesPath)) {
    try {
      const runtimeData = JSON.parse(readFileSync(runtimeEdgesPath, 'utf8')) as RuntimeEdgeFile
      if (Array.isArray(runtimeData?.scenarios)) {
        hasRuntimeEdges = true
        const runtimeMtimeMs = statSync(runtimeEdgesPath).mtimeMs
        let newestFeatureFile = ''
        let newestFeatureMtimeMs = 0
        for (const featureRel of new Set(behaviors.map((b) => b.file))) {
          try {
            const mtimeMs = statSync(join(appRoot, featureRel)).mtimeMs
            if (mtimeMs > newestFeatureMtimeMs) {
              newestFeatureMtimeMs = mtimeMs
              newestFeatureFile = featureRel
            }
          } catch {
            // Skip unreadable feature file
          }
        }
        if (newestFeatureFile && newestFeatureMtimeMs > runtimeMtimeMs) {
          runtimeEdgesStale = {
            runtimeEdgesMtimeMs: runtimeMtimeMs,
            newestFeatureFile,
            newestFeatureMtimeMs,
          }
        }
        for (const rec of runtimeData.scenarios) {
          const normFeature = rec.feature.replaceAll('\\', '/').replace(/^\.\//, '')
          const behavior = behaviors.find(
            (b) =>
              (b.file === normFeature || b.file.endsWith(normFeature)) &&
              b.scenario.trim().toLowerCase() === rec.scenario.trim().toLowerCase(),
          )
          if (!behavior) continue
          for (const req of rec.requests ?? []) {
            const matched = matchEndpointsByMethodAndUrl(req.method, req.path)
            for (const ep of matched) {
              addEdge({
                from: behavior.id,
                to: ep.id,
                kind: 'verifies',
                provenance: 'observed-runtime-http',
                file: behavior.file,
                line: behavior.line,
                detail: `${req.method.toUpperCase()} ${req.path}`,
              })
            }
          }
        }
      }
    } catch {
      // Ignore malformed optional runtime-edges cache.
    }
  }

  const allNodes = Object.values(nodes)
  return {
    version: 1,
    appRoot,
    generatedAt: new Date().toISOString(),
    fingerprint,
    stats: {
      files: sourceFiles.length,
      functions: allNodes.filter((n) => n.kind === 'function').length,
      tests: allNodes.filter((n) => n.kind === 'test').length,
      endpoints: allNodes.filter((n) => n.kind === 'endpoint').length,
      tables: allNodes.filter((n) => n.kind === 'table').length,
      behaviors: allNodes.filter((n) => n.kind === 'behavior').length,
      edges: edges.length,
      hasRuntimeEdges,
      ...(runtimeEdgesStale ? { runtimeEdgesStale } : {}),
    },
    nodes,
    edges,
  }
}

export function resolveAppRoot(inputPath?: string): string {
  const target = resolve(inputPath ?? process.cwd())
  if (!existsSync(target)) throw new Error(`App path does not exist: ${target}`)
  return realpathSync(target)
}

export function findParentAppRoot(startDir: string): string {
  let dir = realpathSync(resolve(startDir))
  while (true) {
    if (existsSync(join(dir, 'package.json'))) return dir
    const parent = dirname(dir)
    if (parent === dir) return realpathSync(resolve(startDir))
    dir = parent
  }
}

export { sep }
