import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { After, Given, Then, When } from '@cucumber/cucumber'

const cli = fileURLToPath(new URL('../../dist/sourcespec.js', import.meta.url))
const bundledSkillPath = fileURLToPath(new URL('../../../skills/sourcespec/SKILL.md', import.meta.url))

interface InitContext {
  custom?: string
  root: string
  lastResult?: ReturnType<typeof runCli>
}

const contexts = new WeakMap<object, InitContext>()

function getCtx(world: object): InitContext {
  let ctx = contexts.get(world)
  if (!ctx) {
    ctx = { root: mkdtempSync(join(tmpdir(), 'sspc-init-bdd-')) }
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

function installedSkill(source: string) {
  return `${source}\n<!-- sourcespec-sha256: ${createHash('sha256').update(source).digest('hex')} -->\n`
}

function seedTsRepo(root: string) {
  mkdirSync(join(root, 'src'), { recursive: true })
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'sample-app', type: 'module' }, null, 2))
  writeFileSync(join(root, 'tsconfig.json'), JSON.stringify({ compilerOptions: { target: 'ES2022' } }, null, 2))
  writeFileSync(join(root, 'src/math.ts'), 'export function add(a: number, b: number) { return a + b }\n')
}

Given('a TypeScript repository with no SourceSpec files', function () {
  seedTsRepo(getCtx(this).root)
})

Given('a repository with an older managed sourcespec skill, an sdd-change skill, and a custom README', function () {
  const { root } = getCtx(this)
  seedTsRepo(root)
  mkdirSync(join(root, '.agents/skills/sourcespec'), { recursive: true })
  writeFileSync(
    join(root, '.agents/skills/sourcespec/SKILL.md'),
    installedSkill('---\nname: sourcespec\nmanaged-by: sourcespec\ndescription: Old version\n---\n\nOld instructions.\n'),
  )
  mkdirSync(join(root, '.agents/skills/sdd-change'), { recursive: true })
  writeFileSync(join(root, '.agents/skills/sdd-change/SKILL.md'), '# My independent SDD skill\n')
  writeFileSync(join(root, 'README.md'), '# My App Readme\n')
})

Given('a repository with a managed sourcespec skill and a legacy {string} directory', function (legacyName: string) {
  const { root } = getCtx(this)
  seedTsRepo(root)
  mkdirSync(join(root, '.agents/skills/sourcespec'), { recursive: true })
  writeFileSync(
    join(root, '.agents/skills/sourcespec/SKILL.md'),
    installedSkill('---\nname: sourcespec\nmanaged-by: sourcespec\ndescription: Old version\n---\n\nOld instructions.\n'),
  )
  mkdirSync(join(root, '.agents/skills', legacyName), { recursive: true })
  writeFileSync(join(root, '.agents/skills', legacyName, 'SKILL.md'), '# Legacy sspc skill\n')
})

Given('a repository with a custom unmarked {string}', function (relPath: string) {
  const { root } = getCtx(this)
  seedTsRepo(root)
  const full = join(root, relPath)
  mkdirSync(join(full, '..'), { recursive: true })
  writeFileSync(full, '# Hand-authored custom sourcespec skill\n')
})

When('I run sourcespec init', function () {
  const ctx = getCtx(this)
  ctx.lastResult = runCli(['init', '--app', ctx.root])
})

When('I run sourcespec init with --skill', function () {
  const ctx = getCtx(this)
  ctx.lastResult = runCli(['init', '--app', ctx.root, '--skill'])
})

When('I run sourcespec init with --skill and --skills-dir {string}', function (dir: string) {
  const ctx = getCtx(this)
  ctx.lastResult = runCli(['init', '--app', ctx.root, '--skill', '--skills-dir', dir])
})

When('I run sourcespec init with {string}', function (flag: string) {
  const ctx = getCtx(this)
  ctx.lastResult = runCli(['init', '--app', ctx.root, flag])
})

When('I run sourcespec update', function () {
  const ctx = getCtx(this)
  ctx.lastResult = runCli(['update', '--app', ctx.root])
})

When('I run sourcespec update with --force', function () {
  const ctx = getCtx(this)
  ctx.lastResult = runCli(['update', '--app', ctx.root, '--force'])
})

Then('the command succeeds', function () {
  const res = getCtx(this).lastResult!
  assert.equal(res.status, 0, res.stderr || res.stdout)
})

Then('{string} ignores {string}', function (relPath: string, entry: string) {
  const content = readFileSync(join(getCtx(this).root, relPath), 'utf8')
  assert.ok(content.includes(entry), `Expected ${relPath} to contain ${entry}`)
})

Then('{string} exists', function (relPath: string) {
  assert.equal(existsSync(join(getCtx(this).root, relPath)), true, `Expected ${relPath} to exist`)
})

Then('{string} documents list, inspect, and impact', function (relPath: string) {
  const content = readFileSync(join(getCtx(this).root, relPath), 'utf8')
  assert.match(content, /sourcespec list/)
  assert.match(content, /sourcespec inspect/)
  assert.match(content, /sourcespec impact/)
})

