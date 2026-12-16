import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { After, Given, Then, When } from '@cucumber/cucumber'

const cli = fileURLToPath(new URL('../../dist/sourcespec.js', import.meta.url))

interface InspectContext {
  root: string
  lastResult?: ReturnType<typeof runCli>
}

const contexts = new WeakMap<object, InspectContext>()

function getCtx(world: object): InspectContext {
  let ctx = contexts.get(world)
  if (!ctx) {
    ctx = { root: mkdtempSync(join(tmpdir(), 'sspc-inspect-bdd-')) }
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

function writeFullStackFixture(root: string) {
  mkdirSync(join(root, 'prisma'), { recursive: true })
  mkdirSync(join(root, 'server'), { recursive: true })
  mkdirSync(join(root, 'features/step_definitions'), { recursive: true })
  mkdirSync(join(root, '.sourcespec/cache'), { recursive: true })

  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'inspect-fixture', type: 'module' }, null, 2))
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
  hiddenAt DateTime?
  book     Book      @relation(fields: [isbn13], references: [isbn13])
}
`,
  )
  writeFileSync(join(root, 'server/db.ts'), `export const prisma: any = {}\n`)
  writeFileSync(
    join(root, 'server/ratings.ts'),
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
    join(root, 'server/app.ts'),
    `import { prisma } from './db.js'
import { averageRating } from './ratings.js'

export function createApp() {
  const app: any = {}
  app.get('/api/books/:isbn13', async (req: any, res: any) => {
    const book = await prisma.book.findUnique({ where: { isbn13: req.params.isbn13 } })
    const avg = await averageRating(req.params.isbn13)
    res.json({ book, avg })
  })
  return app
}
`,
  )
  writeFileSync(
    join(root, 'server/ratings.test.ts'),
    `import { normalizeScore } from './ratings.js'
declare function describe(name: string, fn: () => void): void
declare function test(name: string, fn: () => void): void
declare function request(app: any): any

describe('Ratings', () => {
  test('normalizes quarter stars', () => {
    normalizeScore(3.26)
  })
  test('loads book summary over HTTP', async () => {
    await request(null).get('/api/books/9780441478125')
  })
})
`,
  )
  writeFileSync(
    join(root, 'features/ratings.feature'),
    `Feature: Book Ratings
  Rule: Hidden reviews are excluded from public averages
    Scenario: Reader views a book rating summary
      When I open book "9780441478125"
      Then I see the public rating average
`,
  )
  writeFileSync(
    join(root, 'features/step_definitions/ratings.ts'),
    `declare function When(pattern: string, fn: (...args: any[]) => void): void
declare function Then(pattern: string, fn: (...args: any[]) => void): void

When('I open book {string}', async (_isbn: string) => {})
Then('I see the public rating average', async () => {})
`,
  )
  writeFileSync(
    join(root, '.sourcespec/cache/runtime-edges.json'),
    JSON.stringify({
      version: 1,
      generatedAt: new Date().toISOString(),
      scenarios: [
        {
          feature: 'features/ratings.feature',
          scenario: 'Reader views a book rating summary',
          requests: [{ method: 'GET', path: '/api/books/9780441478125', status: 200 }],
        },
      ],
    }),
  )
}

function writeAdvancedGherkinFixture(root: string) {
  mkdirSync(join(root, 'server'), { recursive: true })
  mkdirSync(join(root, 'features/step_definitions'), { recursive: true })
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'gherkin-fixture', type: 'module' }, null, 2))
  writeFileSync(
    join(root, 'tsconfig.json'),
    JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'NodeNext', moduleResolution: 'NodeNext' } }, null, 2),
  )
  writeFileSync(
    join(root, 'server/shelf.ts'),
    `export function setShelfStatus(status: string) {
  return status.trim().toLowerCase()
}
export function loadMemberSession() {
  return { signedIn: true }
}
`,
  )
  writeFileSync(
    join(root, 'features/shelves.feature'),
    `Feature: Personal Shelves
  Rule: Readers can set valid shelf states
    Background:
      Given a signed-in member

    Scenario Outline: Member moves a book to a shelf state
      When I save shelf page <page> with note:
        """
        Given fake step
        Feature: Not a real feature
        """
      Then the shelf state is recorded

      Examples:
        | page |
        | 42   |
        | 120  |
`,
  )
  writeFileSync(
    join(root, 'features/step_definitions/shelves.ts'),
    `import { loadMemberSession, setShelfStatus } from '../../server/shelf.js'
declare function Given(pattern: string, fn: (...args: any[]) => void): void
declare function When(pattern: string, fn: (...args: any[]) => void): void
declare function Then(pattern: string, fn: (...args: any[]) => void): void

