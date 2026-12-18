/**
 * ChatDeepSeek → DeepSeek Harness bridge (Host half).
 *
 * Starts a small loopback-only HTTP server with three routes:
 *   GET  /chatdeepseek-bridge/status
 *   POST /chatdeepseek-bridge/handoff
 *   POST /chatdeepseek-bridge/activate
 *
 * The companion Chrome extension on chat.deepseek.com sends the chosen text and
 * proves access with the shared token. The plugin submits that text to one
 * existing Session chosen by `config.sessionId` — it never creates, renames,
 * or reconfigures a Session. The Session runs in the normal DSH UI with its
 * ordinary tools.
 */

import { createHash, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

export const name = 'chatdeepseek-bridge'

/** Services this plugin needs in the composed profile. */
export const inject = ['sessionController', 'workspaceRegistry']

export const VERSION = '1.4.0'
const BASE = '/chatdeepseek-bridge'
const AGENT_APP_NAME = 'DeepSeek Harness'
const AGENT_BUNDLE_ID = 'com.deepseek.dsh'
const execFileAsync = promisify(execFile)
const TOKEN_HEADER = 'x-dsh-bridge-token'
const CORS_ALLOWED_HEADERS = ['content-type', TOKEN_HEADER]
const MAX_BODY_BYTES_LIMIT = 10_000_000
export const IDEMPOTENCY_TTL_MS = 10 * 60 * 1000
const IDEMPOTENCY_MAX_ENTRIES = 256
const ORIGIN_PATTERN = /^chrome-extension:\/\/[a-p]{32}$/
const CLIENT_REQUEST_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ROUTES = new Map([
  [`${BASE}/status`, { method: 'GET' }],
  [`${BASE}/handoff`, { method: 'POST' }],
  [`${BASE}/activate`, { method: 'POST' }],
])

function describeError(error) {
  if (error === null || error === undefined) return 'unknown error'
  if (typeof error === 'string') return error
  const message = typeof error.message === 'string' && error.message ? error.message : undefined
  return message ?? String(error)
}

function commandDetail(error) {
  const stderr = typeof error?.stderr === 'string' ? error.stderr.trim() : ''
  return stderr || describeError(error)
}

async function activateAgentWindow() {
  if (process.platform === 'darwin') {
    // Opening the running app by bundle id brings its existing window forward
    // without starting another DSH instance or needing Accessibility access.
    await execFileAsync('/usr/bin/open', ['-b', AGENT_BUNDLE_ID], { timeout: 8000 })
    return
  }
  if (process.platform === 'win32') {
    const script = "$ws = New-Object -ComObject WScript.Shell; if (-not $ws.AppActivate('DeepSeek Harness')) { exit 1 }"
    await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      timeout: 8000,
      windowsHide: true,
    })
    return
  }
  if (process.platform === 'linux') {
    await execFileAsync('wmctrl', ['-a', AGENT_APP_NAME], { timeout: 8000 })
    return
  }
  throw new Error(`platform ${process.platform} is not supported`)
}

function tokenByteLength(token) {
  return Buffer.byteLength(token, 'utf8')
}

/** Token validation is shared by startup and by the tests. */
export function normalizeConfig(rawConfig = {}) {
  const token = typeof rawConfig?.token === 'string' ? rawConfig.token.trim() : ''
  if (tokenByteLength(token) < 32) {
    throw new Error('chatdeepseek-bridge: config.token must be at least 32 bytes (64 hex characters)')
  }
  // The expected format makes it hard to accidentally use a short password:
  // 64+ lowercase/uppercase hex characters, with enough variety to reject trivially repeated values.
  if (!/^[0-9a-f]{64,}$/i.test(token) || new Set(token.toLowerCase()).size < 10) {
    throw new Error('chatdeepseek-bridge: config.token must be random 64+ hex characters (at least 10 distinct digits)')
  }

  const sessionId = typeof rawConfig?.sessionId === 'string' ? rawConfig.sessionId.trim() : ''
  if (!sessionId) {
    throw new Error('chatdeepseek-bridge: config.sessionId is required')
  }

  const port = rawConfig?.port === undefined ? 52723 : rawConfig.port
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('chatdeepseek-bridge: config.port must be an integer from 1 to 65535')
  }

  const maxBodyBytes = rawConfig?.maxBodyBytes === undefined ? 1000000 : rawConfig.maxBodyBytes
  if (!Number.isInteger(maxBodyBytes) || maxBodyBytes < 1 || maxBodyBytes > MAX_BODY_BYTES_LIMIT) {
    throw new Error(`chatdeepseek-bridge: config.maxBodyBytes must be an integer from 1 to ${MAX_BODY_BYTES_LIMIT}`)
  }

  const rawOrigins = rawConfig?.allowedOrigins ?? []
  if (!Array.isArray(rawOrigins)) {
    throw new Error('chatdeepseek-bridge: config.allowedOrigins must be an array of chrome-extension origins')
  }
  const allowedOrigins = []
  for (const origin of rawOrigins) {
    if (typeof origin !== 'string' || !ORIGIN_PATTERN.test(origin)) {
      throw new Error('chatdeepseek-bridge: config.allowedOrigins accepts only chrome-extension://<32-character-id> origins')
    }
    if (!allowedOrigins.includes(origin)) allowedOrigins.push(origin)
  }

  return { token, sessionId, maxBodyBytes, port, allowedOrigins }
}

