import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadOrBuildGraph } from './graph/cache.js'

const DELIVERY_SKILLS = [
  'sspc-change-proposal',
  'sspc-implementation-brief',
  'sspc-behaviors',
  'sspc-change-close',
  'sspc-adr',
]

const WORKFLOW_SKILLS = [
  'sspc-idea-brief',
  'sspc-prd',
  'sspc-explore',
]

const RETIRED_SKILLS = [
  'sspc-functions-catalog',
  'sspc-tests-catalog',
  'sspc-data-model-catalog',
  'sspc-change',
  'sspc-close-change',
]

type PlannedWrite = {
  target: string
  content: Buffer
  kind: 'skill' | 'readme' | 'gitignore'
}

const readmeContent = `# SourceSpec

This repository uses the SourceSpec CLI for deterministic Behavior ↔ Test ↔ Endpoint ↔ Function ↔ Table impact inspection.

The CLI builds and auto-refreshes a local gitignored graph cache at \`.sourcespec/cache/graph.json\`. No generated YAML catalogs are committed.

## CLI commands

\`\`\`bash
# List discovered behaviors, endpoints, tables, functions, and tests
~/.sourcespec/bin/sourcespec list

# Inspect blast radius and traceability for any target
~/.sourcespec/bin/sourcespec inspect <behavior|endpoint|function|table|table.column>
\`\`\`

## Optional runtime bridge for browser BDD

When Playwright/Cucumber tests drive the app over HTTP, record observed \`Scenario → Endpoint\` requests to \`.sourcespec/cache/runtime-edges.json\` during \`npm run bdd\` so \`sourcespec inspect\` traces browser scenarios directly into server endpoints, functions, and tables.
`

const gitignoreContent = `cache/
`

function statIfExists(path: string) {
  return lstatSync(path, { throwIfNoEntry: false })
}

function assertNoSymlinkSegments(baseDir: string, targetDir: string) {
  const baseStat = statIfExists(baseDir)
  if (baseStat && (!baseStat.isDirectory() || baseStat.isSymbolicLink())) {
    throw new Error(`Refusing to write through a non-directory or symlink: ${baseDir}`)
  }
  const rel = relative(baseDir, targetDir)
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
    const dirStat = statIfExists(targetDir)
    if (dirStat && (!dirStat.isDirectory() || dirStat.isSymbolicLink())) {
      throw new Error(`Refusing to write through a non-directory or symlink: ${targetDir}`)
    }
    return
  }
  let current = baseDir
  for (const segment of rel.split(/[/\\]+/).filter(Boolean)) {
    current = join(current, segment)
    const entry = statIfExists(current)
    if (!entry) break
    if (!entry.isDirectory() || entry.isSymbolicLink()) {
      throw new Error(`Refusing to write through a non-directory or symlink: ${current}`)
    }
  }
}

function collectSkillFiles(sourceDir: string, targetDir: string, writes: PlannedWrite[]) {
  for (const entry of readdirSync(sourceDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name === '.DS_Store' || entry.name === '.gitignore') continue
    const source = join(sourceDir, entry.name)
    const target = join(targetDir, entry.name)
    if (entry.isDirectory()) collectSkillFiles(source, target, writes)
    else if (entry.isFile()) writes.push({ target, content: readFileSync(source), kind: 'skill' })
  }
}

function collectFilesInDir(dir: string): string[] {
  const st = statIfExists(dir)
  if (!st || !st.isDirectory() || st.isSymbolicLink()) return []
  const files: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) files.push(...collectFilesInDir(full))
    else if (entry.isFile()) files.push(full)
  }
  return files
}

function pruneEmptyDirs(dir: string, stopAt: string) {
  let current = dir
  while (current !== stopAt && current.startsWith(stopAt)) {
    const st = statIfExists(current)
    if (!st || !st.isDirectory() || st.isSymbolicLink()) break
    if (readdirSync(current).length > 0) break
    rmdirSync(current)
    current = dirname(current)
  }
}

function resolveBundledSkillsRoot(): string {
  const cliRoot = dirname(dirname(fileURLToPath(import.meta.url)))
  const bundled = join(cliRoot, 'assets', 'skills')
  if (existsSync(bundled)) return bundled
  const repoSkills = join(dirname(cliRoot), 'skills')
  if (existsSync(repoSkills)) return repoSkills
  throw new Error('Could not locate bundled SourceSpec skills')
}

function expandHome(inputPath: string): string {
  if (inputPath === '~') return homedir()
  if (inputPath.startsWith('~/')) return join(homedir(), inputPath.slice(2))
  return inputPath
}

