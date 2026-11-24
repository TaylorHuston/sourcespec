import './dom-setup.ts'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Readable } from 'node:stream'
import { After, Before, World, setWorldConstructor } from '@cucumber/cucumber'
import { cleanup, render, screen, type RenderResult } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { createElement } from 'react'
import { createAuthHandler } from '../../server/auth-api.ts'
import { createTodoHandler } from '../../server/todo-api.ts'
import { openTodoStore } from '../../server/todo-store.ts'
import App from '../../src/App.tsx'

type Store = ReturnType<typeof openTodoStore>

export class TodoWorld extends World {
  store!: Store
  tempDir: string | null = null
  cookies = new Map<string, string>()
  failNextCreate = false
  failNextRemove = false
  mounted: RenderResult | null = null
  user!: UserEvent
  private originalFetch: typeof globalThis.fetch | null = null

  openMemoryStore(): void {
    this.store?.close()
    this.store = openTodoStore(':memory:')
  }

  seedLegacyDatabase(tasks: string[]): void {
    this.store?.close()
    this.cleanupTempDir()
    this.tempDir = mkdtempSync(join(tmpdir(), 'example-todo-bdd-'))
    const dbPath = join(this.tempDir, 'todos.sqlite')
    const rawDb = new DatabaseSync(dbPath)
    rawDb.exec(`
      CREATE TABLE todos (
        id TEXT PRIMARY KEY,
        text TEXT NOT NULL,
        completed INTEGER NOT NULL DEFAULT 0
      );
    `)
    const insert = rawDb.prepare('INSERT INTO todos (id, text, completed) VALUES (?, ?, 0)')
    tasks.forEach((text, index) => {
      insert.run(`legacy-${index + 1}`, text)
    })
    rawDb.close()
    this.store = openTodoStore(dbPath)
  }

  ensureUser(username: string, password: string, tasks: string[] = [], completed = false): void {
    const existing = this.store.authenticate(username, password)
    const user = existing ?? this.store.register(username, password)
    assert.ok(user, `Failed to ensure user ${username}`)
    for (const text of tasks) {
      const created = this.store.createTodo(user.id, text)
      if (completed) {
        this.store.setTodoCompleted(user.id, created.id, true)
      }
    }
  }

  async signInDirectly(username: string, tasks: string[] = [], completed = false): Promise<void> {
    const user = this.store.register(username, 'secret-pass') ?? this.store.authenticate(username, 'secret-pass')
    assert.ok(user, `Failed to prepare signed-in user ${username}`)
    for (const text of tasks) {
      const created = this.store.createTodo(user.id, text)
      if (completed) {
        this.store.setTodoCompleted(user.id, created.id, true)
      }
    }
    const token = this.store.createSession(user.id)
    this.cookies.set('ss_session', token)
    await this.mountApp()
  }

  openPersistentStore(): void {
    this.store.close()
    this.tempDir = mkdtempSync(join(tmpdir(), 'example-todo-bdd-'))
    this.store = openTodoStore(join(this.tempDir, 'todos.sqlite'))
  }

  async reopenPersistentStore(): Promise<void> {
    assert.ok(this.tempDir)
    this.store.close()
    this.store = openTodoStore(join(this.tempDir, 'todos.sqlite'))
    await this.mountApp()
  }

  async mountApp(): Promise<void> {
    if (this.mounted) {
      this.mounted.unmount()
      this.mounted = null
    }
    cleanup()
    this.mounted = render(createElement(App))
    for (let attempt = 0; attempt < 80; attempt += 1) {
      const signOut = screen.queryByRole('button', { name: 'Sign out' })
      const signInHeading = screen.queryByRole('heading', { level: 2 })
      const isLoading = screen.queryByText('Loading…') !== null
      if ((signOut !== null || signInHeading !== null) && !isLoading) {
        return
      }
      await new Promise((resolve) => setTimeout(resolve, 25))
    }
    throw new Error('App did not settle after mount')
  }