Then('no skills directory is created in {string}', function (relDir: string) {
  assert.equal(existsSync(join(getCtx(this).root, relDir)), false)
})

Then('{string} exists with managed-by sourcespec metadata', function (relPath: string) {
  const full = join(getCtx(this).root, relPath)
  assert.equal(existsSync(full), true, `Expected ${relPath} to exist`)
  const content = readFileSync(full, 'utf8')
  assert.match(content, /managed-by:\s*sourcespec/)
  assert.match(content, /sourcespec impact/)
})

Then('no sspc-* or sdd-* skill directories were installed by SourceSpec', function () {
  const skillsDir = join(getCtx(this).root, '.agents/skills')
  const entries = readdirSync(skillsDir)
  assert.deepEqual(entries, ['sourcespec'])
})

Then('the command fails with an unknown option error', function () {
  const res = getCtx(this).lastResult!
  assert.notEqual(res.status, 0)
  assert.match(res.stderr + res.stdout, /Unknown option/i)
})

Then('{string} is updated to the latest bundled skill', function (relPath: string) {
  const actual = readFileSync(join(getCtx(this).root, relPath), 'utf8')
  const expected = readFileSync(bundledSkillPath, 'utf8')
  assert.equal(actual, installedSkill(expected))
})

Then('{string} is unchanged', function (relPath: string) {
  const actual = readFileSync(join(getCtx(this).root, relPath), 'utf8')
  if (relPath.endsWith('sdd-change/SKILL.md')) assert.equal(actual, '# My independent SDD skill\n')
  else assert.equal(actual, '# My App Readme\n')
})

Then('the output warns about legacy sspc-* directories', function () {
  const out = getCtx(this).lastResult!.stdout
  assert.match(out, /Warning:.*legacy.*sspc-behaviors/i)
})

Then('{string} still exists untouched', function (relPath: string) {
  const actual = readFileSync(join(getCtx(this).root, relPath), 'utf8')
  assert.equal(actual, '# Legacy sspc skill\n')
})

Then('the command fails refusing to overwrite an unmanaged skill file', function () {
  const res = getCtx(this).lastResult!
  assert.notEqual(res.status, 0)
  assert.match(res.stderr + res.stdout, /managed-by:\s*sourcespec|--force/i)
})

Then('{string} still contains the custom content', function (relPath: string) {
  const actual = readFileSync(join(getCtx(this).root, relPath), 'utf8')
  assert.equal(actual, '# Hand-authored custom sourcespec skill\n')
})

Then('the output notes that no sourcespec skill is installed', function () {
  const out = getCtx(this).lastResult!.stdout
  assert.match(out, /No SourceSpec skill installed|--skill/i)
})

const skillPath = '.agents/skills/sourcespec/SKILL.md'

Given('a repository with an unverified managed skill', function () {
  const ctx = getCtx(this)
  mkdirSync(join(ctx.root, '.agents/skills/sourcespec'), { recursive: true })
  ctx.custom = '---\nname: sourcespec\nmanaged-by: sourcespec\n---\nPrivate instructions\n'
  writeFileSync(join(ctx.root, skillPath), ctx.custom)
})

When('I customize the installed skill without removing its management marker', function () {
  const ctx = getCtx(this)
  const file = join(ctx.root, skillPath)
  ctx.custom = readFileSync(file, 'utf8').replace('# SourceSpec CLI', '# Local instructions')
  writeFileSync(file, ctx.custom)
})

Then('the update refuses to replace the customized skill', function () {
  const ctx = getCtx(this)
  assert.notEqual(ctx.lastResult!.status, 0)
  assert.match(ctx.lastResult!.stderr, /--force/)
  assert.equal(readFileSync(join(ctx.root, skillPath), 'utf8'), ctx.custom)
})

When('I query the repository using the default cache', function () {
  const ctx = getCtx(this)
  ctx.lastResult = runCli(['list', '--app', ctx.root])
})

When('I query the repository without caching', function () {
  const ctx = getCtx(this)
  ctx.lastResult = runCli(['list', '--app', ctx.root, '--no-cache'])
})

Then('no project README or agent skill was installed', function () {
  const { root } = getCtx(this)
  assert.ok(!existsSync(join(root, '.sourcespec/README.md')))
  assert.ok(!existsSync(join(root, '.agents')))
})

Then('the repository has no SourceSpec directory', function () {
  assert.ok(!existsSync(join(getCtx(this).root, '.sourcespec')))
})

Given('a TypeScript repository with a custom SourceSpec ignore file', function () {
  const { root } = getCtx(this)
  seedTsRepo(root)
  mkdirSync(join(root, '.sourcespec'))
  writeFileSync(join(root, '.sourcespec/.gitignore'), 'personal/\n')
})

Then('the original ignore file is intact and no graph was written', function () {
  const { root } = getCtx(this)
  assert.equal(readFileSync(join(root, '.sourcespec/.gitignore'), 'utf8'), 'personal/\n')
  assert.ok(!existsSync(join(root, '.sourcespec/cache/graph.json')))
})
