import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const siteRoot = new URL('../../site/', import.meta.url)

async function readSite() {
  const [html, script, styles] = await Promise.all([
    readFile(new URL('index.html', siteRoot), 'utf8'),
    readFile(new URL('site.js', siteRoot), 'utf8'),
    readFile(new URL('styles.css', siteRoot), 'utf8'),
  ])
  return { html, script, styles }
}

test('public guide leads with a real example and setup, then covers all commands and provenance tags', async () => {
  const { html } = await readSite()
  const guideSections = ['example', 'implementation', 'problem', 'model', 'commands', 'provenance', 'resources']
  const positions = guideSections.map((id) => html.indexOf(`id="${id}"`))

  assert.ok(positions.every((position) => position >= 0))
  assert.deepEqual(positions, [...positions].sort((left, right) => left - right))
  assert.match(html, /sourcespec inspect Book\.pageCount/)
  assert.match(html, /sourcespec impact ReadSession\.status/)
  assert.match(html, /--no-cache/)
  assert.match(html, /--scope/)

  for (const cmd of ['sourcespec list', 'sourcespec inspect', 'sourcespec impact', 'sourcespec init', 'sourcespec update']) {
    assert.ok(html.includes(cmd), `Expected site/index.html to mention ${cmd}`)
  }

  for (const tag of ['[gherkin-match]', '[static-http]', '[observed-runtime-http]', '[static]']) {
    assert.ok(html.includes(tag), `Expected site/index.html to document provenance tag ${tag}`)
  }

  assert.match(html, /\.sourcespec\/cache\/graph\.json/)
  assert.match(html, /\.sourcespec\/cache\/runtime-edges\.json/)
  assert.match(html, /sourcespec init --skill/)
  assert.match(html, /--all/)

  // Ensure retired legacy CLI commands and internal spike labels are absent
  assert.doesNotMatch(html, /sspc-functions|sspc-tests|sspc-data-models|sspc-requirements|~\/\.sourcespec\/schema/)
  assert.doesNotMatch(html, /\bv3\b/i)
  assert.doesNotMatch(html, /`[^`]+`/)
})

test('public guide has unique fragment targets, valid anchors, and matching site.js navigation targets', async () => {
  const { html, script } = await readSite()
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1])
  const fragments = [...html.matchAll(/\shref="#([^"]+)"/g)].map((match) => match[1])
  const duplicateIds = ids.filter((id, index) => ids.indexOf(id) !== index)

  assert.deepEqual(duplicateIds, [])
  assert.ok(fragments.length > 0)
  assert.deepEqual(
    [...new Set(fragments.filter((fragment) => !ids.includes(fragment)))],
    [],
  )

  const navBlockMatch = script.match(/const navigationTarget = \{([\s\S]*?)\};/)
  assert.ok(navBlockMatch, 'Expected site.js to define navigationTarget')
  const navTargets = [...navBlockMatch[1].matchAll(/^\s*(\w+):\s*"(\w+)"/gm)]
  assert.ok(navTargets.length > 0)

  for (const [, sectionId, navTarget] of navTargets) {
    assert.ok(ids.includes(sectionId), `Missing section id="${sectionId}" referenced by site.js`)
    assert.ok(ids.includes(navTarget), `Missing nav target id="${navTarget}" referenced by site.js`)
  }
})

test('public guide preserves clipboard fallback feedback and reduced-motion accessibility', async () => {
  const { html, script, styles } = await readSite()

  const install = html.match(/class="commandBlock"[\s\S]*?<pre><code>([\s\S]*?)<\/code>/)
  assert.ok(install)
  assert.equal(install[1], [
    'git clone https://github.com/TaylorHuston/sourcespec.git',
    'cd sourcespec',
    'pnpm --dir cli install --frozen-lockfile',
    'node cli/scripts/install-local.mjs',
  ].join('\n'))
  assert.match(html, /id="copy-command"/)
  assert.match(script, /writeText\(commandText\.textContent\.trim\(\)\)/)
  assert.match(script, /label\.textContent = "Copied"/)
  assert.match(script, /label\.textContent = "Selected"/)
  assert.match(script, /label\.textContent = "Copy failed"/)
  assert.match(styles, /@media\s*\(prefers-reduced-motion:\s*reduce\)/)
})
