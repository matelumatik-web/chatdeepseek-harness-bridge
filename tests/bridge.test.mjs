import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import net from 'node:net'
import { randomBytes, randomUUID } from 'node:crypto'
import { ACTIVE_SESSION_PATH, createBridge, normalizeConfig } from '../dsh-chatdeepseek-bridge/index.js'

const EXTENSION_ORIGIN = 'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
const SESSION_ID = 'session-test'
const TOKEN = () => randomBytes(32).toString('hex')

async function freePort() {
  return await new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address !== null ? address.port : 0
      server.close(() => resolve(port))
    })
  })
}

async function request(bridge, { method = 'GET', path = '/chatdeepseek-bridge/status', headers = {}, body } = {}) {
  const address = bridge.server.address()
  assert.equal(typeof address, 'object')
  const port = address.port
  const allHeaders = { host: `127.0.0.1:${port}` }
  for (const [key, value] of Object.entries(headers)) {
    if (value !== undefined) allHeaders[key] = value
  }
  const payload = body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body))
  if (payload !== undefined && !Object.keys(allHeaders).some(key => key.toLowerCase() === 'content-length')) {
    allHeaders['content-length'] = String(Buffer.byteLength(payload))
  }
  return await new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, method, path, headers: allHeaders }, res => {
      const chunks = []
      res.on('data', chunk => chunks.push(chunk))
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        let parsed = null
        try { parsed = JSON.parse(text) } catch {}
        resolve({ status: res.statusCode, headers: res.headers, text, body: parsed })
      })
    })
    req.once('error', reject)
    req.end(payload)
  })
}

async function startBridge(t, options = {}) {
  const port = await freePort()
  const prompts = []
  const listCalls = []
  const logs = { info: [], warn: [] }
  const sessions = options.sessions ?? [{ sessionId: SESSION_ID, title: 'Test session', running: true, cwd: '/tmp' }]
  const config = {
    token: options.token ?? TOKEN(),
    port,
    maxBodyBytes: options.maxBodyBytes ?? 1_000_000,
    allowedOrigins: options.allowedOrigins ?? [EXTENSION_ORIGIN],
  }
  const bridge = createBridge(config, {
    sessionController: {
      list: async (...args) => {
        listCalls.push(args)
        if (options.list) return await options.list(...args)
        return { items: sessions }
      },
      prompt: async (input, signal) => {
        prompts.push(input)
        if (options.prompt) return await options.prompt(input, signal)
        return { ok: true }
      },
    },
    workspaceRegistry: { archivedSessionIds: options.archived ?? [] },
    logger: {
      info: (...args) => logs.info.push(args),
      warn: (...args) => logs.warn.push(args),
    },
    activateWindow: async () => {},
  })
  bridge.reportActiveSession(options.activeSessionId === undefined ? SESSION_ID : options.activeSessionId)
  await bridge.start()
  t.after(async () => { await bridge.stop() })
  return { bridge, config, prompts, listCalls, logs, request: requestOptions => request(bridge, requestOptions) }
}

async function startUiRoute(t, bridge, peer = { principal: { kind: 'owner' } }) {
  const server = http.createServer((req, res) => { void bridge.handleActiveSessionRequest(req, res, peer) })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  t.after(() => new Promise(resolve => server.close(resolve)))
  return { server }
}

function handoffAudit(f) {
  const records = f.logs.info
    .filter(args => args[0] === 'chatdeepseek-bridge: handoff')
    .map(args => args[1])
  assert.ok(records.every(record => record && typeof record === 'object'),
    'every handoff info call must carry a structured record')
  return records
}