Given('a signed-in member', () => {
  loadMemberSession()
})
When('I save shelf page {int} with note:', (page: number) => {
  setShelfStatus(String(page))
})
Then('the shelf state is recorded', () => {})
`,
  )
}

Given('a full-stack fixture app with Prisma tables, Express endpoints, functions, tests, and Gherkin features', function () {
  writeFullStackFixture(getCtx(this).root)
})

Given('a fixture app with a Scenario Outline, a Rule-scoped Background, and a DocString containing "Given fake step"', function () {
  writeAdvancedGherkinFixture(getCtx(this).root)
})

When('I run sourcespec list', function () {
  const ctx = getCtx(this)
  ctx.lastResult = runCli(['list', '--app', ctx.root, '--no-cache'])
})

When('I run sourcespec list functions', function () {
  const ctx = getCtx(this)
  ctx.lastResult = runCli(['list', 'functions', '--app', ctx.root, '--no-cache'])
})

When('I run sourcespec list with --match {string}', function (query: string) {
  const ctx = getCtx(this)
  ctx.lastResult = runCli(['list', '--app', ctx.root, '--match', query, '--no-cache'])
})

When('I run sourcespec inspect on {string}', function (target: string) {
  const ctx = getCtx(this)
  ctx.lastResult = runCli(['inspect', target, '--app', ctx.root, '--no-cache'])
})

When('I run sourcespec inspect on the outline scenario', function () {
  const ctx = getCtx(this)
  ctx.lastResult = runCli(['inspect', 'Member moves a book to a shelf state', '--app', ctx.root, '--no-cache'])
})

When('I run sourcespec inspect on behavior {string}', function (scenario: string) {
  const ctx = getCtx(this)
  ctx.lastResult = runCli(['inspect', scenario, '--app', ctx.root, '--no-cache'])
})

Then('the list command succeeds', function () {
  const res = getCtx(this).lastResult!
  assert.equal(res.status, 0, res.stderr || res.stdout)
})

Then('the list output includes Behaviors, Tables, and Endpoints sections', function () {
  const out = getCtx(this).lastResult!.stdout
  assert.match(out, /## Behaviors/)
  assert.match(out, /## Tables/)
  assert.match(out, /## Endpoints/)
})

Then('the list output omits the Functions section until requested', function () {
  const out = getCtx(this).lastResult!.stdout
  assert.doesNotMatch(out, /## Functions/)
})

Then('the list output includes application function {string}', function (fnName: string) {
  const out = getCtx(this).lastResult!.stdout
  assert.match(out, new RegExp(`#${fnName}\\b`))
})

Then('the list output matches rating-related behaviors and functions', function () {
  const out = getCtx(this).lastResult!.stdout
  assert.match(out, /Reader views a book rating summary/)
  assert.match(out, /averageRating/)
})

Then('the inspect command succeeds', function () {
  const res = getCtx(this).lastResult!
  assert.equal(res.status, 0, res.stderr || res.stdout)
})

Then('the inspect output attributes the caller to enclosing function {string}', function (fnName: string) {
  const out = getCtx(this).lastResult!.stdout
  assert.match(out, new RegExp(`fn:server/ratings\\.ts#${fnName}`))
})

Then('the inspect output shows REST endpoint {string}', function (ep: string) {
  const out = getCtx(this).lastResult!.stdout
  assert.ok(out.includes(ep), `Expected inspect output to include ${ep}`)
})

Then('the inspect output lists the direct unit test for {string}', function (_fnName: string) {
  const out = getCtx(this).lastResult!.stdout
  assert.match(out, /\[direct, static\] Ratings > normalizes quarter stars/)
})

Then('the inspect output notes that no mapped static caller does not prove code is unused', function () {
  const out = getCtx(this).lastResult!.stdout
  assert.match(out, /does not prove code is unused/i)
})

Then('the inspect output lists reader {string} and endpoint {string}', function (fnName: string, ep: string) {
  const out = getCtx(this).lastResult!.stdout
  assert.match(out, new RegExp(`#${fnName}`))
  assert.ok(out.includes(ep))
})

Then('the inspect output shows downstream function {string} and table {string}', function (fnName: string, table: string) {
  const out = getCtx(this).lastResult!.stdout
  assert.match(out, new RegExp(`#${fnName}`))
  assert.match(out, new RegExp(`table:${table}`))
})

Then('the inspect output shows a Mapped tests section', function () {
  const out = getCtx(this).lastResult!.stdout
  assert.match(out, /## Mapped tests/)
})

Then('the outline step matches the Cucumber expression step definition and reaches the backing function', function () {
  const out = getCtx(this).lastResult!.stdout
  assert.match(out, /server\/shelf\.ts#setShelfStatus/)
})

Then('the Rule-scoped Background step is included', function () {
  const out = getCtx(this).lastResult!.stdout
  assert.match(out, /server\/shelf\.ts#loadMemberSession/)
})

Then('the DocString text {string} is not parsed as a Gherkin step', function (fakeText: string) {
  const ctx = getCtx(this)
  const jsonRes = runCli(['inspect', 'Member moves a book to a shelf state', '--app', ctx.root, '--json', '--no-cache'])
  assert.equal(jsonRes.status, 0, jsonRes.stderr)
  const parsed = JSON.parse(jsonRes.stdout)
  assert.equal(parsed.node.feature, 'Personal Shelves')
  const stepTexts = (parsed.node.steps as { text: string }[]).map((s) => s.text)
  assert.ok(!stepTexts.some((t) => t.includes(fakeText)), `Expected DocString text "${fakeText}" not in parsed steps: ${JSON.stringify(stepTexts)}`)
})

Then('the inspect output links the behavior to {string} via observed-runtime-http', function (ep: string) {
  const out = getCtx(this).lastResult!.stdout
  assert.ok(out.includes(ep))
  assert.match(out, /observed-runtime-http/)
})

Then('the inspect output traces downstream into {string} and table {string}', function (fnName: string, table: string) {
  const out = getCtx(this).lastResult!.stdout
  assert.match(out, new RegExp(`#${fnName}`))
  assert.match(out, new RegExp(`table:${table}`))
})
