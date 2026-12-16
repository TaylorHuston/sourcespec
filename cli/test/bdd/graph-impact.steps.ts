import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { After, Given, Then, When } from '@cucumber/cucumber'

const cli = fileURLToPath(new URL('../../dist/sourcespec.js', import.meta.url))

interface ImpactContext {
  root: string
  lastResult?: ReturnType<typeof runCli>
  lastJsonResult?: ReturnType<typeof runCli>
}

const contexts = new WeakMap<object, ImpactContext>()

function getCtx(world: object): ImpactContext {
  let ctx = contexts.get(world)
  if (!ctx) {
    ctx = { root: mkdtempSync(join(tmpdir(), 'sspc-impact-bdd-')) }
    contexts.set(world, ctx)
  }
  return ctx
}

function runCli(args: string[]) {
  return spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', timeout: 15_000 })
}

After(function () {
  const ctx = contexts.get(this)
  if (ctx) {
    rmSync(ctx.root, { recursive: true, force: true })
    contexts.delete(this)
  }
})

function writeBaseFixture(root: string, options: { includeRuntimeEdges?: boolean; staleRuntimeEdges?: boolean; includeFullRowReader?: boolean; hubDominated?: boolean } = {}) {
  const { includeRuntimeEdges = true, staleRuntimeEdges = false, includeFullRowReader = false, hubDominated = false } = options
  mkdirSync(join(root, 'prisma'), { recursive: true })
  mkdirSync(join(root, 'server'), { recursive: true })
  mkdirSync(join(root, 'features/step_definitions'), { recursive: true })

  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'impact-fixture', type: 'module' }, null, 2))
  writeFileSync(
    join(root, 'tsconfig.json'),
    JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'NodeNext', moduleResolution: 'NodeNext' } }, null, 2),
  )
  writeFileSync(
    join(root, 'prisma/schema.prisma'),
    `model Book {
  isbn13 String @id
  title  String
  reviews Review[]
}

model Review {
  id       Int       @id
  isbn13   String
  rating   Int
  body     String?
  hiddenAt DateTime?
  book     Book      @relation(fields: [isbn13], references: [isbn13])
}
`,
  )
  writeFileSync(join(root, 'server/db.ts'), `export const prisma: any = {}\n`)

  writeFileSync(
    join(root, 'server/ratings.ts'),
    `import { prisma } from './db.js'

export async function ratingSummariesFor(isbn13: string) {
  const rows = await prisma.review.findMany({
    where: { isbn13, hiddenAt: null },
    select: { rating: true },
  })
  return rows.length
}

${
  includeFullRowReader
    ? `export async function listRawReviews(isbn13: string) {
  const rows = await prisma.review.findMany({
    where: { isbn13 },
  })
  return rows.filter((r: any) => !r.hiddenAt)
}
`
    : ''
}`,
  )

  writeFileSync(
    join(root, 'server/app.ts'),
    `import { prisma } from './db.js'
import { ratingSummariesFor${includeFullRowReader ? ', listRawReviews' : ''} } from './ratings.js'

export function createApp() {
  const app: any = {}
  app.get('/api/books', async (_req: any, res: any) => {
    const books = await prisma.book.findMany()
    const summary = await ratingSummariesFor('9780140449136')
    res.json({ books, summary })
  })
  app.get('/api/stats', async (_req: any, res: any) => {
    const summary = await ratingSummariesFor('9780140449136')
    res.json({ summary })
  })
  app.get('/api/books/:isbn13/reviews', async (req: any, res: any) => {
    ${includeFullRowReader ? 'const reviews = await listRawReviews(req.params.isbn13)' : 'const reviews = await ratingSummariesFor(req.params.isbn13)'}
    res.json({ reviews })
  })
  app.get('/api/health', async (_req: any, res: any) => {
    res.json({ ok: true })
  })
  return app
}
`,
  )

  writeFileSync(
    join(root, 'features/step_definitions/steps.ts'),
    `declare function When(pattern: string, fn: () => Promise<void>): void
declare function Then(pattern: string, fn: () => Promise<void>): void
declare function fetch(url: string): Promise<any>

When('I inspect yearly stats', async () => {
  await fetch('/api/stats')
})
When('I open the catalog', async () => {
  await fetch('/api/books')
})
When('I open the review list', async () => {
  await fetch('/api/books/9780140449136/reviews')
})
When('I check health', async () => {
  await fetch('/api/health')
})
Then('the expected data appears', async () => {})
`,
  )

  writeFileSync(
    join(root, 'features/stats.feature'),
    `Feature: Yearly reading stats
  Rule: Stats include eligible public ratings
    Scenario: Reader views yearly stats summary
      When I inspect yearly stats
      Then the expected data appears
`,
  )

  writeFileSync(
    join(root, 'features/reviews.feature'),
    `Feature: Community reviews
  Rule: Hidden reviews are omitted from public review listings
    Scenario: Reader views visible reviews
      When I open the review list
      Then the expected data appears
`,
  )

  writeFileSync(
    join(root, 'features/catalog.feature'),
    hubDominated
      ? `Feature: Shared catalog
  Rule: Catalog shows books to signed-in members
    Scenario: Catalog loads page one
      When I open the catalog
      Then the expected data appears

    Scenario: Catalog sorts by title
      When I open the catalog
      Then the expected data appears

    Scenario: Catalog filters by author
      When I open the catalog
      Then the expected data appears

    Scenario: Catalog paginates to page two
      When I open the catalog
      Then the expected data appears
`
      : `Feature: Shared catalog
  Rule: Catalog shows books to signed-in members
    Scenario: Catalog loads page one
      When I open the catalog
      Then the expected data appears

  Rule: Health endpoint stays public
    Scenario: Health returns OK
      When I check health
      Then the expected data appears
`,
  )

  if (includeRuntimeEdges) {
    mkdirSync(join(root, '.sourcespec/cache'), { recursive: true })
    const scenarios = [
      {
        feature: 'features/stats.feature',
        scenario: 'Reader views yearly stats summary',
        requests: [{ method: 'GET', path: '/api/stats', status: 200 }],
      },
      {
        feature: 'features/reviews.feature',
        scenario: 'Reader views visible reviews',
        requests: [{ method: 'GET', path: '/api/books/9780140449136/reviews', status: 200 }],
      },
      ...(hubDominated
        ? [
            { feature: 'features/catalog.feature', scenario: 'Catalog loads page one', requests: [{ method: 'GET', path: '/api/books', status: 200 }] },
            { feature: 'features/catalog.feature', scenario: 'Catalog sorts by title', requests: [{ method: 'GET', path: '/api/books', status: 200 }] },
            { feature: 'features/catalog.feature', scenario: 'Catalog filters by author', requests: [{ method: 'GET', path: '/api/books', status: 200 }] },
            { feature: 'features/catalog.feature', scenario: 'Catalog paginates to page two', requests: [{ method: 'GET', path: '/api/books', status: 200 }] },
          ]
        : [
            { feature: 'features/catalog.feature', scenario: 'Catalog loads page one', requests: [{ method: 'GET', path: '/api/books', status: 200 }] },
            { feature: 'features/catalog.feature', scenario: 'Health returns OK', requests: [{ method: 'GET', path: '/api/health', status: 200 }] },
          ]),
    ]
    const runtimePath = join(root, '.sourcespec/cache/runtime-edges.json')
    writeFileSync(runtimePath, JSON.stringify({ version: 1, generatedAt: new Date().toISOString(), scenarios }, null, 2))

    if (staleRuntimeEdges) {
      const oldTime = new Date(Date.now() - 120_000)
      const newTime = new Date(Date.now())
      utimesSync(runtimePath, oldTime, oldTime)
      utimesSync(join(root, 'features/stats.feature'), newTime, newTime)
    }
  }
}

