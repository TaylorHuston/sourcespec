import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { After, Given, Then, When, World, setWorldConstructor } from '@cucumber/cucumber'
import YAML from 'yaml'
import { schemaEnv } from '../schema-fixture.js'

const cli = fileURLToPath(new URL('../../dist/sourcespec.js', import.meta.url))
const reviewed = 'Reviewed fixture entry.'
const definitions = {
  function: ['export function original() { return 1 }', 'export function added() { return 2 }'],
  test: ["import { test } from 'node:test'\ntest('original', () => {})", "test('added', () => {})"],
}
type Kind = keyof typeof definitions
type Entry = { id: string; description?: string; sourceScope?: string; kind?: string }

class CatalogWorld extends World {
  readonly root = mkdtempSync(join(tmpdir(), 'sspc-refresh-bdd-'))
  kind!: Kind
  source!: string
  catalog!: string
  original!: Entry
  before!: Buffer
  afterCheck?: Buffer
  results: ReturnType<CatalogWorld['run']>[] = []
  reference?: { path: string; before: Buffer }

  run(action: 'write' | 'check', force = false) {
    return spawnSync(process.execPath, [
      cli, `sspc-${this.kind}s`, action, '--app', this.root, ...(force ? ['--force'] : []),
    ], { env: schemaEnv, encoding: 'utf8', timeout: 10_000 })
  }

  entries(): Entry[] {
    return YAML.parse(readFileSync(this.catalog, 'utf8'))[`${this.kind}s`]
  }

  setup(kind: Kind, text = definitions[kind][0]) {
    this.kind = kind
    this.source = join(this.root, kind === 'function' ? 'index.ts' : 'catalog.test.ts')
    this.catalog = join(this.root, '.sourcespec/catalogs', `${kind}s-catalog.yaml`)
    writeFileSync(join(this.root, 'package.json'), '{"private":true}')
    writeFileSync(join(this.root, 'tsconfig.json'), '{"compilerOptions":{"target":"ES2022"}}')
    writeFileSync(this.source, text + '\n')
    const result = this.run('write')
    assert.equal(result.status, 0, result.stderr)
    const entries = this.entries()
    assert.equal(entries.length, 1)
    this.original = entries[0]
    this.original.description = reviewed
    if (kind === 'function') this.original.sourceScope = 'tooling'
    else this.original.kind = 'integration'
    writeFileSync(this.catalog, YAML.stringify({ [`${kind}s`]: entries }))
    this.before = readFileSync(this.catalog)
  }

  editAndRun(text: string, action: 'write' | 'check and write', force = false) {
    writeFileSync(this.source, text + '\n')
    if (action === 'check and write') {
      const check = this.run('check')
      this.afterCheck = readFileSync(this.catalog)
      this.results = [check, this.run('write')]
    } else {
      this.results = [this.run('write', force)]
    }
  }

  replacement() {
    return (this.kind === 'test' ? "import { test } from 'node:test'\n" : '') + definitions[this.kind][1]
  }
}
setWorldConstructor(CatalogWorld)
After(function (this: CatalogWorld) { rmSync(this.root, { recursive: true, force: true }) })

Given(/^a reviewed (function|test) catalog$/, function (this: CatalogWorld, kind: Kind) {
  this.setup(kind)
})
Given('a reviewed function catalog for a position-identified callback', function (this: CatalogWorld) {
  this.setup('function', 'void (() => 1)')
  assert.match(this.original.id, /@utf16:/)
})
Given(/^a reviewed (function|test) catalog with an authored reference to its entry$/, function (this: CatalogWorld, kind: Kind) {
  this.setup(kind)
  const dir = join(this.root, '.sourcespec/requirements')
  mkdirSync(dir)
  const path = join(dir, 'fixture.yaml')
  const links = kind === 'function'
    ? { implementedBy: [{ function: this.original.id, role: 'Reviewed implementation.' }] }
    : { verifiedBy: [{ test: this.original.id, checks: 'Reviewed verification.' }] }
  writeFileSync(path, YAML.stringify({
    id: 'fixture', name: 'Fixture requirement', requirement: 'The app SHALL retain a reviewed reference.',
    scenarios: [{ id: 'preserve', name: 'Preserve the reference', given: ['A reference exists.'],
      when: ['A catalog is refreshed.'], then: ['The reference is unchanged.'], ...links }],
  }))
  this.reference = { path, before: readFileSync(path) }
})

When('I add a definition and refresh the catalog normally', function (this: CatalogWorld) {
  this.editAndRun(definitions[this.kind].join('\n'), 'write')
})
When('I remove its reviewed definition and try to check and refresh the catalog', function (this: CatalogWorld) {
  this.editAndRun(this.replacement(), 'check and write')
})
When('I shift that callback without changing its body and try to check and refresh the catalog', function (this: CatalogWorld) {
  this.editAndRun('// Shift the position.\n' + readFileSync(this.source, 'utf8'), 'check and write')
})
When('I replace the reviewed definition and explicitly force a refresh', function (this: CatalogWorld) {
  this.editAndRun(this.replacement(), 'write', true)
})
When('I introduce an ambiguous test declaration and explicitly force a refresh', function (this: CatalogWorld) {
  this.editAndRun(definitions.test[0] + "\ntest('original', () => {})", 'write', true)
})

Then('the refresh succeeds and keeps the previous identity and reviewed annotations', function (this: CatalogWorld) {
  const [result] = this.results
  assert.equal(result.status, 0, result.stderr)
  const entries = this.entries()
  assert.equal(entries.length, 2)
  assert.deepEqual(entries.find(entry => entry.id === this.original.id), this.original)
})
Then('both commands report the unmatched prior identity and leave the catalog unchanged', function (this: CatalogWorld) {
  assert.equal(this.results.length, 2)
  for (const result of this.results) {
    assert.equal(result.status, 1, result.stderr)
    assert.match(result.stderr, /Unmatched prior (?:test )?IDs/)
    assert.ok(result.stderr.includes(this.original.id), result.stderr)
  }
  assert.deepEqual(this.afterCheck, this.before)
  assert.deepEqual(readFileSync(this.catalog), this.before)
})
Then('the refresh replaces the catalog and warns that reviewed data is lost', function (this: CatalogWorld) {
  const [result] = this.results
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stderr, /previous IDs and curated metadata will be lost/)
  const entries = this.entries()
  assert.equal(entries.length, 1)
  assert.match(entries[0].id, /#added$/)
  assert.notEqual(entries[0].id, this.original.id)
  assert.notEqual(entries[0].description, reviewed)
  assert.notEqual(entries[0][this.kind === 'function' ? 'sourceScope' : 'kind'], this.original[this.kind === 'function' ? 'sourceScope' : 'kind'])
})
Then('the authored reference is unchanged', function (this: CatalogWorld) {
  assert.ok(this.reference)
  assert.deepEqual(readFileSync(this.reference.path), this.reference.before)
})
Then('the command reports the ambiguity and leaves the catalog unchanged', function (this: CatalogWorld) {
  const [result] = this.results
  assert.equal(result.status, 1, result.stderr)
  assert.match(result.stderr, /Ambiguous test identity/)
  assert.deepEqual(readFileSync(this.catalog), this.before)
})
