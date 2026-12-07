import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const cliRoot = dirname(dirname(fileURLToPath(import.meta.url)))
const cliBin = join(cliRoot, 'dist/sourcespec.js')

function runCli(args, cwd = cliRoot) {
  return execFileSync(process.execPath, [cliBin, ...args], { cwd, encoding: 'utf8' })
}

function createFixtureApp() {
  const dir = mkdtempSync(join(tmpdir(), 'sourcespec-graph-fixture-'))
  mkdirSync(join(dir, 'prisma'), { recursive: true })
  mkdirSync(join(dir, 'server'), { recursive: true })
  mkdirSync(join(dir, 'features/step_definitions'), { recursive: true })

  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({ name: 'fixture-app', type: 'module' }, null, 2),
  )
  writeFileSync(
    join(dir, 'tsconfig.json'),
    JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'NodeNext', moduleResolution: 'NodeNext' } }, null, 2),
  )
  writeFileSync(
    join(dir, 'prisma/schema.prisma'),
    `model Book {
  isbn13 String @id
  title  String
  reviews Review[]
}

model Review {
  id       Int     @id
  isbn13   String
  rating   Int
  hiddenAt DateTime?
  book     Book    @relation(fields: [isbn13], references: [isbn13], onDelete: Cascade)
}
`,
  )
  writeFileSync(
    join(dir, 'server/db.ts'),
    `export const prisma: any = {}
`,
  )
  writeFileSync(
    join(dir, 'server/ratings.ts'),
    `import { prisma } from './db.js'

export function normalizeScore(n: number) {
  return Math.round(n * 4) / 4
}

export async function averageRating(isbn13: string) {
  const rows = await prisma.review.findMany({
    where: { isbn13, hiddenAt: null },
    select: { rating: true },
  })
  return rows.map((r: any) => normalizeScore(r.rating))
}

export function unusedHelper() {
  return 42
}
`,
  )
  writeFileSync(
    join(dir, 'server/books.ts'),
    `import { prisma } from './db.js'
import { averageRating } from './ratings.js'

export function bookRoutes() {
  const router: any = {}
  router.get('/:isbn13', async (req: any, res: any) => {
    const book = await prisma.book.findUnique({ where: { isbn13: req.params.isbn13 } })
    const avg = await averageRating(req.params.isbn13)
    res.json({ book, avg })
  })
  router.delete('/:isbn13/reviews/:id', async (req: any, res: any) => {
    await prisma.review.delete({ where: { id: Number(req.params.id) } })
    res.sendStatus(204)
  })
  return router
}
`,
  )
  writeFileSync(
    join(dir, 'server/app.ts'),
    `import { bookRoutes } from './books.js'
export function createApp() {
  const app: any = {}
  app.use('/api/books', bookRoutes())
  return app
}
`,
  )
  writeFileSync(
    join(dir, 'server/ratings.test.ts'),
    `import { normalizeScore, averageRating } from './ratings.js'
declare function describe(name: string, fn: () => void): void
declare function test(name: string, fn: () => void): void
declare function request(app: any): any

describe('Ratings', () => {
  test('normalizes quarter stars', () => {
    normalizeScore(3.26)
  })
  test('loads book summary over HTTP', async () => {
    await averageRating('9780441478125')
    await request(null).get('/api/books/9780441478125')
  })
})
`,
  )
  writeFileSync(
    join(dir, 'features/ratings.feature'),
    `@browser
Feature: Book Ratings
  Rule: Hidden reviews are excluded from public averages
    Scenario: Reader views a book rating summary
      When I open book "9780441478125"
      Then I see the public rating average

    Scenario: Reader deletes their own review
      When I open book "9780441478125"
      Then I see the public rating average

    Scenario: Another reader views the book
      When I open book "9780441478125"
      Then I see the public rating average
`,
  )
  writeFileSync(
    join(dir, 'features/step_definitions/ratings.ts'),
    `declare function When(pattern: string, fn: (...args: any[]) => void): void
declare function Then(pattern: string, fn: (...args: any[]) => void): void

When('I open book {string}', async (_isbn: string) => {})
Then('I see the public rating average', async () => {})
`,
  )
  return dir
}

