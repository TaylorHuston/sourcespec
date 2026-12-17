import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cacheIgnoreRule, loadOrBuildGraph } from './graph/cache.js'

const SKILL_NAME = 'sourcespec'
const MANAGED_MARKER = /^managed-by:\s*sourcespec\b/m

type PlannedWrite = {
  target: string
  content: Buffer
  kind: 'skill' | 'readme' | 'gitignore'
}

const readmeContent = `# SourceSpec

This repository uses the SourceSpec CLI for deterministic Behavior ↔ Test ↔ Endpoint ↔ Function ↔ Table inspection.

The CLI builds and auto-refreshes a local gitignored graph cache at \`.sourcespec/cache/graph.json\`. No generated YAML catalogs are committed.

## CLI commands

\`\`\`bash
# List discovered behaviors, endpoints, tables, functions, and tests
sourcespec list

# Inspect structure for any behavior, endpoint, function, table, or table.column
sourcespec inspect <target>

# List candidate user-facing Rules to recheck when changing code, endpoints, or schema
sourcespec impact <target>
\`\`\`

## Optional runtime bridge for browser BDD

When Playwright/Cucumber tests drive the app over HTTP, record observed \`Scenario → Endpoint\` requests to \`.sourcespec/cache/runtime-edges.json\` (merging by feature path on targeted runs) so \`sourcespec inspect\` and \`sourcespec impact\` trace browser scenarios directly into server endpoints, functions, and tables.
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

function resolveBundledSkillFile(): string {
  const cliRoot = dirname(dirname(fileURLToPath(import.meta.url)))
  const bundled = join(cliRoot, 'assets', 'skills', SKILL_NAME, 'SKILL.md')
  if (existsSync(bundled)) return bundled
  const repoSkill = join(dirname(cliRoot), 'skills', SKILL_NAME, 'SKILL.md')
  if (existsSync(repoSkill)) return repoSkill
  throw new Error('Could not locate bundled SourceSpec skill (skills/sourcespec/SKILL.md)')
}

function expandHome(inputPath: string): string {
  if (inputPath === '~') return homedir()
  if (inputPath.startsWith('~/')) return join(homedir(), inputPath.slice(2))
  return inputPath
}

function parseInitArgs(argv: string[]) {
  let appPath = process.cwd()
  let skillsDirArg: string | undefined
  let skill = false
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
    } else if (arg === '--skill') {
      skill = true
    } else if (arg === '--force') {
      force = true
    } else {
      throw new Error(`Unknown option for init: ${arg}`)
    }
  }

  return { appRoot: resolve(expandHome(appPath)), skillsDirArg, skill, force }
}

function parseUpdateArgs(argv: string[]) {
  let appPath = process.cwd()
  let skillsDirArg: string | undefined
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
    } else if (arg === '--force') {
      force = true
    } else {
      throw new Error(`Unknown option for update: ${arg}`)
    }
  }

  return { appRoot: resolve(expandHome(appPath)), skillsDirArg, force }
}

function resolveSkillsDir(appRoot: string, skillsDirArg?: string): string {
  if (!skillsDirArg) return join(appRoot, '.agents', 'skills')
  const expanded = expandHome(skillsDirArg)
  return isAbsolute(expanded) ? expanded : resolve(appRoot, expanded)
}

// Keep the installation baseline in the skill itself, including for custom skill directories.
function stampedSkill(source: string): string {
  const digest = createHash('sha256').update(source).digest('hex')
  return `${source}\n<!-- sourcespec-sha256: ${digest} -->\n`
}

function isUnmodifiedSkill(existing: string): boolean {
  const start = existing.lastIndexOf('\n<!-- sourcespec-sha256: ')
  return start >= 0 && stampedSkill(existing.slice(0, start)) === existing
}

function findLegacySspcDirs(skillsDir: string): string[] {
  const st = statIfExists(skillsDir)
  if (!st || !st.isDirectory() || st.isSymbolicLink()) return []
  return readdirSync(skillsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith('sspc-'))
    .map((entry) => entry.name)
    .sort()
}

function writeManagedSkill(
  appRoot: string,
  skillsDir: string,
  options: { allowManagedUpdate: boolean; force: boolean },
): 'created' | 'updated' | 'unchanged' {
  const sourceFile = resolveBundledSkillFile()
  const source = readFileSync(sourceFile, 'utf8')
  const content = stampedSkill(source)
  const targetDir = join(skillsDir, SKILL_NAME)
  const targetFile = join(targetDir, 'SKILL.md')

  assertNoSymlinkSegments(appRoot, skillsDir)
  assertNoSymlinkSegments(skillsDir, targetDir)

  const st = statIfExists(targetFile)
  if (st && (st.isSymbolicLink() || !st.isFile())) {
    throw new Error(`Refusing to overwrite non-regular file: ${targetFile}`)
  }

  if (st) {
    const existing = readFileSync(targetFile, 'utf8')
    if (existing === content) return 'unchanged'
    // An exact copy from before checksums were introduced is safe to stamp.
    if (!options.force && existing !== source) {
      if (!options.allowManagedUpdate) {
        throw new Error(`Refusing to overwrite existing skill file without --force: ${targetFile}`)
      }
      if (!MANAGED_MARKER.test(existing.slice(0, 600))) {
        throw new Error(
          `Refusing to overwrite unmanaged skill file without --force (missing "managed-by: sourcespec"): ${targetFile}`,
        )
      }
      if (!isUnmodifiedSkill(existing)) {
        throw new Error(`Edited or unverifiable skill: ${targetFile}. Review and back up your changes before using --force.`)
      }
    }
    writeFileSync(targetFile, content)
    return 'updated'
  }

  mkdirSync(dirname(targetFile), { recursive: true })
  writeFileSync(targetFile, content)
  return 'created'
}

export function runInit(argv: string[]) {
  const { appRoot, skillsDirArg, skill, force } = parseInitArgs(argv)
  if (!existsSync(appRoot) || !lstatSync(appRoot).isDirectory()) {
    throw new Error(`Target app directory does not exist: ${appRoot}`)
  }

  const sspcDir = join(appRoot, '.sourcespec')
  assertNoSymlinkSegments(appRoot, join(sspcDir, 'cache'))
  mkdirSync(sspcDir, { recursive: true })

  const gitignorePath = join(sspcDir, '.gitignore')
  const readmePath = join(sspcDir, 'README.md')

  const writes: PlannedWrite[] = [
    { target: gitignorePath, content: Buffer.from(cacheIgnoreRule, 'utf8'), kind: 'gitignore' },
    { target: readmePath, content: Buffer.from(readmeContent, 'utf8'), kind: 'readme' },
  ]

  for (const w of writes) {
    const st = statIfExists(w.target)
    if (st && !st.isFile()) throw new Error(`Refusing to overwrite non-regular file: ${w.target}`)
    if (!st || force) writeFileSync(w.target, w.content)
  }

  // Warm the local graph cache and report detected stack components
  const { graph } = loadOrBuildGraph(appRoot, { noCache: true, writeCache: true })
  const lines: string[] = [
    `Initialized SourceSpec in ${appRoot}`,
    `  Cache directory: .sourcespec/cache/ (requires cache/ in .sourcespec/.gitignore)`,
    `  Detected:  ${graph.stats.files} TS/JS files | ${graph.stats.tables} tables | ${graph.stats.endpoints} endpoints | ${graph.stats.functions} functions | ${graph.stats.tests} tests | ${graph.stats.behaviors} behaviors`,
  ]

  if (skill) {
    const skillsDir = resolveSkillsDir(appRoot, skillsDirArg)
    const status = writeManagedSkill(appRoot, skillsDir, { allowManagedUpdate: false, force })
    lines.push(
      `  Skill:     ${SKILL_NAME} (${status}) in ${relative(appRoot, join(skillsDir, SKILL_NAME)) || join(skillsDir, SKILL_NAME)}`,
    )
  } else {
    lines.push('  Skill:     none (CLI-only; pass --skill to install the optional SourceSpec CLI skill)')
  }

  console.log(lines.join('\n'))
}

export function runUpdate(argv: string[]) {
  const { appRoot, skillsDirArg, force } = parseUpdateArgs(argv)
  if (!existsSync(appRoot) || !lstatSync(appRoot).isDirectory()) {
    throw new Error(`Target app directory does not exist: ${appRoot}`)
  }

  const skillsDir = resolveSkillsDir(appRoot, skillsDirArg)
  const targetFile = join(skillsDir, SKILL_NAME, 'SKILL.md')
  const legacyDirs = findLegacySspcDirs(skillsDir)
  const lines: string[] = []

  if (!existsSync(targetFile)) {
    lines.push(
      `No SourceSpec skill installed in ${relative(appRoot, skillsDir) || skillsDir}. Run \`sourcespec init --skill\` to install it.`,
    )
  } else {
    const status = writeManagedSkill(appRoot, skillsDir, { allowManagedUpdate: true, force })
    lines.push(
      `Updated SourceSpec skill (${status}) at ${relative(appRoot, targetFile) || targetFile}.`,
    )
  }

  if (legacyDirs.length) {
    lines.push(
      `Warning: found legacy sspc-* directories in ${relative(appRoot, skillsDir) || skillsDir} (${legacyDirs.join(', ')}). They were left untouched; remove or migrate them to independent sdd-* skills manually.`,
    )
  }

  console.log(lines.join('\n'))
}