test('normalizeConfig validates token, port, body limit and allowed origins', () => {
  const valid = { token: TOKEN(), sessionId: SESSION_ID, port: 52723, maxBodyBytes: 1000000, allowedOrigins: [EXTENSION_ORIGIN] }
  assert.equal('sessionId' in normalizeConfig(valid), false, 'legacy sessionId must be ignored')
  assert.doesNotThrow(() => normalizeConfig({ ...valid, sessionId: undefined }))
  assert.throws(() => normalizeConfig({ ...valid, token: 'short-token' }), /token/)
  assert.throws(() => normalizeConfig({ ...valid, token: 'a'.repeat(64) }), /token/)
  for (const port of [0, 65536, 1.5, '52723']) assert.throws(() => normalizeConfig({ ...valid, port }), /port/)
  for (const maxBodyBytes of [0, -1, 1.5, '1000', 10_000_001]) {
    assert.throws(() => normalizeConfig({ ...valid, maxBodyBytes }), /maxBodyBytes/)
  }
  assert.throws(() => normalizeConfig({ ...valid, allowedOrigins: ['https://example.invalid'] }), /allowedOrigins/)
  assert.throws(() => normalizeConfig({ ...valid, allowedOrigins: ['chrome-extension://*'] }), /allowedOrigins/)
})

test('status is token-protected, checks Host, and sends exact CORS origin', async (t) => {
  const f = await startBridge(t)
  const tokenHeaders = { 'x-dsh-bridge-token': f.config.token }

  const noToken = await f.request({})
  assert.equal(noToken.status, 401)
  assert.equal(noToken.body.error, 'unauthorized')

  const wrongToken = await f.request({ headers: { 'x-dsh-bridge-token': '0'.repeat(64) } })
  assert.equal(wrongToken.status, 401)

  const ok = await f.request({ headers: { ...tokenHeaders, origin: EXTENSION_ORIGIN } })
  assert.equal(ok.status, 200)
  assert.equal(ok.body.ok, true)
  assert.equal(ok.body.ready, true)
  assert.equal(ok.body.session.id, SESSION_ID)
  assert.equal(ok.body.session.title, 'Test session')
  assert.equal(ok.headers['access-control-allow-origin'], EXTENSION_ORIGIN)
  assert.notEqual(ok.headers['access-control-allow-origin'], '*')
  assert.match(ok.headers.vary, /Origin/i)

  const viaLocalhost = await f.request({
    headers: { ...tokenHeaders, host: `localhost:${f.bridge.server.address().port}`, origin: EXTENSION_ORIGIN },
  })
  assert.equal(viaLocalhost.status, 200)

  const rebinding = await f.request({ headers: { ...tokenHeaders, host: 'evil.example' } })
  assert.equal(rebinding.status, 403)
  assert.equal(rebinding.body.error, 'invalid-host')
  assert.equal(rebinding.headers['access-control-allow-origin'], undefined)

  const badOrigin = await f.request({ headers: { ...tokenHeaders, origin: 'https://example.invalid' } })
  assert.equal(badOrigin.status, 403)
  assert.equal(badOrigin.body.error, 'origin-denied')
  assert.equal(badOrigin.headers['access-control-allow-origin'], undefined)

  const allowedButUnauthorized = await f.request({ headers: { origin: EXTENSION_ORIGIN } })
  assert.equal(allowedButUnauthorized.status, 401)
  assert.equal(allowedButUnauthorized.headers['access-control-allow-origin'], EXTENSION_ORIGIN)
})

