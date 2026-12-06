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
    assert.match(first.stdout, /9 skills in \.agents\/skills/)
    assert.equal(first.stderr, '')
    assert.ok(existsSync(join(app, '.sourcespec/README.md')))
    assert.ok(existsSync(join(app, '.agents/skills/sspc-change/SKILL.md')))
    assert.ok(existsSync(join(app, '.agents/skills/sspc-change/assets/change-template.md')))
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