function normalizeClientRequestId(value) {
  if (typeof value !== 'string') return null
  const candidate = value.trim().toLowerCase()
  return CLIENT_REQUEST_ID_PATTERN.test(candidate) ? candidate : null
}

function authFingerprint(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

export function createBridge(rawConfig, deps = {}) {
  const config = normalizeConfig(rawConfig)
  const {
    sessionController,
    workspaceRegistry,
    logger = null,
    activateWindow = activateAgentWindow,
  } = deps
  if (!sessionController) throw new Error('chatdeepseek-bridge: sessionController service is required')
  if (!workspaceRegistry) throw new Error('chatdeepseek-bridge: workspaceRegistry service is required')

  const expected = Buffer.from(config.token, 'utf8')
  const allowedOrigins = new Set(config.allowedOrigins)
  const allowedHosts = new Set([
    `127.0.0.1:${config.port}`,
    `localhost:${config.port}`,
  ])
  if (config.port === 80) {
    allowedHosts.add('127.0.0.1')
    allowedHosts.add('localhost')
  }
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || undefined
  const listenerState = { listening: false, listenError: null }
  /** @type {Map<string, { fingerprint: string, state: 'pending' | 'accepted', expiresAt: number | null, promise: Promise<{ status: number, body: object }> | null }>} */
  const idempotency = new Map()
  let startPromise = null

  function isLoopback(req) {
    const address = req.socket && req.socket.remoteAddress ? req.socket.remoteAddress : ''
    return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
  }

  function isAllowedHost(req) {
    const host = req.headers.host
    return typeof host === 'string' && allowedHosts.has(host.toLowerCase())
  }

  function authorized(req) {
    const raw = req.headers[TOKEN_HEADER]
    if (typeof raw !== 'string') return false
    const candidate = Buffer.from(raw, 'utf8')
    return candidate.length === expected.length && timingSafeEqual(candidate, expected)
  }

  function corsHeaders(origin) {
    if (origin === null) return {}
    return {
      'access-control-allow-origin': origin,
      vary: 'Origin',
    }
  }

  function send(res, status, body, origin = null) {
    if (res.headersSent) {
      res.end()
      return
    }
    const payload = Buffer.from(JSON.stringify(body), 'utf8')
    res.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...corsHeaders(origin),
      'content-length': String(payload.length),
    })
    res.end(payload)
  }

  function bad(status, code, message, extra = {}) {
    const error = new Error(message)
    error.status = status
    error.code = code
    error.extra = extra
    return error
  }

  async function readJson(req) {
    const declared = Number(req.headers['content-length'])
    if (Number.isFinite(declared) && declared > config.maxBodyBytes) {
      throw bad(413, 'body-too-large', 'Тело запроса больше допустимого размера.')
    }
    const chunks = []
    let size = 0
    for await (const chunk of req) {
      size += chunk.length
      if (size > config.maxBodyBytes) throw bad(413, 'body-too-large', 'Тело запроса больше допустимого размера.')
      chunks.push(chunk)
    }
    const raw = Buffer.concat(chunks).toString('utf8')
    if (!raw.trim()) throw bad(400, 'empty-body', 'Пустое тело запроса.')
    try {
      const value = JSON.parse(raw)
      if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error('JSON object expected')
      }
      return value
    } catch {
      throw bad(400, 'invalid-json', 'Тело запроса должно быть JSON-объектом.')
    }
  }

  function titleOf(session) {
    const projected = session?.projections?.values?.title
    if (typeof projected === 'string' && projected.trim()) return projected.trim()
    if (typeof session?.title === 'string' && session.title.trim()) return session.title.trim()
    return null
  }

  async function findTargetSession() {
    const list = await sessionController.list({}, AbortSignal.timeout(5000))
    if (!list || !Array.isArray(list.items)) throw new Error('sessionController.list returned no items array')
    return list.items.find(item => item.sessionId === config.sessionId) ?? null
  }

  function isArchivedSession() {
    return workspaceRegistry.archivedSessionIds.includes(config.sessionId)
  }

  function pruneIdempotency(now = Date.now()) {
    for (const [id, entry] of idempotency) {
      if (entry.state === 'accepted' && entry.expiresAt !== null && entry.expiresAt <= now) {
        idempotency.delete(id)
      }
    }
  }

  function deliveryState(clientRequestId) {
    pruneIdempotency()
    const entry = idempotency.get(clientRequestId)
    if (!entry) return { clientRequestId, state: 'unknown' }
    return { clientRequestId, state: entry.state }
  }

  async function buildStatus(clientRequestId = undefined) {
    let session = null
    let archived = false
    let sessionError = null
    try {
      session = await findTargetSession()
      archived = isArchivedSession()
    } catch (error) {
      sessionError = describeError(error)
    }

    const ready = listenerState.listening
      && listenerState.listenError === null
      && sessionError === null
      && session !== null
      && !archived
    const body = {
      ok: ready,
      plugin: 'dsh-chatdeepseek-bridge',
      version: VERSION,
      address: `http://127.0.0.1:${config.port}`,
      ready,
      ...(listenerState.listenError === null ? {} : { listenError: listenerState.listenError }),
      session: {
        id: config.sessionId,
        present: session !== null,
        archived,
        title: titleOf(session),
        running: typeof session?.running === 'boolean' ? session.running : null,
        cwd: session?.cwd ?? null,
      },
      ...(sessionError === null ? {} : { sessionError }),
    }
    if (clientRequestId !== undefined) body.delivery = deliveryState(clientRequestId)
    return { status: ready ? 200 : 503, body }
  }

  function logHandoff(clientRequestId, result, reason) {
    logger?.info?.('chatdeepseek-bridge: handoff', {
      ts: new Date().toISOString(),
      clientRequestId,
      sessionId: config.sessionId,
      result,
      reason,
    })
  }

  async function performHandoff(text, target, clientRequestId) {
    try {
      await sessionController.prompt({
        // DSH itself also deduplicates queued/logged prompts by requestId.
        requestId: clientRequestId,
        sessionId: config.sessionId,
        mode: 'queue',
        content: [{ type: 'text', text }],
        ...(zone === undefined ? {} : { clientTimeZone: zone }),
      }, AbortSignal.timeout(30000))
    } catch (error) {
      throw bad(
        502,
        'prompt-failed',
        `Не удалось передать запрос в сессию: ${describeError(error)}`,
        { sessionId: config.sessionId, clientRequestId, deliveryUnknown: true },
      )
    }
    return {
      status: 200,
      body: {
        ok: true,
        sessionId: config.sessionId,
        title: titleOf(target),
        clientRequestId,
      },
    }
  }

  async function handoff(req, res, origin) {
    let clientRequestId = null
    let auditLogged = false
    const audit = (result, reason) => {
      if (auditLogged) return
      auditLogged = true
      logHandoff(clientRequestId, result, reason)
    }

    try {
      const payload = await readJson(req)
      clientRequestId = normalizeClientRequestId(payload.clientRequestId)
      const text = typeof payload.text === 'string' ? payload.text.trim() : ''
      if (!text) throw bad(400, 'empty-text', 'Получен пустой текст обсуждения.')
      if (clientRequestId === null) {
        throw bad(400, 'invalid-client-request-id', 'clientRequestId должен быть UUID из расширения.')
      }
      const fingerprint = authFingerprint(text)

      pruneIdempotency()
      let entry = idempotency.get(clientRequestId)
      let duplicate = false
      if (entry !== undefined) {
        duplicate = true
        if (entry.fingerprint !== fingerprint) {
          throw bad(409, 'client-request-id-conflict', 'clientRequestId уже использован для другого текста.', { clientRequestId })
        }
      } else {
        if (idempotency.size >= IDEMPOTENCY_MAX_ENTRIES) {
          for (const [id, candidate] of idempotency) {
            if (candidate.state === 'accepted') {
              idempotency.delete(id)
              break
            }
          }
        }
        entry = {
          fingerprint,
          state: 'pending',
          expiresAt: null,
          promise: null,
        }
        idempotency.set(clientRequestId, entry)
        const work = (async () => {
          let target
          try {
            target = await findTargetSession()
          } catch (error) {
            throw bad(502, 'session-list-failed', `Не удалось проверить целевую сессию: ${describeError(error)}`, { clientRequestId })
          }
          if (target === null) {
            throw bad(
              409,
              'target-session-not-found',
              `Целевая сессия не найдена: ${config.sessionId}. Проверьте config.sessionId в настройках плагина.`,
              { sessionId: config.sessionId, clientRequestId },
            )
          }
          if (isArchivedSession()) {
            throw bad(
              409,
              'target-session-archived',
              `Целевая сессия в архиве: ${config.sessionId}. Верните её из архива или укажите другую в config.sessionId.`,
              { sessionId: config.sessionId, clientRequestId },
            )
          }
          return performHandoff(text, target, clientRequestId)
        })()
        entry.promise = work.then(
          (result) => {
            entry.state = 'accepted'
            entry.expiresAt = Date.now() + IDEMPOTENCY_TTL_MS
            return result
          },
          (error) => {
            if (idempotency.get(clientRequestId) === entry) idempotency.delete(clientRequestId)
            throw error
          },
        )
      }

      let result
      try {
        result = await entry.promise
      } catch (error) {
        audit('rejected', typeof error?.code === 'string' ? error.code : 'internal-error')
        throw error
      }
      audit(
        duplicate ? 'duplicate' : 'accepted',
        duplicate ? 'already-accepted' : 'queued',
      )
      send(res, result.status, result.body, origin)
    } catch (error) {
      audit('rejected', typeof error?.code === 'string' ? error.code : 'internal-error')
      throw error
    }
  }

  async function activate(req, res, origin) {
    try {
      await activateWindow()
    } catch (error) {
      throw bad(
        502,
        'activate-failed',
        `Не удалось активировать окно ${AGENT_APP_NAME}: ${commandDetail(error)}`,
      )
    }
    send(res, 200, { ok: true, activated: true, app: AGENT_APP_NAME }, origin)
  }

  function handlePreflight(req, res, url, origin) {
    const route = ROUTES.get(url.pathname)
    if (route === undefined) {
      send(res, 404, { ok: false, error: 'not-found', message: 'Неизвестный маршрут моста.' }, origin)
      return
    }

    const requestedMethod = typeof req.headers['access-control-request-method'] === 'string'
      ? req.headers['access-control-request-method'].toUpperCase()
      : ''
    if (requestedMethod !== route.method) {
      send(res, 403, { ok: false, error: 'preflight-method-denied', message: 'Метод не разрешён для этого маршрута.' }, origin)
      return
    }

    const requestedHeaders = typeof req.headers['access-control-request-headers'] === 'string'
      ? req.headers['access-control-request-headers'].toLowerCase().split(',').map(value => value.trim()).filter(Boolean)
      : []
    if (requestedHeaders.some(header => !CORS_ALLOWED_HEADERS.includes(header))) {
      send(res, 403, { ok: false, error: 'preflight-headers-denied', message: 'Заголовок не разрешён для этого маршрута.' }, origin)
      return
    }

    res.writeHead(204, {
      ...corsHeaders(origin),
      'access-control-allow-methods': route.method,
      'access-control-allow-headers': CORS_ALLOWED_HEADERS.join(', '),
      'access-control-max-age': '600',
    })
    res.end()
  }

  async function handle(req, res) {
    let responseOrigin = null
    try {
      if (!isLoopback(req)) {
        send(res, 403, { ok: false, error: 'loopback-only', message: 'Мост принимает только локальные подключения.' })
        return
      }
      if (!isAllowedHost(req)) {
        send(res, 403, { ok: false, error: 'invalid-host', message: 'Недопустимый заголовок Host.' })
        return
      }

      let url
      try {
        url = new URL(req.url ?? '/', 'http://bridge.invalid')
      } catch {
        throw bad(400, 'invalid-url', 'Некорректный URL запроса.')
      }

      const origin = typeof req.headers.origin === 'string' ? req.headers.origin : null
      if (origin !== null) {
        if (!allowedOrigins.has(origin)) {
          send(res, 403, { ok: false, error: 'origin-denied', message: 'Origin не разрешён для моста.' })
          return
        }
        responseOrigin = origin
      }

      if (req.method === 'OPTIONS') {
        if (origin === null) {
          send(res, 403, { ok: false, error: 'origin-required', message: 'Для preflight требуется разрешённый Origin.' })
          return
        }
        handlePreflight(req, res, url, origin)
        return
      }
      if (!authorized(req)) {
        send(res, 401, { ok: false, error: 'unauthorized', message: 'Неверный или отсутствующий токен моста.' }, responseOrigin)
        return
      }

      if (req.method === 'GET' && url.pathname === `${BASE}/status`) {
        const rawRequestId = url.searchParams.get('clientRequestId')
        let clientRequestId
        if (rawRequestId !== null) {
          clientRequestId = normalizeClientRequestId(rawRequestId)
          if (clientRequestId === null) {
            throw bad(400, 'invalid-client-request-id', 'clientRequestId должен быть UUID из расширения.')
          }
        }
        const result = await buildStatus(clientRequestId)
        send(res, result.status, result.body, responseOrigin)
        return
      }
      if (req.method === 'POST' && url.pathname === `${BASE}/handoff`) {
        await handoff(req, res, responseOrigin)
        return
      }
      if (req.method === 'POST' && url.pathname === `${BASE}/activate`) {
        await activate(req, res, responseOrigin)
        return
      }
      send(res, 404, { ok: false, error: 'not-found', message: 'Неизвестный маршрут моста.' }, responseOrigin)
    } catch (error) {
      const status = typeof error?.status === 'number' ? error.status : 500
      const code = typeof error?.code === 'string' ? error.code : 'internal-error'
      logger?.warn?.(`chatdeepseek-bridge: request failed: ${describeError(error)}`)
      send(res, status, {
        ok: false,
        error: code,
        message: describeError(error),
        ...(error?.extra && typeof error.extra === 'object' ? error.extra : {}),
      }, responseOrigin)
    }
  }

  // A dedicated loopback listener bypasses DSH's browser-origin fence by design.
  // Origin, Host, token and isTrusted checks protect this browser-to-local bridge.
  // The listener binds 127.0.0.1 only.
  const server = createServer((req, res) => { void handle(req, res) })
  server.on('listening', () => {
    listenerState.listening = true
    listenerState.listenError = null
    logger?.info?.(`chatdeepseek-bridge: ready at http://127.0.0.1:${config.port} for session ${config.sessionId}`)
  })
  server.on('error', (error) => {
    listenerState.listening = false
    listenerState.listenError = describeError(error)
    logger?.warn?.(`chatdeepseek-bridge: listener error: ${describeError(error)}`)
  })
  server.on('close', () => {
    listenerState.listening = false
  })

  function start() {
    if (startPromise !== null) return startPromise
    startPromise = new Promise((resolve, reject) => {
      const onListening = () => {
        server.off('error', onError)
        resolve()
      }
      const onError = (error) => {
        server.off('listening', onListening)
        reject(error)
      }
      server.once('listening', onListening)
      server.once('error', onError)
      server.listen(config.port, '127.0.0.1')
    })
    return startPromise
  }

  function stop() {
    return new Promise(resolve => {
      if (!server.listening) {
        resolve()
        return
      }
      server.close(() => resolve())
      server.closeAllConnections?.()
    })
  }

  return { server, state: listenerState, start, stop, getStatus: buildStatus, deliveryState }
}

export function apply(ctx, rawConfig) {
  const bridge = createBridge(rawConfig, {
    sessionController: ctx.sessionController,
    workspaceRegistry: ctx.workspaceRegistry,
    logger: ctx.logger,
  })
  ctx.effect(() => {
    // The listener is ready only after its asynchronous 'listening' event.
    // A failure (for example EADDRINUSE) is retained in bridge.state and status.
    bridge.start().catch(() => {})
    return () => {
      void bridge.stop()
    }
  })
}