test('preflight only succeeds for allowed origins, methods, headers and known routes', async (t) => {
  const f = await startBridge(t)
  const preflight = (path, origin, extra = {}) => f.request({
    method: 'OPTIONS',
    path,
    headers: {
      origin,
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'content-type, x-dsh-bridge-token',
      ...extra,
    },
  })

  const ok = await preflight('/chatdeepseek-bridge/handoff', EXTENSION_ORIGIN)
  assert.equal(ok.status, 204)
  assert.equal(ok.headers['access-control-allow-origin'], EXTENSION_ORIGIN)
  assert.equal(ok.headers['access-control-allow-methods'], 'POST')
  assert.equal(ok.headers['access-control-allow-headers'], 'content-type, x-dsh-bridge-token')

  const statusPreflight = await preflight('/chatdeepseek-bridge/status', EXTENSION_ORIGIN, {
    'access-control-request-method': 'GET',
    'access-control-request-headers': 'x-dsh-bridge-token',
  })
  assert.equal(statusPreflight.status, 204)

  const badOrigin = await preflight('/chatdeepseek-bridge/handoff', 'https://example.invalid')
  assert.equal(badOrigin.status, 403)
  assert.equal(badOrigin.body.error, 'origin-denied')
  assert.equal(badOrigin.headers['access-control-allow-origin'], undefined)

  const unknown = await preflight('/not-a-route', EXTENSION_ORIGIN)
  assert.equal(unknown.status, 404)
  assert.equal(unknown.headers['access-control-allow-origin'], EXTENSION_ORIGIN)

  const wrongMethod = await preflight('/chatdeepseek-bridge/status', EXTENSION_ORIGIN)
  assert.equal(wrongMethod.status, 403)
  assert.equal(wrongMethod.body.error, 'preflight-method-denied')

  const wrongHeader = await preflight('/chatdeepseek-bridge/handoff', EXTENSION_ORIGIN, {
    'access-control-request-headers': 'content-type, x-dsh-bridge-token, x-extra',
  })
  assert.equal(wrongHeader.status, 403)
  assert.equal(wrongHeader.body.error, 'preflight-headers-denied')

  const noOrigin = await preflight('/chatdeepseek-bridge/handoff', undefined)
  assert.equal(noOrigin.status, 403)
  assert.equal(noOrigin.body.error, 'origin-required')
})

test('handoff validates input, uses the client UUID, and deduplicates retries', async (t) => {
  const f = await startBridge(t)
  const headers = { 'x-dsh-bridge-token': f.config.token, origin: EXTENSION_ORIGIN, 'content-type': 'application/json' }
  const clientRequestId = randomUUID()
  const body = { clientRequestId, text: 'hello from the test', title: 'ignored title', source: { url: 'https://example.test' } }

  const empty = await f.request({ method: 'POST', path: '/chatdeepseek-bridge/handoff', headers, body: { ...body, text: '   ' } })
  assert.equal(empty.status, 400)
  assert.equal(empty.body.error, 'empty-text')

  const missingId = await f.request({ method: 'POST', path: '/chatdeepseek-bridge/handoff', headers, body: { text: 'x' } })
  assert.equal(missingId.status, 400)
  assert.equal(missingId.body.error, 'invalid-client-request-id')

  const first = await f.request({ method: 'POST', path: '/chatdeepseek-bridge/handoff', headers, body })
  assert.equal(first.status, 200)
  assert.equal(first.body.ok, true)
  assert.equal(first.body.clientRequestId, clientRequestId)
  assert.equal(f.prompts.length, 1)
  assert.equal(f.prompts[0].requestId, clientRequestId)
  assert.equal(f.prompts[0].sessionId, SESSION_ID)
  assert.equal(f.prompts[0].mode, 'queue')
  assert.deepEqual(f.prompts[0].content, [{ type: 'text', text: body.text }])

  const replay = await f.request({ method: 'POST', path: '/chatdeepseek-bridge/handoff', headers, body })
  assert.equal(replay.status, 200)
  assert.deepEqual(replay.body, first.body)
  assert.equal(f.prompts.length, 1)

  const conflict = await f.request({ method: 'POST', path: '/chatdeepseek-bridge/handoff', headers, body: { ...body, text: 'different' } })
  assert.equal(conflict.status, 409)
  assert.equal(conflict.body.error, 'client-request-id-conflict')
  assert.equal(f.prompts.length, 1)

  const status = await f.request({
    path: `/chatdeepseek-bridge/status?clientRequestId=${clientRequestId}`,
    headers: { 'x-dsh-bridge-token': f.config.token, origin: EXTENSION_ORIGIN },
  })
  assert.equal(status.status, 200)
  assert.equal(status.body.delivery.state, 'accepted')

  const unknown = await f.request({
    path: `/chatdeepseek-bridge/status?clientRequestId=${randomUUID()}`,
    headers: { 'x-dsh-bridge-token': f.config.token, origin: EXTENSION_ORIGIN },
  })
  assert.equal(unknown.status, 200)
  assert.equal(unknown.body.delivery.state, 'unknown')
})