test('graph inspect covers Behaviors 1-7 including runtime-edges bridge and local JSON cache', () => {
  const dir = createFixtureApp()
  try {
    // 1. CLI-only init (Behavior 8)
    const initOut = runCli(['init', '--app', dir])
    assert.match(initOut, /CLI-only/)
    assert.equal(existsSync(join(dir, '.sourcespec/.gitignore')), true)
    assert.equal(readFileSync(join(dir, '.sourcespec/.gitignore'), 'utf8').trim(), 'cache/')
    assert.equal(existsSync(join(dir, '.sourcespec/cache/graph.json')), true)
    assert.equal(existsSync(join(dir, '.agents/skills')), false)

    // 2. Cache hit check via --json
    const listJson = JSON.parse(runCli(['list', '--app', dir, '--json']))
    assert.equal(listJson.cacheHit, true)
    assert.equal(listJson.stats.tables, 2)
    assert.equal(listJson.stats.endpoints, 2)
    assert.equal(listJson.stats.behaviors, 3)

    // 3. B1 + B2 + B3 + B5: inspect function (callers folded from .map callback, callees, endpoints, tables, tests)
    const fnOut = runCli(['inspect', 'normalizeScore', '--app', dir])
    assert.match(fnOut, /fn:server\/ratings\.ts#averageRating/)
    assert.match(fnOut, /GET \/api\/books\/:isbn13/)
    assert.match(fnOut, /\[direct, static\] Ratings > normalizes quarter stars/)

    // Leaf/dead-code signal
    const unusedOut = runCli(['inspect', 'unusedHelper', '--app', dir])
    assert.match(unusedOut, /0 static app callers found/)

    // 4. B4: inspect table & column
    const colOut = runCli(['inspect', 'table:Review.hiddenAt', '--app', dir])
    assert.match(colOut, /server\/ratings\.ts#averageRating/)
    assert.match(colOut, /GET \/api\/books\/:isbn13/)

    // 5. B6: inspect endpoint
    const epOut = runCli(['inspect', 'endpoint:GET:/api/books/:isbn13', '--app', dir])
    assert.match(epOut, /server\/ratings\.ts#averageRating/)
    assert.match(epOut, /READS  table:Review/)
    assert.match(epOut, /\[static-http\] Ratings > loads book summary over HTTP/)

    // 6. B7: runtime-edges.json bridges browser scenario -> endpoint -> functions -> tables
    // and separates behavior-specific endpoints from shared/ambient endpoints (>=50% of scenarios)
    writeFileSync(
      join(dir, '.sourcespec/cache/runtime-edges.json'),
      JSON.stringify({
        version: 1,
        scenarios: [
          {
            feature: 'features/ratings.feature',
            scenario: 'Reader views a book rating summary',
            requests: [{ method: 'GET', path: '/api/books/9780441478125' }],
          },
          {
            feature: 'features/ratings.feature',
            scenario: 'Reader deletes their own review',
            requests: [
              { method: 'GET', path: '/api/books/9780441478125' },
              { method: 'DELETE', path: '/api/books/9780441478125/reviews/7' },
            ],
          },
          {
            feature: 'features/ratings.feature',
            scenario: 'Another reader views the book',
            requests: [{ method: 'GET', path: '/api/books/9780441478125' }],
          },
        ],
      }),
    )
    const delBehOut = runCli(['inspect', 'Reader deletes their own review', '--app', dir])
    assert.match(delBehOut, /## Behavior-specific endpoints \(1\)/)
    assert.match(delBehOut, /DELETE \/api\/books\/:isbn13\/reviews\/:id\s+\[observed-runtime-http, 1\/3 scenarios\]/)
    assert.match(delBehOut, /WRITES table:Review cols=\[id\]/)
    assert.match(delBehOut, /## Shared \/ ambient infrastructure \(1 endpoints/)
    assert.match(delBehOut, /GET \/api\/books\/:isbn13\s+\[shared: 3\/3 scenarios, observed-runtime-http\]/)

    const behOut = runCli(['inspect', 'Reader views a book rating summary', '--app', dir])
    assert.match(behOut, /GET \/api\/books\/:isbn13\s+\[shared: 3\/3 scenarios, observed-runtime-http\]/)
    assert.match(behOut, /server\/ratings\.ts#averageRating/)
    assert.match(behOut, /server\/ratings\.ts#normalizeScore/)
    assert.match(behOut, /READS  table:Review cols=\[hiddenAt, isbn13, rating\]/)
    assert.match(behOut, /READS  table:Book cols=\[isbn13\] \[full row\]/)

    // 7. Reverse check: inspecting Review now surfaces the Gherkin behavior via observed-runtime-http!
    const revTableOut = runCli(['inspect', 'table:Review', '--app', dir])
    assert.match(revTableOut, /\[behavior, observed-runtime-http\] \[Book Ratings\] Reader views a book rating summary/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('init --delivery and update install 5 delivery skills and clean retired catalog skills (Behaviors 8-9)', () => {
  const dir = createFixtureApp()
  try {
    // Pre-seed a retired skill directory to verify update cleans it up
    mkdirSync(join(dir, '.agents/skills/sspc-functions-catalog'), { recursive: true })
    writeFileSync(join(dir, '.agents/skills/sspc-functions-catalog/SKILL.md'), 'old')

    const initOut = runCli(['init', '--app', dir, '--delivery'])
    assert.match(initOut, /installed delivery \(5\)/)
    for (const s of [
      'sspc-change-proposal',
      'sspc-implementation-brief',
      'sspc-behaviors',
      'sspc-change-close',
      'sspc-adr',
    ]) {
      assert.equal(existsSync(join(dir, `.agents/skills/${s}/SKILL.md`)), true, `Expected ${s}`)
    }
    assert.equal(existsSync(join(dir, '.agents/skills/sspc-prd/SKILL.md')), false)

    const updateOut = runCli(['update', '--app', dir])
    assert.match(updateOut, /1 retired\/stale removed/)
    assert.equal(existsSync(join(dir, '.agents/skills/sspc-functions-catalog/SKILL.md')), false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
