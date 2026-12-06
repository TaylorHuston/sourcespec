import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const cliRoot = dirname(fileURLToPath(new URL('../package.json', import.meta.url)))
const cliEntry = join(cliRoot, 'dist/sourcespec.js')
const run = (args, cwd, home) => spawnSync(process.execPath, [cliEntry, ...args], {
  cwd,
  env: { ...process.env, HOME: home },
  encoding: 'utf8',
})

test('sourcespec init installs bundled skills and .sourcespec README idempotently without app-local schemas', () => {
  const root = mkdtempSync(join(tmpdir(), 'sourcespec-init-test-'))
  try {
    const home = join(root, 'home')
    const app = join(root, 'app')
    mkdirSync(join(home, '.sourcespec/schema'), { recursive: true })
    writeFileSync(join(home, '.sourcespec/schema/functions.yaml'), 'title: Functions\n')
    mkdirSync(app, { recursive: true })

    // Default cwd initialization
    const first = run(['init'], app, home)
    assert.equal(first.status, 0, first.stderr)
    assert.match(first.stdout, /11 skills in \.agents\/skills/)
    assert.equal(first.stderr, '')
    assert.ok(existsSync(join(app, '.sourcespec/README.md')))
    assert.ok(existsSync(join(app, '.agents/skills/sspc-behaviors/SKILL.md')))
    assert.ok(existsSync(join(app, '.agents/skills/sspc-change/SKILL.md')))
    assert.ok(existsSync(join(app, '.agents/skills/sspc-change/assets/change-template.md')))
    assert.match(readFileSync(join(app, '.agents/skills/sspc-change/assets/change-template.md'), 'utf8'), /^status: draft$/m)
    assert.ok(existsSync(join(app, '.agents/skills/sspc-close-change/SKILL.md')))
    assert.ok(existsSync(join(app, '.agents/skills/sspc-functions-catalog/SKILL.md')))
    assert.equal(existsSync(join(app, '.sourcespec/schema')), false, 'init must never copy schemas into an app')

    // Idempotent second run
    const second = run(['init', '--app', app], tmpdir(), home)
    assert.equal(second.status, 0, second.stderr)
    assert.match(second.stdout, /0 created, 0 updated/)

    // Modified file is refused without --force, leaving other files untouched
    const skillPath = join(app, '.agents/skills/sspc-adr/SKILL.md')
    const originalSkill = readFileSync(skillPath, 'utf8')
    writeFileSync(skillPath, originalSkill + '\n<!-- local edit -->\n')
    const refused = run(['init', '--app', app], tmpdir(), home)
    assert.notEqual(refused.status, 0)
    assert.match(refused.stderr, /Refusing to overwrite modified SourceSpec files without --force/)
    assert.match(readFileSync(skillPath, 'utf8'), /local edit/)

    // --force restores the bundled file
    const forced = run(['init', '--app', app, '--force'], tmpdir(), home)
    assert.equal(forced.status, 0, forced.stderr)
    assert.match(forced.stdout, /0 created, 1 updated/)
    assert.equal(readFileSync(skillPath, 'utf8'), originalSkill)

    // Custom --skills-dir and warning when ~/.sourcespec/schema is absent
    const otherApp = join(root, 'other-app')
    const emptyHome = join(root, 'empty-home')
    mkdirSync(otherApp, { recursive: true })
    mkdirSync(emptyHome, { recursive: true })
    const custom = run(['init', '--app', otherApp, '--skills-dir', '.claude/skills'], tmpdir(), emptyHome)
    assert.equal(custom.status, 0, custom.stderr)
    assert.ok(existsSync(join(otherApp, '.claude/skills/sspc-prd/assets/prd-template.md')))
    assert.match(custom.stderr, /shared schemas were not found/)

    // Symlinked skills target is refused
    const symlinkApp = join(root, 'symlink-app')
    const outside = join(root, 'outside')
    mkdirSync(join(symlinkApp, '.agents'), { recursive: true })
    mkdirSync(outside, { recursive: true })
    symlinkSync(outside, join(symlinkApp, '.agents/skills'))
    const blocked = run(['init', '--app', symlinkApp], tmpdir(), home)
    assert.notEqual(blocked.status, 0)
    assert.match(blocked.stderr, /Refusing to write through a non-directory or symlink/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('sourcespec update refreshes bundled skills, prunes stale skill files, and preserves README and custom skills', () => {
  const root = mkdtempSync(join(tmpdir(), 'sourcespec-update-test-'))
  try {
    const home = join(root, 'home')
    const uninitialized = join(root, 'uninitialized')
    const app = join(root, 'app')
    mkdirSync(join(home, '.sourcespec/schema'), { recursive: true })
    writeFileSync(join(home, '.sourcespec/schema/functions.yaml'), 'title: Functions\n')
    mkdirSync(uninitialized, { recursive: true })
    mkdirSync(app, { recursive: true })

    // Uninitialized app is rejected
    const missing = run(['update', '--app', uninitialized], tmpdir(), home)
    assert.notEqual(missing.status, 0)
    assert.match(missing.stderr, /not initialized/)

    // Initialize first
    const initResult = run(['init', '--app', app], tmpdir(), home)
    assert.equal(initResult.status, 0, initResult.stderr)

    // Customize README and add a non-SourceSpec skill (both must be preserved)
    const readmePath = join(app, '.sourcespec/README.md')
    const customReadme = readFileSync(readmePath, 'utf8') + '\nCustom project convention.\n'
    writeFileSync(readmePath, customReadme)
    const customSkill = join(app, '.agents/skills/my-custom-skill/SKILL.md')
    mkdirSync(dirname(customSkill), { recursive: true })
    writeFileSync(customSkill, '# Custom skill\n')

    // Modify one skill, delete another, and add a stale file inside a managed skill
    const adrSkill = join(app, '.agents/skills/sspc-adr/SKILL.md')
    const originalAdr = readFileSync(adrSkill, 'utf8')
    writeFileSync(adrSkill, '# Outdated ADR skill\n')
    const prdDir = join(app, '.agents/skills/sspc-prd')
    rmSync(prdDir, { recursive: true, force: true })
    const staleFile = join(app, '.agents/skills/sspc-change/assets/obsolete/old.md')
    mkdirSync(dirname(staleFile), { recursive: true })
    writeFileSync(staleFile, 'old\n')

    const updated = run(['update'], app, home)
    assert.equal(updated.status, 0, updated.stderr)
    assert.match(updated.stdout, /Updated SourceSpec skills/)
    assert.match(updated.stdout, /2 created, 1 updated, 1 removed/)
    assert.equal(readFileSync(adrSkill, 'utf8'), originalAdr)
    assert.ok(existsSync(join(prdDir, 'SKILL.md')))
    assert.ok(existsSync(join(prdDir, 'assets/prd-template.md')))
    assert.equal(existsSync(staleFile), false)
    assert.equal(existsSync(dirname(staleFile)), false)
    assert.equal(readFileSync(readmePath, 'utf8'), customReadme)
    assert.equal(readFileSync(customSkill, 'utf8'), '# Custom skill\n')

    // --force is rejected on update
    const badFlag = run(['update', '--app', app, '--force'], tmpdir(), home)
    assert.notEqual(badFlag.status, 0)
    assert.match(badFlag.stderr, /Unknown option for update: --force/)

    // Symlink inside managed skill dir is refused
    const outsideFile = join(root, 'outside.md')
    writeFileSync(outsideFile, 'outside\n')
    symlinkSync(outsideFile, join(app, '.agents/skills/sspc-adr/link.md'))
    const symlinkBlocked = run(['update', '--app', app], tmpdir(), home)
    assert.notEqual(symlinkBlocked.status, 0)
    assert.match(symlinkBlocked.stderr, /Refusing to update through a symlink/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
