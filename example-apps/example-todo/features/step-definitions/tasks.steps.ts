import assert from 'node:assert/strict'
import { DataTable, Given, Then, When } from '@cucumber/cucumber'
import { screen, waitFor } from '@testing-library/react'
import type { TodoWorld } from '../support/world.ts'

Given('the next task save will fail', function (this: TodoWorld) {
  this.failNextCreate = true
})

Given('the next task removal will fail', function (this: TodoWorld) {
  this.failNextRemove = true
})

When('I add a task {string}', async function (this: TodoWorld, text: string) {
  const input = screen.getByLabelText('New task')
  await this.user.clear(input)
  await this.user.type(input, text)
  await this.user.click(screen.getByRole('button', { name: 'Add task' }))
})

When('I enter a blank task {string}', async function (this: TodoWorld, inputKind: string) {
  const input = screen.getByLabelText('New task')
  await this.user.clear(input)
  if (inputKind === 'whitespace only') await this.user.type(input, '   ')
  else assert.equal(inputKind, 'empty')
})

When('I reload the app', async function (this: TodoWorld) {
  await this.mountApp()
})

When('I toggle the task {string}', async function (this: TodoWorld, text: string) {
  await this.user.click(screen.getByRole('checkbox', { name: text }))
})

When('I remove the task {string}', async function (this: TodoWorld, text: string) {
  await this.user.click(screen.getByRole('button', { name: `Remove ${text}` }))
})

Then('I see an empty task list', async function (this: TodoWorld) {
  await waitFor(() => {
    assert.ok(screen.getByText('No tasks yet. Add one above.'))
  })
})

Then('I see the tasks:', async function (this: TodoWorld, table: DataTable) {
  const expected = table.raw().map(([cell]) => cell)
  await waitFor(() => {
    for (const text of expected) {
      assert.ok(screen.getByRole('checkbox', { name: text }), `Expected task "${text}" to be visible`)
    }
  })
})

Then('I do not see the task {string}', async function (this: TodoWorld, text: string) {
  await waitFor(() => {
    assert.equal(screen.queryByRole('checkbox', { name: text }), null)
  })
})

Then('I see the status {string}', async function (this: TodoWorld, text: string) {
  await waitFor(() => {
    assert.equal(screen.getByRole('status').textContent, text)
  })
})

Then('adding the task is prevented', function (this: TodoWorld) {
  const addButton = screen.getByRole('button', { name: 'Add task' }) as HTMLButtonElement
  assert.equal(addButton.disabled, true)
})

Then('I see the task error {string}', async function (this: TodoWorld, message: string) {
  await waitFor(() => {
    assert.equal(screen.getByRole('alert').textContent, message)
  })
})

Then('the new task draft still contains {string}', function (this: TodoWorld, text: string) {
  const input = screen.getByLabelText('New task') as HTMLInputElement
  assert.equal(input.value, text)
})

Then('the task {string} is completed', async function (this: TodoWorld, text: string) {
  await waitFor(() => {
    const checkbox = screen.getByRole('checkbox', { name: text }) as HTMLInputElement
    assert.equal(checkbox.checked, true)
  })
})

Given('I am signed in as {string} using persistent storage', async function (this: TodoWorld, username: string) {
  this.openPersistentStore()
  await this.signInDirectly(username)
})

When('I restart the local service and reopen the app', async function (this: TodoWorld) {
  await this.reopenPersistentStore()
})

Then('the task {string} is active', async function (this: TodoWorld, text: string) {
  await waitFor(() => {
    const checkbox = screen.getByRole('checkbox', { name: text }) as HTMLInputElement
    assert.equal(checkbox.checked, false)
  })
})