function parseInitArgs(argv: string[]) {
  let appPath = process.cwd()
  let skillsDirArg: string | undefined
  let delivery = false
  let workflow = false
  let force = false

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--app') {
      const next = argv[++i]
      if (!next) throw new Error('--app requires a path')
      appPath = next
    } else if (arg === '--skills-dir') {
      const next = argv[++i]
      if (!next) throw new Error('--skills-dir requires a directory path')
      skillsDirArg = next
    } else if (arg === '--delivery' || arg === '--skills') {
      delivery = true
    } else if (arg === '--workflow') {
      workflow = true
    } else if (arg === '--all-skills') {
      delivery = true
      workflow = true
    } else if (arg === '--force') {
      force = true
    } else {
      throw new Error(`Unknown option for init: ${arg}`)
    }
  }

  return { appRoot: resolve(expandHome(appPath)), skillsDirArg, delivery, workflow, force }
}

function parseUpdateArgs(argv: string[]) {
  let appPath = process.cwd()
  let skillsDirArg: string | undefined
  let delivery = false
  let workflow = false

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--app') {
      const next = argv[++i]
      if (!next) throw new Error('--app requires a path')
      appPath = next
    } else if (arg === '--skills-dir') {
      const next = argv[++i]
      if (!next) throw new Error('--skills-dir requires a directory path')
      skillsDirArg = next
    } else if (arg === '--delivery' || arg === '--skills') {
      delivery = true
    } else if (arg === '--workflow') {
      workflow = true
    } else if (arg === '--all-skills') {
      delivery = true
      workflow = true
    } else {
      throw new Error(`Unknown option for update: ${arg}`)
    }
  }

  return { appRoot: resolve(expandHome(appPath)), skillsDirArg, delivery, workflow }
}

function resolveSkillsDir(appRoot: string, skillsDirArg?: string): string {
  if (!skillsDirArg) return join(appRoot, '.agents', 'skills')
  const expanded = expandHome(skillsDirArg)
  return isAbsolute(expanded) ? expanded : resolve(appRoot, expanded)
}

function installSkillPack(
  appRoot: string,
  skillsRoot: string,
  skillsDir: string,
  skillNames: string[],
  options: { overwrite: boolean; cleanRetired: boolean },
) {
  assertNoSymlinkSegments(appRoot, skillsDir)
  const writes: PlannedWrite[] = []
  const expectedTargets = new Set<string>()
  const staleFiles: string[] = []

  for (const name of skillNames) {
    const src = join(skillsRoot, name)
    if (!existsSync(src)) continue
    const dst = join(skillsDir, name)
    assertNoSymlinkSegments(skillsDir, dst)
    const before = writes.length
    collectSkillFiles(src, dst, writes)
    const expectedForSkill = new Set(writes.slice(before).map((w) => w.target))
    for (const t of expectedForSkill) expectedTargets.add(t)
    for (const existing of collectFilesInDir(dst)) {
      if (!expectedForSkill.has(existing)) staleFiles.push(existing)
    }
  }

  if (options.cleanRetired) {
    for (const retired of RETIRED_SKILLS) {
      const dst = join(skillsDir, retired)
      staleFiles.push(...collectFilesInDir(dst))
    }
  }

  let created = 0
  let updated = 0
  let unchanged = 0

  for (const w of writes) {
    const st = statIfExists(w.target)
    if (st && (st.isSymbolicLink() || !st.isFile())) {
      throw new Error(`Refusing to overwrite non-regular file: ${w.target}`)
    }
    if (st) {
      const existing = readFileSync(w.target)
      if (existing.equals(w.content)) {
        unchanged++
        continue
      }
      if (!options.overwrite) {
        throw new Error(`Refusing to overwrite existing skill file without --force: ${w.target}`)
      }
      writeFileSync(w.target, w.content)
      updated++
    } else {
      mkdirSync(dirname(w.target), { recursive: true })
      writeFileSync(w.target, w.content)
      created++
    }
  }

  let removed = 0
  for (const stale of staleFiles) {
    if (expectedTargets.has(stale)) continue
    const st = statIfExists(stale)
    if (st?.isFile() && !st.isSymbolicLink()) {
      unlinkSync(stale)
      pruneEmptyDirs(dirname(stale), skillsDir)
      removed++
    }
  }

  return { created, updated, unchanged, removed }
}