test('concurrent duplicate handoffs share one in-flight prompt', async (t) => {
  let release
  const gate = new Promise(resolve => { release = resolve })
  let entered
  const enteredPromise = new Promise(resolve => { entered = resolve })
  const f = await startBridge(t, {
    prompt: async () => {
      entered()
      await gate
      return { ok: true }
    },
  })
  const headers = { 'x-dsh-bridge-token': f.config.token, origin: EXTENSION_ORIGIN, 'content-type': 'application/json' }
  const clientRequestId = randomUUID()
  const body = { clientRequestId, text: 'concurrent duplicate' }

  const first = f.request({ method: 'POST', path: '/chatdeepseek-bridge/handoff', headers, body })
  await enteredPromise
  assert.equal(f.prompts.length, 1)
  assert.equal(f.bridge.deliveryState(clientRequestId).state, 'pending')

  const second = f.request({ method: 'POST', path: '/chatdeepseek-bridge/handoff', headers, body })
  await new Promise(resolve => setTimeout(resolve, 25))
  assert.equal(f.prompts.length, 1)
  release()

  const [a, b] = await Promise.all([first, second])
  assert.equal(a.status, 200)
  assert.equal(b.status, 200)
  assert.deepEqual(a.body, b.body)
  assert.equal(f.prompts.length, 1)
  assert.equal(f.bridge.deliveryState(clientRequestId).state, 'accepted')
})

test('missing and archived target sessions give a non-healthy status and 409 handoff', async (t) => {
  for (const options of [{ sessions: [] }, { archived: [SESSION_ID] }]) {
    const f = await startBridge(t, options)
    const status = await f.request({ headers: { 'x-dsh-bridge-token': f.config.token, origin: EXTENSION_ORIGIN } })
    assert.equal(status.status, 503)
    assert.equal(status.body.ok, false)
    assert.equal(status.body.ready, false)
    assert.equal(status.body.session.present, options.archived !== undefined)
    assert.equal(status.body.session.archived, options.archived !== undefined)

    const handoff = await f.request({
      method: 'POST',
      path: '/chatdeepseek-bridge/handoff',
      headers: { 'x-dsh-bridge-token': f.config.token, origin: EXTENSION_ORIGIN, 'content-type': 'application/json' },
      body: { clientRequestId: randomUUID(), text: 'must not be accepted' },
    })
    assert.equal(handoff.status, 409)
    assert.equal(handoff.body.error, options.archived === undefined ? 'target-session-not-found' : 'target-session-archived')
    assert.equal(f.prompts.length, 0)
  }
})

