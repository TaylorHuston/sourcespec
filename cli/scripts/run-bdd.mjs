import { loadConfiguration, runCucumber } from '@cucumber/cucumber/api'

const featureArgs = process.argv.slice(2).filter((arg) => !arg.startsWith('-'))
const environment = { env: {} } // Do not publish fixture reports.
const { runConfiguration } = await loadConfiguration({
  file: false,
  provided: {
    paths: featureArgs.length ? featureArgs : ['features/**/*.feature'],
    import: ['test/bdd/*.steps.ts'],
    format: ['progress'],
    strict: true,
  },
}, environment)

let scenarios = 0
let finished = 0
let nonPassing = false
const { success } = await runCucumber(runConfiguration, environment, (message) => {
  if (message.pickle) {
    scenarios++
    nonPassing ||= message.pickle.steps.length === 0
  }
  if (message.testCaseFinished) finished++
  if (message.testStepFinished) nonPassing ||= message.testStepFinished.testStepResult.status !== 'PASSED'
})
if (!success || !scenarios || finished !== scenarios || nonPassing) {
  console.error(`BDD requires a nonempty, fully passing suite (${finished}/${scenarios} scenarios finished).`)
  process.exitCode = 1
}
