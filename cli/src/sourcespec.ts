#!/usr/bin/env node

const [area, action, ...options] = process.argv.slice(2)
const usage =
  'Usage: sourcespec init [--app <path>] [--skills-dir <dir>] [--force]\n' +
  '       sourcespec update [--app <path>] [--skills-dir <dir>]\n' +
  '       sourcespec sspc-functions probe|write|check|locations --app <absolute-app-root> [--force for write]\n' +
  '       sourcespec sspc-functions probe|write|check|locations --project <absolute-config-root> --scope <relative-owned-directory|@root> [--force for write]\n' +
  '       sourcespec sspc-tests write|check --app <absolute-app-root> [--force for write]\n' +
  '       sourcespec sspc-data-models probe|write|check --app <absolute-app-root> --sqlite <absolute-schema-db> [--force for write]\n' +
  '       sourcespec sspc-requirements check --app <absolute-app-root>'

if (area === 'init' || area === 'update') {
  const commandArgs = process.argv.slice(3)
  try {
    const { runInit, runUpdate } = await import('./init.js')
    if (area === 'init') runInit(commandArgs)
    else runUpdate(commandArgs)
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
} else {
  const forceCount = options.filter((option) => option === '--force').length
  const valid = ((area === 'sspc-functions' && ['probe', 'write', 'check', 'locations'].includes(action ?? '')) ||
    (area === 'sspc-tests' && ['write', 'check'].includes(action ?? '')) ||
    (area === 'sspc-data-models' && ['probe', 'write', 'check'].includes(action ?? '')) ||
    (area === 'sspc-requirements' && action === 'check')) &&
    (forceCount === 0 || (forceCount === 1 && action === 'write'))
  if (!valid) {
    console.error(usage)
    process.exitCode = 2
  } else {
    // The adapters validate scope. Normalize --force so it is accepted anywhere after write.
    process.argv.splice(2, process.argv.length - 2, ...options.filter((option) => option !== '--force'),
      ...(forceCount ? ['--force'] : []), `--${action}`)
    try {
      if (area === 'sspc-functions') await import('./functions.js')
      else if (area === 'sspc-tests') await import('./tests.js')
      else if (area === 'sspc-data-models') await import('./data-models.js')
      else await import('./requirements.js')
    } catch (error) {
      console.error(error instanceof Error ? error.message : error)
      process.exitCode = 1
    }
  }
}