export function runInit(argv: string[]) {
  const { appRoot, skillsDirArg, delivery, workflow, force } = parseInitArgs(argv)
  if (!existsSync(appRoot) || !lstatSync(appRoot).isDirectory()) {
    throw new Error(`Target app directory does not exist: ${appRoot}`)
  }

  const sspcDir = join(appRoot, '.sourcespec')
  assertNoSymlinkSegments(appRoot, sspcDir)
  mkdirSync(join(sspcDir, 'cache'), { recursive: true })

  const gitignorePath = join(sspcDir, '.gitignore')
  const readmePath = join(sspcDir, 'README.md')

  const writes: PlannedWrite[] = [
    { target: gitignorePath, content: Buffer.from(gitignoreContent, 'utf8'), kind: 'gitignore' },
    { target: readmePath, content: Buffer.from(readmeContent, 'utf8'), kind: 'readme' },
  ]

  for (const w of writes) {
    const st = statIfExists(w.target)
    if (!st || force) {
      writeFileSync(w.target, w.content)
    }
  }

  // Warm the local graph cache and report detected stack components
  const { graph } = loadOrBuildGraph(appRoot, { noCache: true, writeCache: true })
  const lines: string[] = [
    `Initialized SourceSpec in ${appRoot}`,
    `  Cache:     .sourcespec/cache/graph.json (gitignored via .sourcespec/.gitignore)`,
    `  Detected:  ${graph.stats.files} TS/JS files | ${graph.stats.tables} tables | ${graph.stats.endpoints} endpoints | ${graph.stats.functions} functions | ${graph.stats.tests} tests | ${graph.stats.behaviors} behaviors`,
  ]

  const selectedSkills: string[] = [
    ...(delivery ? DELIVERY_SKILLS : []),
    ...(workflow ? WORKFLOW_SKILLS : []),
  ]

  if (selectedSkills.length) {
    const skillsRoot = resolveBundledSkillsRoot()
    const skillsDir = resolveSkillsDir(appRoot, skillsDirArg)
    const res = installSkillPack(appRoot, skillsRoot, skillsDir, selectedSkills, {
      overwrite: force,
      cleanRetired: false,
    })
    const packs = [delivery ? 'delivery (5)' : null, workflow ? 'workflow (3)' : null].filter(Boolean).join(' + ')
    lines.push(
      `  Skills:    installed ${packs} into ${relative(appRoot, skillsDir) || skillsDir} (${res.created} created, ${res.updated} updated, ${res.unchanged} unchanged)`,
    )
  } else {
    lines.push('  Skills:    none (CLI-only; pass --delivery and/or --workflow to install optional skills)')
  }

  console.log(lines.join('\n'))
}

export function runUpdate(argv: string[]) {
  const { appRoot, skillsDirArg, delivery, workflow } = parseUpdateArgs(argv)
  if (!existsSync(appRoot) || !lstatSync(appRoot).isDirectory()) {
    throw new Error(`Target app directory does not exist: ${appRoot}`)
  }

  const skillsDir = resolveSkillsDir(appRoot, skillsDirArg)
  const skillsRoot = resolveBundledSkillsRoot()

  // Auto-detect installed packs if no pack flags were passed
  const hasAnyDelivery =
    DELIVERY_SKILLS.some((s) => existsSync(join(skillsDir, s))) ||
    ['sspc-change', 'sspc-close-change', 'sspc-functions-catalog'].some((s) => existsSync(join(skillsDir, s)))
  const hasAnyWorkflow = WORKFLOW_SKILLS.some((s) => existsSync(join(skillsDir, s)))

  const installDelivery = delivery || (!delivery && !workflow && hasAnyDelivery)
  const installWorkflow = workflow || (!delivery && !workflow && hasAnyWorkflow)

  const selectedSkills: string[] = [
    ...(installDelivery ? DELIVERY_SKILLS : []),
    ...(installWorkflow ? WORKFLOW_SKILLS : []),
  ]

  if (!selectedSkills.length) {
    console.log(
      `No SourceSpec skill packs detected in ${relative(appRoot, skillsDir) || skillsDir}. Pass --delivery and/or --workflow to install them.`,
    )
    return
  }

  const res = installSkillPack(appRoot, skillsRoot, skillsDir, selectedSkills, {
    overwrite: true,
    cleanRetired: true,
  })

  const packs = [installDelivery ? 'delivery (5)' : null, installWorkflow ? 'workflow (3)' : null]
    .filter(Boolean)
    .join(' + ')
  console.log(
    `Updated SourceSpec skills (${packs}) in ${relative(appRoot, skillsDir) || skillsDir}: ${res.created} created, ${res.updated} updated, ${res.unchanged} unchanged, ${res.removed} retired/stale removed.`,
  )
}
