import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

type PlannedWrite = {
  target: string
  content: Buffer
  kind: 'skill' | 'readme'
}

const readmeContent = `# SourceSpec

This repository uses SourceSpec for current-state catalogs, behavioral specifications, and planned change records.

## Locations

- Current-state behavioral specs: \`features/*.feature\` (or \`.sourcespec/requirements/*.yaml\`)
- Generated catalogs: \`.sourcespec/catalogs/\` (\`functions-catalog.yaml\`, \`tests-catalog.yaml\`, \`data-model-catalog.yaml\`)
- Authored data-model maps: \`.sourcespec/data-models/\`
- Behavioral Change proposals: \`docs/changes/<YYYY-MM-DD-short-slug>/change.md\` (with optional sibling \`implementation-brief.md\`; archived to \`docs/changes/archive/<YYYY-MM-DD-short-slug>/\` when closed)
- Architecture Decision Records: \`docs/adrs/<date-slug>.md\`

## CLI commands

Shared schemas live in \`~/.sourcespec/schema/\` and are not copied into this repository.

\`\`\`bash
~/.sourcespec/bin/sourcespec sspc-functions probe --app "$(pwd)"
~/.sourcespec/bin/sourcespec sspc-functions write --app "$(pwd)"
~/.sourcespec/bin/sourcespec sspc-functions check --app "$(pwd)"
~/.sourcespec/bin/sourcespec sspc-tests write --app "$(pwd)"
~/.sourcespec/bin/sourcespec sspc-tests check --app "$(pwd)"
~/.sourcespec/bin/sourcespec sspc-data-models probe --app "$(pwd)" --sqlite /path/to/schema.sqlite
~/.sourcespec/bin/sourcespec sspc-requirements check --app "$(pwd)"
\`\`\`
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

function collectStaleSkillFiles(skillDir: string, expectedTargets: Set<string>, stale: string[]) {
  const dirStat = statIfExists(skillDir)
  if (!dirStat) return
  if (!dirStat.isDirectory() || dirStat.isSymbolicLink()) {
    throw new Error(`Refusing to update through a non-directory or symlink: ${skillDir}`)
  }
  for (const entry of readdirSync(skillDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const target = join(skillDir, entry.name)
    const entryStat = statIfExists(target)
    if (!entryStat || entryStat.isSymbolicLink()) {
      throw new Error(`Refusing to update through a symlink: ${target}`)
    }
    if (entryStat.isDirectory()) {
      collectStaleSkillFiles(target, expectedTargets, stale)
    } else if (entryStat.isFile()) {
      if (!expectedTargets.has(target)) stale.push(target)
    } else {
      throw new Error(`Refusing to inspect non-file entry: ${target}`)
    }
  }
}

function pruneEmptyDirs(directory: string, stopAt: string) {
  let current = directory
  while (current !== stopAt && current.startsWith(stopAt)) {
    if (readdirSync(current).length > 0) break
    rmdirSync(current)
    current = dirname(current)
  }
}

function loadBundledSkills() {
  const cliRoot = dirname(dirname(fileURLToPath(import.meta.url)))
  const bundledSkillsDir = join(cliRoot, 'assets/skills')
  const bundledStat = statIfExists(bundledSkillsDir)
  if (!bundledStat?.isDirectory()) {
    throw new Error(`Bundled skills not found at ${bundledSkillsDir}. Rebuild or reinstall @sourcespec/cli.`)
  }
  const skillNames = readdirSync(bundledSkillsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith('sspc-'))
    .map((entry) => entry.name)
    .sort()
  if (skillNames.length === 0) {
    throw new Error(`No SourceSpec skills found in ${bundledSkillsDir}.`)
  }
  return { bundledSkillsDir, skillNames }
}

function formatSkillsLabel(appRoot: string, skillsTargetRoot: string) {
  const displaySkillsDir = relative(appRoot, skillsTargetRoot)
  return displaySkillsDir && !displaySkillsDir.startsWith('..') && !isAbsolute(displaySkillsDir)
    ? displaySkillsDir
    : skillsTargetRoot
}

function warnIfSchemasMissing() {
  const installedSchema = join(homedir(), '.sourcespec/schema/functions.yaml')
  if (!existsSync(installedSchema)) {
    console.warn(
      `Note: shared schemas were not found at ${dirname(installedSchema)}. ` +
      `Run install-local.mjs from the SourceSpec checkout before running catalog checks.`,
    )
  }
}

function parseInitArgs(argv: string[], command: 'init' | 'update' = 'init') {
  let appArg: string | undefined
  let skillsDirArg: string | undefined
  let force = false
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--force' && command === 'init') {
      if (force) throw new Error('Duplicate --force flag')
      force = true
    } else if (arg === '--app') {
      const value = argv[index + 1]
      if (!value || value.startsWith('--') || appArg !== undefined) {
        throw new Error('Expected a single path after --app')
      }
      appArg = value
      index += 1
    } else if (arg === '--skills-dir') {
      const value = argv[index + 1]
      if (!value || value.startsWith('--') || skillsDirArg !== undefined) {
        throw new Error('Expected a single path after --skills-dir')
      }
      skillsDirArg = value
      index += 1
    } else {
      throw new Error(`Unknown option for ${command}: ${arg}`)
    }
  }
  return { appArg, skillsDirArg, force }
}

export function runInit(argv = process.argv.slice(2)) {
  const { appArg, skillsDirArg, force } = parseInitArgs(argv, 'init')
  const appRoot = resolve(appArg ?? process.cwd())
  const appStat = statIfExists(appRoot)
  if (!appStat || !appStat.isDirectory() || appStat.isSymbolicLink()) {
    throw new Error(`App root must be an existing non-symlink directory: ${appRoot}`)
  }

  const { bundledSkillsDir, skillNames } = loadBundledSkills()
  const skillsTargetRoot = skillsDirArg
    ? (isAbsolute(skillsDirArg) ? resolve(skillsDirArg) : resolve(appRoot, skillsDirArg))
    : join(appRoot, '.agents/skills')
  const sourcespecDir = join(appRoot, '.sourcespec')
  const readmeTarget = join(sourcespecDir, 'README.md')

  const writes: PlannedWrite[] = [
    { target: readmeTarget, content: Buffer.from(readmeContent, 'utf8'), kind: 'readme' },
  ]
  for (const name of skillNames) {
    collectSkillFiles(join(bundledSkillsDir, name), join(skillsTargetRoot, name), writes)
  }

  assertNoSymlinkSegments(appRoot, sourcespecDir)
  assertNoSymlinkSegments(appRoot, skillsTargetRoot)

  const conflicts: string[] = []
  const actions: Array<{ write: PlannedWrite; action: 'create' | 'update' | 'unchanged' }> = []
  for (const write of writes) {
    assertNoSymlinkSegments(write.kind === 'readme' ? sourcespecDir : skillsTargetRoot, dirname(write.target))
    const entry = statIfExists(write.target)
    if (!entry) {
      actions.push({ write, action: 'create' })
    } else if (!entry.isFile() || entry.isSymbolicLink()) {
      throw new Error(`Refusing to overwrite non-file or symlink: ${write.target}`)
    } else if (readFileSync(write.target).equals(write.content)) {
      actions.push({ write, action: 'unchanged' })
    } else if (force) {
      actions.push({ write, action: 'update' })
    } else {
      conflicts.push(write.target)
    }
  }

  if (conflicts.length > 0) {
    throw new Error(
      `Refusing to overwrite modified SourceSpec files without --force:\n  ${conflicts.join('\n  ')}`,
    )
  }

  mkdirSync(sourcespecDir, { recursive: true })
  mkdirSync(skillsTargetRoot, { recursive: true })
  let created = 0
  let updated = 0
  let unchanged = 0
  for (const { write, action } of actions) {
    if (action === 'unchanged') {
      unchanged += 1
      continue
    }
    mkdirSync(dirname(write.target), { recursive: true })
    writeFileSync(write.target, write.content)
    if (action === 'create') created += 1
    else updated += 1
  }

  const skillsLabel = formatSkillsLabel(appRoot, skillsTargetRoot)
  console.log(
    `Initialized SourceSpec in ${appRoot}: ${skillNames.length} skills in ${skillsLabel} ` +
    `(${created} created, ${updated} updated, ${unchanged} unchanged).`,
  )
  warnIfSchemasMissing()
}

export function runUpdate(argv = process.argv.slice(2)) {
  const { appArg, skillsDirArg } = parseInitArgs(argv, 'update')
  const appRoot = resolve(appArg ?? process.cwd())
  const appStat = statIfExists(appRoot)
  if (!appStat || !appStat.isDirectory() || appStat.isSymbolicLink()) {
    throw new Error(`App root must be an existing non-symlink directory: ${appRoot}`)
  }

  const { bundledSkillsDir, skillNames } = loadBundledSkills()
  const skillsTargetRoot = skillsDirArg
    ? (isAbsolute(skillsDirArg) ? resolve(skillsDirArg) : resolve(appRoot, skillsDirArg))
    : join(appRoot, '.agents/skills')
  const sourcespecDir = join(appRoot, '.sourcespec')
  const skillsLabel = formatSkillsLabel(appRoot, skillsTargetRoot)

  assertNoSymlinkSegments(appRoot, sourcespecDir)
  assertNoSymlinkSegments(appRoot, skillsTargetRoot)

  const hasSourcespecDir = Boolean(statIfExists(sourcespecDir)?.isDirectory())
  const hasAnyInstalledSkill = Boolean(statIfExists(skillsTargetRoot)?.isDirectory()) &&
    readdirSync(skillsTargetRoot, { withFileTypes: true })
      .some((entry) => entry.isDirectory() && entry.name.startsWith('sspc-'))
  if (!hasSourcespecDir && !hasAnyInstalledSkill) {
    throw new Error(
      `SourceSpec is not initialized in ${appRoot} (neither .sourcespec nor SourceSpec skills in ${skillsLabel} were found). Run \`sourcespec init\` first.`,
    )
  }

  const writes: PlannedWrite[] = []
  for (const name of skillNames) {
    collectSkillFiles(join(bundledSkillsDir, name), join(skillsTargetRoot, name), writes)
  }
  const expectedTargets = new Set(writes.map((write) => write.target))

  const actions: Array<{ write: PlannedWrite; action: 'create' | 'update' | 'unchanged' }> = []
  for (const write of writes) {
    assertNoSymlinkSegments(skillsTargetRoot, dirname(write.target))
    const entry = statIfExists(write.target)
    if (!entry) {
      actions.push({ write, action: 'create' })
    } else if (!entry.isFile() || entry.isSymbolicLink()) {
      throw new Error(`Refusing to overwrite non-file or symlink: ${write.target}`)
    } else if (readFileSync(write.target).equals(write.content)) {
      actions.push({ write, action: 'unchanged' })
    } else {
      actions.push({ write, action: 'update' })
    }
  }

  const staleFiles: string[] = []
  for (const name of skillNames) {
    collectStaleSkillFiles(join(skillsTargetRoot, name), expectedTargets, staleFiles)
  }

  mkdirSync(skillsTargetRoot, { recursive: true })
  let created = 0
  let updated = 0
  let unchanged = 0
  for (const { write, action } of actions) {
    if (action === 'unchanged') {
      unchanged += 1
      continue
    }
    mkdirSync(dirname(write.target), { recursive: true })
    writeFileSync(write.target, write.content)
    if (action === 'create') created += 1
    else updated += 1
  }

  for (const stale of staleFiles) {
    unlinkSync(stale)
    pruneEmptyDirs(dirname(stale), skillsTargetRoot)
  }

  console.log(
    `Updated SourceSpec skills in ${appRoot}: ${skillNames.length} skills in ${skillsLabel} ` +
    `(${created} created, ${updated} updated, ${staleFiles.length} removed, ${unchanged} unchanged).`,
  )
  warnIfSchemasMissing()
}
