import { copyFileSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const assets = join(here, '../assets')
mkdirSync(assets, { recursive: true })
for (const name of ['functions', 'tests']) rmSync(join(assets, `${name}.schema.yaml`), { force: true })
for (const name of ['data-model-catalog', 'data-models', 'functions', 'operations', 'requirements', 'tests']) {
  copyFileSync(join(here, `../../schema/${name}.yaml`), join(assets, `${name}.yaml`))
}

function copyTree(sourceDir, targetDir) {
  mkdirSync(targetDir, { recursive: true })
  for (const entry of readdirSync(sourceDir, { withFileTypes: true })) {
    if (entry.name === '.DS_Store' || entry.name === '.gitignore') continue
    const source = join(sourceDir, entry.name)
    const target = join(targetDir, entry.name)
    if (entry.isDirectory()) copyTree(source, target)
    else if (entry.isFile()) copyFileSync(source, target)
  }
}

const skillsSource = join(here, '../../skills')
const skillsTarget = join(assets, 'skills')
rmSync(skillsTarget, { recursive: true, force: true })
mkdirSync(skillsTarget, { recursive: true })
for (const entry of readdirSync(skillsSource, { withFileTypes: true })) {
  if (entry.isDirectory() && entry.name.startsWith('sspc-')) {
    copyTree(join(skillsSource, entry.name), join(skillsTarget, entry.name))
  }
}