  async dispatchApi(input: string | URL | Request, init?: RequestInit): Promise<Response> {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    const parsed = new URL(rawUrl, 'http://localhost')
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()

    if (parsed.pathname === '/api/todos' && method === 'POST' && this.failNextCreate) {
      this.failNextCreate = false
      return new Response(JSON.stringify({ error: 'Simulated save failure' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    if (parsed.pathname.startsWith('/api/todos/') && method === 'DELETE' && this.failNextRemove) {
      this.failNextRemove = false
      return new Response(JSON.stringify({ error: 'Simulated removal failure' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    const bodyText = typeof init?.body === 'string' ? init.body : ''
    const requestHeaders: Record<string, string> = { host: 'localhost' }
    if (init?.headers) {
      new Headers(init.headers).forEach((value, key) => {
        requestHeaders[key.toLowerCase()] = value
      })
    }
    if (init?.credentials !== 'omit' && this.cookies.size > 0) {
      requestHeaders.cookie = [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ')
    }

    const stripPrefix = parsed.pathname.startsWith('/api/auth')
      ? '/api/auth'
      : parsed.pathname.startsWith('/api/todos')
        ? '/api/todos'
        : ''
    const handler = parsed.pathname.startsWith('/api/auth')
      ? createAuthHandler(this.store)
      : createTodoHandler(this.store)
    const handlerPath = (parsed.pathname.slice(stripPrefix.length) || '/') + parsed.search

    const incoming = Readable.from(bodyText ? [Buffer.from(bodyText)] : []) as unknown as IncomingMessage
    incoming.url = handlerPath
    incoming.method = method
    incoming.headers = requestHeaders
    ;(incoming as { socket: object }).socket = {}

    let statusCode = 200
    const responseHeaders = new Headers()
    const chunks: Buffer[] = []
    let ended = false
    let resolveDone!: () => void
    const done = new Promise<void>((resolve) => {
      resolveDone = resolve
    })

    const serverResponse = {
      setHeader(name: string, value: string | string[]) {
        if (Array.isArray(value)) {
          responseHeaders.delete(name)
          value.forEach((item) => responseHeaders.append(name, item))
        } else {
          responseHeaders.set(name, value)
        }
      },
      getHeader(name: string) {
        return responseHeaders.get(name) ?? undefined
      },
      writeHead(code: number, headers?: Record<string, string | string[]>) {
        statusCode = code
        if (headers) {
          for (const [k, v] of Object.entries(headers)) {
            this.setHeader(k, v)
          }
        }
      },
      end(chunk?: string | Buffer) {
        if (chunk !== undefined) {
          chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk)
        }
        if (!ended) {
          ended = true
          resolveDone()
        }
      },
    } as unknown as ServerResponse

    await handler(incoming, serverResponse)
    await done

    const setCookie = responseHeaders.get('set-cookie')
    if (setCookie) {
      const [pair] = setCookie.split(';')
      const eq = pair.indexOf('=')
      if (eq !== -1) {
        const cookieName = pair.slice(0, eq).trim()
        const cookieVal = pair.slice(eq + 1).trim()
        if (setCookie.includes('Max-Age=0') || cookieVal === '') {
          this.cookies.delete(cookieName)
        } else {
          this.cookies.set(cookieName, cookieVal)
        }
      }
    }

    const payload = Buffer.concat(chunks)
    const responseBody = statusCode === 204 || statusCode === 304 ? null : payload
    return new Response(responseBody, { status: statusCode, headers: responseHeaders })
  }

  installFetch(): void {
    if (!this.originalFetch) {
      this.originalFetch = globalThis.fetch
    }
    globalThis.fetch = (input: string | URL | Request, init?: RequestInit) => this.dispatchApi(input, init)
  }

  cleanupTempDir(): void {
    if (this.tempDir) {
      rmSync(this.tempDir, { recursive: true, force: true })
      this.tempDir = null
    }
  }

  teardown(): void {
    if (this.mounted) {
      this.mounted.unmount()
      this.mounted = null
    }
    cleanup()
    if (this.originalFetch) {
      globalThis.fetch = this.originalFetch
      this.originalFetch = null
    }
    this.store?.close()
    this.cleanupTempDir()
  }
}

setWorldConstructor(TodoWorld)

Before(function (this: TodoWorld) {
  document.body.innerHTML = ''
  this.cookies.clear()
  this.failNextCreate = false
  this.failNextRemove = false
  this.user = userEvent.setup({ document })
  this.openMemoryStore()
  this.installFetch()
})

After(function (this: TodoWorld) {
  this.teardown()
})