test('handoff follows the reported current Session, not a configured sessionId', async (t) => {
  const otherId = 'session-other'
  const sessions = [
    { sessionId: SESSION_ID, title: 'First session', running: false, cwd: '/tmp' },
    { sessionId: otherId, title: 'Current session', running: true, cwd: '/tmp/other' },
  ]
  const f = await startBridge(t, { sessions })
  const headers = { 'x-dsh-bridge-token': f.config.token, origin: EXTENSION_ORIGIN, 'content-type': 'application/json' }
  const post = body => f.request({ method: 'POST', path: '/chatdeepseek-bridge/handoff', headers, body })

  const firstId = randomUUID()
  assert.equal((await post({ clientRequestId: firstId, text: 'first target' })).body.sessionId, SESSION_ID)
  assert.equal(f.prompts[0].sessionId, SESSION_ID)

  assert.equal(f.bridge.reportActiveSession(otherId), true)
  const status = await f.request({ headers: { 'x-dsh-bridge-token': f.config.token, origin: EXTENSION_ORIGIN } })
  assert.equal(status.status, 200)
  assert.equal(status.body.session.id, otherId)
  assert.equal(status.body.session.title, 'Current session')
  assert.equal(status.body.session.running, true)
  assert.equal(status.body.session.cwd, '/tmp/other')

  // A retry of an accepted request still reports the Session it actually used.
  const replay = await post({ clientRequestId: firstId, text: 'first target' })
  assert.equal(replay.status, 200)
  assert.equal(replay.body.sessionId, SESSION_ID)
  assert.equal(f.prompts.length, 1)

  const secondId = randomUUID()
  const second = await post({ clientRequestId: secondId, text: 'second target' })
  assert.equal(second.status, 200)
  assert.equal(second.body.sessionId, otherId)
  assert.equal(second.body.title, 'Current session')
  assert.equal(f.prompts[1].sessionId, otherId)

  assert.equal(f.bridge.reportActiveSession(null), true)
  const noSession = await f.request({ headers: { 'x-dsh-bridge-token': f.config.token, origin: EXTENSION_ORIGIN } })
  assert.equal(noSession.status, 503)
  assert.equal(noSession.body.ready, false)
  assert.equal(noSession.body.session.id, null)
  assert.equal(noSession.body.session.present, false)

  const rejected = await post({ clientRequestId: randomUUID(), text: 'no open session' })
  assert.equal(rejected.status, 409)
  assert.equal(rejected.body.error, 'no-active-session')
  assert.equal(f.prompts.length, 2)
})

test('the current-Session reporter route is owner-only and accepts only valid POST bodies', async (t) => {
  const otherId = 'session-from-ui'
  const f = await startBridge(t, {
    sessions: [{ sessionId: otherId, title: 'UI session' }],
    activeSessionId: null,
  })
  const ui = await startUiRoute(t, f.bridge)
  const post = body => request(ui, {
    method: 'POST',
    path: ACTIVE_SESSION_PATH,
    headers: { 'content-type': 'application/json' },
    body,
  })

  assert.equal((await request(ui, { path: ACTIVE_SESSION_PATH })).status, 405)
  assert.equal((await post({ sessionId: 42 })).status, 400)
  assert.equal((await post({ sessionId: 42 })).body.error, 'invalid-active-session')
  assert.equal((await post({ sessionId: '   ' })).status, 400)
  assert.equal(f.bridge.reportActiveSession(''), false)
  assert.equal((await post({ sessionId: otherId })).status, 200)
  assert.equal((await f.bridge.getStatus()).body.session.id, otherId)
  assert.equal((await post({ sessionId: null })).status, 200)
  assert.equal((await f.bridge.getStatus()).body.session.id, null)

  const stranger = await startUiRoute(t, f.bridge, { principal: { kind: 'viewer' } })
  const denied = await request(stranger, {
    method: 'POST',
    path: ACTIVE_SESSION_PATH,
    headers: { 'content-type': 'application/json' },
    body: { sessionId: otherId },
  })
  assert.equal(denied.status, 403)
  assert.equal(denied.body.error, 'owner-required')
  assert.equal((await f.bridge.getStatus()).body.session.id, null)
})

test('session list failure is visible in status as ready:false with sessionError and HTTP 503', async (t) => {
  const f = await startBridge(t, { list: async () => { throw new Error('session database unavailable') } })
  const response = await f.request({ headers: { 'x-dsh-bridge-token': f.config.token } })
  assert.equal(response.status, 503)
  assert.equal(response.body.ok, false)
  assert.equal(response.body.ready, false)
  assert.match(response.body.sessionError, /session database unavailable/)

  const handoff = await f.request({
    method: 'POST',
    path: '/chatdeepseek-bridge/handoff',
    headers: { 'x-dsh-bridge-token': f.config.token, 'content-type': 'application/json' },
    body: { clientRequestId: randomUUID(), text: 'must not be accepted' },
  })
  assert.equal(handoff.status, 502)
  assert.equal(handoff.body.error, 'session-list-failed')
  assert.equal(f.prompts.length, 0)
})

