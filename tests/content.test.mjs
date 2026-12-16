import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { JSDOM } from 'jsdom'

const CONTENT_SOURCE = readFileSync(new URL('../chrome-extension/content.js', import.meta.url), 'utf8')
const HOST_ID = 'dsh-chatdeepseek-bridge-host'
const PAGE_URL = 'https://chat.deepseek.com/a/chat/s/test-session'
const FIXTURE = `<!doctype html>
<html>
<head><title>Тестовый чат</title></head>
<body>
  <div class="ds-message"><p>Первый вопрос пользователя</p></div>
  <div class="ds-message"><div class="ds-assistant-message-main-content"><p>Первый ответ DeepSeek</p></div></div>
  <div class="ds-message"><p>Последний вопрос пользователя</p></div>
  <div class="ds-message">
    <div class="ds-assistant-message-main-content">
      <p>Последний ответ DeepSeek</p>
      <ul><li>Первый пункт</li><li>Второй пункт</li></ul>
    </div>
  </div>
</body>
</html>`

async function waitFor(predicate, message, timeoutMs = 1000) {
  const deadline = Date.now() + timeoutMs
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error(`timeout waiting for ${message}`)
    await new Promise(resolve => setTimeout(resolve, 1))
  }
}

function createHarness({ status, handoff, activate } = {}) {
  const dom = new JSDOM(FIXTURE, { url: PAGE_URL, runScripts: 'outside-only', pretendToBeVisual: true })
  const { window } = dom
  const { document } = window
  const calls = []

  // jsdom has no layout-backed innerText. The content script only needs text extraction.
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', {
    configurable: true,
    get() { return this.textContent },
  })

  const listeners = new WeakMap()
  const originalAddEventListener = window.EventTarget.prototype.addEventListener
  window.EventTarget.prototype.addEventListener = function (type, listener, options) {
    let byType = listeners.get(this)
    if (!byType) {
      byType = new Map()
      listeners.set(this, byType)
    }
    const bucket = byType.get(type) || []
    bucket.push(listener)
    byType.set(type, bucket)
    return originalAddEventListener.call(this, type, listener, options)
  }

  let attachedRoot = null
  let attachedMode = null
  const originalAttachShadow = window.Element.prototype.attachShadow
  window.Element.prototype.attachShadow = function (init) {
    attachedRoot = originalAttachShadow.call(this, init)
    attachedMode = init.mode
    return attachedRoot
  }

  window.chrome = {
    runtime: {
      sendMessage: async message => {
        calls.push(message)
        if (message.type === 'dsb/status') {
          if (status) return await status(message)
          return { ok: true, ready: true, plugin: 'dsh-chatdeepseek-bridge', version: '1.3.0', session: { id: 'session-test', title: 'Test session' } }
        }
        if (message.type === 'dsb/handoff') {
          if (handoff) return await handoff(message)
          return { ok: true, sessionId: 'session-test', clientRequestId: message.payload.clientRequestId }
        }
        if (message.type === 'dsb/activate') {
          if (activate) return await activate(message)
          return { ok: true, activated: true }
        }
        return { ok: true }
      },
    },
  }

  window.eval(CONTENT_SOURCE)
  const host = document.getElementById(HOST_ID)
  assert.ok(host, 'content script should mount the host element')
  assert.ok(attachedRoot, 'content script should create a shadow root')
  const root = attachedRoot
  const byId = id => root.getElementById(id)

  function callListeners(target, type, event) {
    const byType = listeners.get(target)
    const handlers = byType && byType.get(type)
    if (!handlers || handlers.length === 0) throw new Error(`no ${type} listener on #${target.id}`)
    for (const handler of handlers) handler.call(target, event)
  }

  function trustedClick(target) {
    callListeners(target, 'click', {
      type: 'click',
      isTrusted: true,
      target,
      currentTarget: target,
      composedPath: () => [target, root],
    })
  }

  function syntheticClick(target) {
    target.dispatchEvent(new window.MouseEvent('click', { bubbles: true, composed: true }))
  }

  async function openPanel() {
    const fab = byId('dsb-fab')
    const textArea = byId('dsb-text')
    trustedClick(fab)
    await waitFor(() => !byId('dsb-panel').hidden && textArea.disabled === false, 'panel and textarea')
    await waitFor(() => byId('dsb-conn').textContent !== 'Проверяю связь с Harness…', 'connection check')
    return { fab, textArea }
  }

  return { dom, window, document, host, root, attachedMode, calls, byId, trustedClick, syntheticClick, callListeners, openPanel }
}