Given('an app with a shared read-path helper, a hub endpoint, a specific read endpoint, and feature rules', function () {
  const ctx = getCtx(this)
  writeBaseFixture(ctx.root, { includeRuntimeEdges: true })
})

Given('an app with both an explicit column reader and a full-row ORM reader on Review', function () {
  const ctx = getCtx(this)
  writeBaseFixture(ctx.root, { includeRuntimeEdges: true, includeFullRowReader: true })
})

Given('an app where a hub endpoint is exercised by more than half of all scenarios', function () {
  const ctx = getCtx(this)
  writeBaseFixture(ctx.root, { includeRuntimeEdges: true, hubDominated: true })
})

Given('an app with feature files, statically matched step endpoints, and no runtime-edges cache', function () {
  const ctx = getCtx(this)
  writeBaseFixture(ctx.root, { includeRuntimeEdges: false })
})

Given('an app whose runtime-edges cache is older than its newest feature file', function () {
  const ctx = getCtx(this)
  writeBaseFixture(ctx.root, { includeRuntimeEdges: true, staleRuntimeEdges: true })
})

When('I run sourcespec impact on the shared read-path helper', function () {
  const ctx = getCtx(this)
  ctx.lastResult = runCli(['impact', 'ratingSummariesFor', '--app', ctx.root, '--no-cache'])
  ctx.lastJsonResult = runCli(['impact', 'ratingSummariesFor', '--app', ctx.root, '--json', '--no-cache'])
})

When('I run sourcespec impact on the specific read endpoint', function () {
  const ctx = getCtx(this)
  ctx.lastResult = runCli(['impact', 'GET /api/stats', '--app', ctx.root, '--no-cache'])
})

When('I run sourcespec impact on column {string}', function (col: string) {
  const ctx = getCtx(this)
  ctx.lastResult = runCli(['impact', col, '--app', ctx.root, '--no-cache'])
})

When('I run sourcespec impact on the shared helper used by both a specific endpoint and the hub endpoint', function () {
  const ctx = getCtx(this)
  ctx.lastResult = runCli(['impact', 'ratingSummariesFor', '--app', ctx.root, '--no-cache'])
})