test('buildStatus reports listenError and only reports ready after listening', async (t) => {
  const occupied = net.createServer()
  await new Promise((resolve, reject) => {
    occupied.once('error', reject)
    occupied.listen(0, '127.0.0.1', resolve)
  })
  t.after(() => new Promise(resolve => occupied.close(resolve)))
  const port = occupied.address().port
  const bridge = createBridge({
    token: TOKEN(), port, maxBodyBytes: 1000, allowedOrigins: [EXTENSION_ORIGIN],
  }, {
    sessionController: { list: async () => ({ items: [{ sessionId: SESSION_ID, title: 'Test' }] }), prompt: async () => ({ ok: true }) },
    workspaceRegistry: { archivedSessionIds: [] },
  })
  bridge.reportActiveSession(SESSION_ID)

  const pending = bridge.start()
  assert.equal(bridge.state.listening, false)
  await assert.rejects(pending, /EADDRINUSE/)
  assert.equal(bridge.state.listening, false)
  assert.match(bridge.state.listenError, /EADDRINUSE/)
  const failed = await bridge.getStatus()
  assert.equal(failed.status, 503)
  assert.equal(failed.body.ready, false)
  assert.equal(failed.body.ok, false)
  assert.match(failed.body.listenError, /EADDRINUSE/)
  await bridge.stop()

  const free = await freePort()
  const healthy = createBridge({
    token: TOKEN(), port: free, maxBodyBytes: 1000, allowedOrigins: [EXTENSION_ORIGIN],
  }, {
    sessionController: { list: async () => ({ items: [{ sessionId: SESSION_ID, title: 'Test' }] }), prompt: async () => ({ ok: true }) },
    workspaceRegistry: { archivedSessionIds: [] },
  })
  healthy.reportActiveSession(SESSION_ID)
  t.after(async () => { await healthy.stop() })
  const starting = healthy.start()
  assert.equal(healthy.state.listening, false)
  assert.equal((await healthy.getStatus()).body.ready, false)
  await starting
  assert.equal(healthy.state.listening, true)
  assert.equal((await healthy.getStatus()).body.ready, true)
})

test('body limit and malformed JSON are rejected', async (t) => {
  const f = await startBridge(t, { maxBodyBytes: 160 })
  const headers = { 'x-dsh-bridge-token': f.config.token, 'content-type': 'application/json' }

  const huge = await f.request({
    method: 'POST',
    path: '/chatdeepseek-bridge/handoff',
    headers,
    body: { clientRequestId: randomUUID(), text: 'x'.repeat(500) },
  })
  assert.equal(huge.status, 413)
  assert.equal(huge.body.error, 'body-too-large')

  const malformed = await f.request({ method: 'POST', path: '/chatdeepseek-bridge/handoff', headers, body: '{not-json' })
  assert.equal(malformed.status, 400)
  assert.equal(malformed.body.error, 'invalid-json')
})

test('a prompt failure is explicitly reported as delivery-unknown and is retryable', async (t) => {
  let fail = true
  const f = await startBridge(t, {
    prompt: async () => {
      if (fail) throw new Error('prompt transport closed')
      return { ok: true }
    },
  })
  const headers = { 'x-dsh-bridge-token': f.config.token, 'content-type': 'application/json' }
  const clientRequestId = randomUUID()
  const body = { clientRequestId, text: 'maybe delivered' }

  const failed = await f.request({ method: 'POST', path: '/chatdeepseek-bridge/handoff', headers, body })
  assert.equal(failed.status, 502)
  assert.equal(failed.body.deliveryUnknown, true)
  assert.equal(failed.body.clientRequestId, clientRequestId)
  assert.equal(f.bridge.deliveryState(clientRequestId).state, 'unknown')

  fail = false
  const retried = await f.request({ method: 'POST', path: '/chatdeepseek-bridge/handoff', headers, body })
  assert.equal(retried.status, 200)
  assert.equal(f.prompts.length, 2)
  assert.equal(f.bridge.deliveryState(clientRequestId).state, 'accepted')
})

