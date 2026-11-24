import assert from 'node:assert/strict'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { DataTable, Given, Then, When } from '@cucumber/cucumber'
import { screen, waitFor } from '@testing-library/react'
import type { TodoWorld } from '../support/world.ts'

function tableRows(table: DataTable): string[] {
  return table.raw().map(([cell]) => cell)
}

async function submitAuthForm(world: TodoWorld, register: boolean, username: string, password: string): Promise<void> {
  if (!world.mounted) {
    await world.mountApp()
  }
  const heading = screen.getByRole('heading', { level: 2 }).textContent
  if (register && heading !== 'Create account') {
    await world.user.click(screen.getByRole('button', { name: 'New here? Create an account' }))
  } else if (!register && heading !== 'Sign in') {
    await world.user.click(screen.getByRole('button', { name: 'Already have an account? Sign in' }))
  }

  const usernameInput = screen.getByLabelText('Username')
  const passwordInput = screen.getByLabelText('Password')
  await world.user.clear(usernameInput)
  await world.user.type(usernameInput, username)
  await world.user.clear(passwordInput)
  await world.user.type(passwordInput, password)
  await world.user.click(screen.getByRole('button', { name: register ? 'Create account' : 'Sign in' }))
}

Given('I am signed out', async function (this: TodoWorld) {
  this.cookies.clear()
  await this.mountApp()
})

Given('I am signed in as {string}', async function (this: TodoWorld, username: string) {
  await this.signInDirectly(username)
})

Given('I am signed in as {string} with tasks:', async function (this: TodoWorld, username: string, table: DataTable) {
  await this.signInDirectly(username, tableRows(table), false)
})

Given('I am signed in as {string} with completed tasks:', async function (this: TodoWorld, username: string, table: DataTable) {
  await this.signInDirectly(username, tableRows(table), true)
})

Given('an existing database has unassigned legacy tasks:', function (this: TodoWorld, table: DataTable) {
  this.seedLegacyDatabase(tableRows(table))
})

Given('an account exists for username {string} with password {string}', function (this: TodoWorld, username: string, password: string) {
  this.ensureUser(username, password)
})

Given('an account exists for username {string} with password {string} with tasks:', function (this: TodoWorld, username: string, password: string, table: DataTable) {
  this.ensureUser(username, password, tableRows(table))
})

When('I create an account with username {string} and password {string}', async function (this: TodoWorld, username: string, password: string) {
  await submitAuthForm(this, true, username, password)
})

When('I try to create an account with username {string} and password {string}', async function (this: TodoWorld, username: string, password: string) {
  await submitAuthForm(this, true, username, password)
})

When('I sign in with username {string} and password {string}', async function (this: TodoWorld, username: string, password: string) {
  await submitAuthForm(this, false, username, password)
})

When('I try to sign in with username {string} and password {string}', async function (this: TodoWorld, username: string, password: string) {
  await submitAuthForm(this, false, username, password)
})

const endedSessions = new WeakMap<TodoWorld, string>()

When('I sign out', async function (this: TodoWorld) {
  const current = this.cookies.get('ss_session')
  assert.ok(current)
  endedSessions.set(this, current)
  await worldSignOut(this)
})

async function worldSignOut(world: TodoWorld): Promise<void> {
  await world.user.click(screen.getByRole('button', { name: 'Sign out' }))
}

Then('I see that I am signed in as {string}', async function (this: TodoWorld, username: string) {
  await waitFor(() => {
    assert.ok(screen.getByText(`Tasks for ${username} are saved in a local SQLite database.`))
    assert.ok(screen.getByRole('button', { name: 'Sign out' }))
  })
})

Then('I remain signed out', async function (this: TodoWorld) {
  await waitFor(() => {
    assert.ok(screen.getByRole('heading', { level: 2, name: /Sign in|Create account/ }))
    assert.equal(screen.queryByLabelText('New task'), null)
  })
})

Then('I see the authentication error {string}', async function (this: TodoWorld, message: string) {
  await waitFor(() => {
    assert.equal(screen.getByRole('alert').textContent, message)
  })
})

Then('I do not see the task list', function (this: TodoWorld) {
  assert.equal(screen.queryByLabelText('New task'), null)
  assert.equal(screen.queryByRole('list'), null)
})

Then('unauthenticated task requests are rejected', async function (this: TodoWorld) {
  const response = await this.dispatchApi('/api/todos', { method: 'GET', credentials: 'omit' })
  assert.equal(response.status, 401)
})

Given('I am signed out using persistent storage', async function (this: TodoWorld) {
  this.openPersistentStore()
  await this.mountApp()
})

Then('the account password is not stored in plaintext', function (this: TodoWorld) {
  assert.ok(this.tempDir)
  const db = new DatabaseSync(join(this.tempDir, 'todos.sqlite'), { readOnly: true })
  try {
    const row = db.prepare('SELECT password_hash FROM users WHERE username = ?').get('taylor')
    assert.ok(typeof row?.password_hash === 'string' && row.password_hash.length > 0)
    assert.notEqual(row.password_hash, 'secret-pass')
  } finally {
    db.close()
  }
})

const invalidRegistrations = new WeakMap<TodoWorld, Response>()

When('I request account creation with invalid credentials', async function (this: TodoWorld) {
  const response = await this.dispatchApi('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'bad user', password: 'short' }),
  })
  invalidRegistrations.set(this, response)
})

Then('the registration request is refused without a session', async function (this: TodoWorld) {
  const response = invalidRegistrations.get(this)
  assert.equal(response?.status, 400)
  assert.equal(response.headers.get('Set-Cookie'), null)
  assert.deepEqual(await (await this.dispatchApi('/api/auth/session')).json(), { user: null })
  assert.ok(this.tempDir)
  const db = new DatabaseSync(join(this.tempDir, 'todos.sqlite'), { readOnly: true })
  try {
    assert.equal(db.prepare('SELECT count(*) AS total FROM users').get()?.total, 0)
  } finally {
    db.close()
  }
})

Then('the ended session can no longer access tasks', async function (this: TodoWorld) {
  const ended = endedSessions.get(this)
  assert.ok(ended)
  assert.equal(this.cookies.has('ss_session'), false)
  const response = await this.dispatchApi('/api/todos', {
    credentials: 'omit',
    headers: { Cookie: `ss_session=${ended}` },
  })
  assert.equal(response.status, 401)
})