When('I run sourcespec impact on the shared helper with --all', function () {
  const ctx = getCtx(this)
  ctx.lastResult = runCli(['impact', 'ratingSummariesFor', '--app', ctx.root, '--all', '--no-cache'])
})

When('I run sourcespec impact on the statically linked helper', function () {
  const ctx = getCtx(this)
  ctx.lastResult = runCli(['impact', 'ratingSummariesFor', '--app', ctx.root, '--no-cache'])
})

When('I run sourcespec impact on a behavior scenario name', function () {
  const ctx = getCtx(this)
  ctx.lastResult = runCli(['impact', 'Reader views yearly stats summary', '--app', ctx.root, '--no-cache'])
})

When('I run sourcespec impact on {string}', function (target: string) {
  const ctx = getCtx(this)
  ctx.lastResult = runCli(['impact', target, '--app', ctx.root, '--no-cache'])
})

When('I run sourcespec inspect on the shared read-path helper', function () {
  const ctx = getCtx(this)
  ctx.lastResult = runCli(['inspect', 'ratingSummariesFor', '--app', ctx.root, '--no-cache'])
})

Then('the impact command succeeds', function () {
  const ctx = getCtx(this)
  assert.ok(ctx.lastResult)
  assert.equal(ctx.lastResult.status, 0, ctx.lastResult.stderr || ctx.lastResult.stdout)
})

Then('the output lists candidate Rules grouped by feature with evidence paths and a recheck feature list', function () {
  const out = getCtx(this).lastResult!.stdout
  assert.match(out, /features\/stats\.feature/)
  assert.match(out, /Rule:\s*Stats include eligible public ratings/)
  assert.match(out, /GET \/api\/stats/)
  assert.match(out, /Recheck features:/)
})

Then('JSON impact output includes the structured candidate Rules and evidence paths', function () {
  const res = getCtx(this).lastJsonResult!
  assert.equal(res.status, 0, res.stderr)
  const parsed = JSON.parse(res.stdout)
  assert.equal(parsed.matchedKind, 'function')
  assert.ok(Array.isArray(parsed.data.rules))
  assert.ok(parsed.data.rules.some((r: any) => r.rule === 'Stats include eligible public ratings'))
  assert.ok(parsed.data.rules.every((r: any) => Array.isArray(r.evidence) && r.evidence.length > 0))
})

Then('the output lists the Rules exercising that endpoint with observed runtime provenance', function () {
  const out = getCtx(this).lastResult!.stdout
  assert.match(out, /Stats include eligible public ratings/)
  assert.match(out, /observed-runtime-http/)
})

Then('the output includes Rules reached via the explicit column touch and via the full-row read', function () {
  const out = getCtx(this).lastResult!.stdout
  assert.match(out, /Stats include eligible public ratings/)
  assert.match(out, /Hidden reviews are omitted from public review listings/)
})

Then('the full-row path is explicitly labeled as a full-row read', function () {
  const out = getCtx(this).lastResult!.stdout
  assert.match(out, /full-row read on Review/i)
})

Then('Rules reached via the specific endpoint appear inline', function () {
  const out = getCtx(this).lastResult!.stdout
  assert.match(out, /Rule:\s*Stats include eligible public ratings/)
})

Then('Rules reached only via the hub endpoint are summarized under the hub section with a --all hint', function () {
  const out = getCtx(this).lastResult!.stdout
  assert.match(out, /shared\/hub endpoints/i)
  assert.match(out, /GET \/api\/books/)
  assert.match(out, /--all/)
  assert.doesNotMatch(out, /Rule:\s*Catalog shows books to signed-in members/)
})

Then('the hub-only Rules are expanded inline', function () {
  const out = getCtx(this).lastResult!.stdout
  assert.match(out, /Rule:\s*Catalog shows books to signed-in members/)
})

Then('the output warns that runtime-edges.json is missing', function () {
  const out = getCtx(this).lastResult!.stdout
  assert.match(out, /Warning:.*runtime-edges\.json.*missing/i)
})

Then('the output still lists the statically linked Rule', function () {
  const out = getCtx(this).lastResult!.stdout
  assert.match(out, /Stats include eligible public ratings/)
})

Then('the output warns that runtime-edges.json is older than the newest feature file', function () {
  const out = getCtx(this).lastResult!.stdout
  assert.match(out, /Warning:.*runtime-edges\.json.*older/i)
  assert.match(out, /features\/stats\.feature/)
})

Then('the impact command exits cleanly with a hint to use sourcespec inspect', function () {
  const res = getCtx(this).lastResult!
  assert.equal(res.status, 0, res.stderr)
  assert.match(res.stdout, /sourcespec inspect/i)
})

Then('the impact command fails with a not-found message', function () {
  const res = getCtx(this).lastResult!
  assert.notEqual(res.status, 0)
  assert.match(res.stderr + res.stdout, /No node matched/i)
})

Then('the inspect output includes a pointer to run sourcespec impact', function () {
  const res = getCtx(this).lastResult!
  assert.equal(res.status, 0, res.stderr)
  assert.match(res.stdout, /sourcespec impact/)
})