test('unknown routes are 404 and activate is token-protected', async (t) => {
  const f = await startBridge(t)
  assert.equal((await f.request({ path: '/chatdeepseek-bridge/nope', headers: { 'x-dsh-bridge-token': f.config.token } })).status, 404)
  assert.equal((await f.request({ method: 'POST', path: '/chatdeepseek-bridge/activate' })).status, 401)
  const activated = await f.request({
    method: 'POST', path: '/chatdeepseek-bridge/activate',
    headers: { 'x-dsh-bridge-token': f.config.token, origin: EXTENSION_ORIGIN },
  })
  assert.equal(activated.status, 200)
  assert.equal(activated.body.activated, true)
})

test('handoff info audit covers accepted, duplicate and rejected results without text or token', async (t) => {
  const f = await startBridge(t)
  const headers = { 'x-dsh-bridge-token': f.config.token }
  const requestId = randomUUID()
  const emptyTextId = randomUUID()
  const secretText = 'CONFIDENTIAL-HANDOFF-TEXT 9f3c'
  const body = { text: secretText, clientRequestId: requestId }
  const post = body => f.request({
    method: 'POST', path: '/chatdeepseek-bridge/handoff', headers, body,
  })

  assert.equal((await post(body)).status, 200)
  assert.equal((await post(body)).status, 200)
  assert.equal((await post({ ...body, text: secretText + ' changed' })).status, 409)
  assert.equal((await post({ text: '   ', clientRequestId: emptyTextId })).status, 400)
  assert.equal((await post({ text: 'x', clientRequestId: secretText })).status, 400)

  const records = handoffAudit(f)
  assert.deepEqual(records.map(({ result, reason }) => ({ result, reason })), [
    { result: 'accepted', reason: 'queued' },
    { result: 'duplicate', reason: 'already-accepted' },
    { result: 'rejected', reason: 'client-request-id-conflict' },
    { result: 'rejected', reason: 'empty-text' },
    { result: 'rejected', reason: 'invalid-client-request-id' },
  ])
  assert.deepEqual(records.map(record => record.clientRequestId), [requestId, requestId, requestId, emptyTextId, null])
  for (const record of records) {
    assert.deepEqual(Object.keys(record).sort(), ['clientRequestId', 'reason', 'result', 'sessionId', 'ts'])
    assert.match(record.ts, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
    assert.equal(record.sessionId, SESSION_ID)
  }
  assert.equal(f.prompts.length, 1, 'rejected and duplicate calls must not prompt again')

  const serialized = JSON.stringify(f.logs.info)
  assert.equal(serialized.includes(secretText), false, 'audit must not contain handoff text')
  assert.equal(serialized.includes(f.config.token), false, 'audit must not contain the bridge token')
})

test('handoff info audit records a prompt failure as rejected without text or token', async (t) => {
  const f = await startBridge(t, {
    prompt: async () => { throw new Error('provider unavailable') },
  })
  const secretText = 'ANOTHER-PRIVATE-HANDOFF-TEXT'
  const response = await f.request({
    method: 'POST',
    path: '/chatdeepseek-bridge/handoff',
    headers: { 'x-dsh-bridge-token': f.config.token },
    body: { text: secretText, clientRequestId: randomUUID() },
  })

  assert.equal(response.status, 502)
  const [record] = handoffAudit(f)
  assert.equal(record.result, 'rejected')
  assert.equal(record.reason, 'prompt-failed')
  assert.equal(record.sessionId, SESSION_ID)
  assert.equal(JSON.stringify(f.logs.info).includes(secretText), false)
  assert.equal(JSON.stringify(f.logs.info).includes(f.config.token), false)
})