test('the shadow root is closed and page-like synthetic clicks cannot submit', async (t) => {
  const h = createHarness()
  t.after(() => h.dom.window.close())

  assert.equal(h.attachedMode, 'closed')
  assert.equal(h.host.shadowRoot, null, 'closed shadow root must not be exposed to page scripts')
  assert.equal(h.root.host, h.host)

  const { textArea } = await h.openPanel()
  assert.equal(h.byId('dsb-mode').value, 'answer')
  assert.match(textArea.value, /Последний ответ DeepSeek/)
  assert.match(h.byId('dsb-meta').textContent, /Последний ответ DeepSeek/)

  const send = h.byId('dsb-send')
  assert.equal(send.disabled, false)

  h.syntheticClick(send)
  await new Promise(resolve => setTimeout(resolve, 10))
  assert.equal(h.calls.filter(message => message.type === 'dsb/handoff').length, 0)

  h.callListeners(send, 'click', {
    type: 'click',
    isTrusted: true,
    composedPath: () => [],
    target: send,
    currentTarget: send,
  })
  await new Promise(resolve => setTimeout(resolve, 10))
  assert.equal(h.calls.filter(message => message.type === 'dsb/handoff').length, 0,
    'a trusted event must also originate inside the bridge shadow root')

  h.trustedClick(send)
  await waitFor(() => h.calls.some(message => message.type === 'dsb/handoff'), 'trusted handoff')
  const handoff = h.calls.find(message => message.type === 'dsb/handoff')
  assert.match(handoff.payload.clientRequestId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
  assert.equal(handoff.payload.text, textArea.value.trim())
  await waitFor(() => h.byId('dsb-panel').hidden, 'panel closes after success')
})

test('an unknown delivery is checked by clientRequestId instead of blindly resubmitted', async (t) => {
  let deliveredId = null
  const h = createHarness({
    handoff: message => {
      deliveredId = message.payload.clientRequestId
      return { ok: false, unreachable: true, deliveryUnknown: true, clientRequestId: deliveredId, message: 'network timeout' }
    },
    status: message => {
      if (message.clientRequestId) {
        return {
          ok: false,
          status: 503,
          ready: false,
          sessionError: 'temporary list failure',
          delivery: { clientRequestId: message.clientRequestId, state: 'accepted' },
          message: 'Harness ответил HTTP 503.',
        }
      }
      return { ok: true, ready: true, session: { id: 'session-test', title: 'Test session' } }
    },
  })
  t.after(() => h.dom.window.close())
  await h.openPanel()

  h.trustedClick(h.byId('dsb-send'))
  await waitFor(() => h.byId('dsb-send').textContent === 'Проверить доставку', 'delivery-unknown button')
  assert.equal(h.byId('dsb-send').disabled, false)
  assert.equal(h.calls.filter(message => message.type === 'dsb/handoff').length, 1)

  h.trustedClick(h.byId('dsb-send'))
  await waitFor(() => h.calls.some(message => message.type === 'dsb/status' && message.clientRequestId === deliveredId), 'status by clientRequestId')
  await waitFor(() => h.byId('dsb-panel').hidden, 'panel closes after delivery confirmation')
  assert.equal(h.calls.filter(message => message.type === 'dsb/handoff').length, 1,
    'checking status must not send the prompt again')
})

test('only after a confirmed unknown may the same clientRequestId be retried', async (t) => {
  let firstId = null
  let handoffs = 0
  const h = createHarness({
    handoff: message => {
      handoffs += 1
      if (handoffs === 1) {
        firstId = message.payload.clientRequestId
        return { ok: false, deliveryUnknown: true, clientRequestId: firstId, message: 'timeout' }
      }
      assert.equal(message.payload.clientRequestId, firstId)
      return { ok: true, sessionId: 'session-test', clientRequestId: firstId }
    },
    status: message => {
      if (message.clientRequestId) {
        return { ok: true, ready: true, delivery: { clientRequestId: message.clientRequestId, state: 'unknown' } }
      }
      return { ok: true, ready: true, session: { id: 'session-test', title: 'Test session' } }
    },
  })
  t.after(() => h.dom.window.close())
  await h.openPanel()

  h.trustedClick(h.byId('dsb-send'))
  await waitFor(() => h.byId('dsb-send').textContent === 'Проверить доставку', 'unknown state')
  h.trustedClick(h.byId('dsb-send'))
  await waitFor(() => h.byId('dsb-send').textContent === 'Повторить с тем же ID', 'confirmed-unknown state')
  h.trustedClick(h.byId('dsb-send'))
  await waitFor(() => h.byId('dsb-panel').hidden, 'panel closes after retry success')
  const sent = h.calls.filter(message => message.type === 'dsb/handoff')
  assert.equal(sent.length, 2)
  assert.equal(sent[0].payload.clientRequestId, sent[1].payload.clientRequestId)
})

test('a 503/non-ready status is shown as a warning and disables submission', async (t) => {
  const h = createHarness({
    status: () => ({ ok: false, status: 503, ready: false, sessionError: 'session database unavailable' }),
  })
  t.after(() => h.dom.window.close())
  await h.openPanel()
  assert.match(h.byId('dsb-conn').textContent, /session database unavailable/)
  assert.match(h.byId('dsb-conn').textContent, /⚠/)
  assert.equal(h.byId('dsb-send').disabled, true)
})
