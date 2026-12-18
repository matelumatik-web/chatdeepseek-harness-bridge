import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { JSDOM } from 'jsdom'

const CONTENT_SOURCE = readFileSync(new URL('../chrome-extension/content.js', import.meta.url), 'utf8')
const FIXTURES = new URL('../scripts/html-fixtures/', import.meta.url)
const HOST_ID = 'dsh-chatdeepseek-bridge-host'
const PAGE_URL = 'https://chat.deepseek.com/a/chat/s/test-session'
const fixture = name => readFileSync(new URL(name, FIXTURES), 'utf8')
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

function createHarness({ status, handoff, activate, fixture: fixtureHtml = FIXTURE, fastTimers = false } = {}) {
  const dom = new JSDOM(fixtureHtml, { url: PAGE_URL, runScripts: 'outside-only', pretendToBeVisual: true })
  const { window } = dom
  const { document } = window
  const calls = []

  // jsdom has no layout-backed innerText. The content script only needs text extraction.
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', {
    configurable: true,
    get() { return this.textContent },
  })

  if (fastTimers) {
    window.setTimeout = (callback, _delay, ...args) => globalThis.setTimeout(callback, 0, ...args)
  }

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
          return { ok: true, ready: true, plugin: 'dsh-chatdeepseek-bridge', version: '1.5.0', session: { id: 'session-test', title: 'Test session' } }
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

  window.__DSH_CHAT_BRIDGE_TEST__ = true
  window.eval(CONTENT_SOURCE)
  const testApi = window.__dshChatBridgeTest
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

  return {
    dom, window, document, host, root, attachedMode, calls, byId, trustedClick, syntheticClick,
    callListeners, openPanel, testApi,
  }
}

// jsdom has no layout engine, so emulate only what the two readers observe:
// viewport/scroll height and loading one older page when a scroll hits the top.
function installVirtualList(h) {
  const scroller = h.document.querySelector('.ds-virtual-list')
  assert.ok(scroller, 'the fixture must contain .ds-virtual-list')
  const viewport = Number(scroller.dataset.viewportHeight)
  const rowHeight = Number(scroller.dataset.rowHeight)
  const initialScrollTop = Number(scroller.dataset.initialScrollTop)
  const pages = [...h.document.querySelectorAll('template[data-history-page]')]
  let scrollTop = initialScrollTop
  const state = { maxScrollTop: initialScrollTop, topWrites: 0 }
  const scrollHeight = () => viewport + rowHeight * scroller.querySelectorAll('.ds-message').length

  Object.defineProperty(scroller, 'clientHeight', {
    configurable: true,
    get: () => viewport,
  })
  Object.defineProperty(scroller, 'scrollHeight', {
    configurable: true,
    get: scrollHeight,
  })
  Object.defineProperty(scroller, 'scrollTop', {
    configurable: true,
    get: () => scrollTop,
    set: value => {
      if (value === 0) state.topWrites += 1
      scrollTop = Math.max(0, Math.min(scrollHeight() - viewport, value))
      state.maxScrollTop = Math.max(state.maxScrollTop, scrollTop)
      if (scrollTop === 0 && pages.length > 0) {
        scroller.prepend(pages.shift().content.cloneNode(true))
      }
    },
  })

  return { scroller, pages, viewport, rowHeight, initialScrollTop, state }
}

test('the shadow root is closed and page-like synthetic clicks cannot submit', async (t) => {
  const h = createHarness()
  t.after(() => h.dom.window.close())

  assert.equal(h.attachedMode, 'closed')
  assert.equal(h.host.shadowRoot, null, 'closed shadow root must not be exposed to page scripts')
  assert.equal(h.root.host, h.host)

  const { textArea } = await h.openPanel()
  assert.equal(h.byId('dsb-conn').textContent, '✓ Связь с Harness есть')
  assert.doesNotMatch(h.byId('dsb-conn').textContent, /Test session|session-test/,
    'ready status must not reveal the target session title or ID')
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

test('collectLastTexts reads the last request from the .ds-virtual-list fixture and restores scroll', async (t) => {
  const h = createHarness({ fixture: fixture('last-request.html'), fastTimers: true })
  t.after(() => h.dom.window.close())
  const v = installVirtualList(h)
  assert.ok(v.scroller.scrollHeight - v.scroller.clientHeight > v.initialScrollTop,
    'fixture must start above the bottom to exercise the scroll branch')

  const texts = await h.testApi.collectLastTexts()

  assert.equal(texts.request, 'Последний вопрос пользователя')
  assert.equal(texts.answer, 'Предыдущий ответ DeepSeek')
  assert.equal(texts.lastRole, 'Пользователь')
  assert.equal(v.scroller.scrollTop, v.initialScrollTop)
  assert.equal(v.state.maxScrollTop, v.scroller.scrollHeight - v.scroller.clientHeight)
})

test('collectLastTexts reads the last DeepSeek answer from the .ds-assistant-message-main-content fixture', async (t) => {
  const h = createHarness({ fixture: fixture('last-answer.html'), fastTimers: true })
  t.after(() => h.dom.window.close())
  installVirtualList(h)

  const texts = await h.testApi.collectLastTexts()
  const answerLines = texts.answer.split('\n').map(line => line.trim()).filter(Boolean)

  assert.equal(texts.request, 'Последний вопрос пользователя')
  assert.equal(texts.lastRole, 'DeepSeek')
  assert.deepEqual(answerLines, ['Последний ответ DeepSeek', '• Первый пункт', '• Второй пункт'])
})

test('buildTranscript reads roles from .ds-message fixtures and skips template contents', async (t) => {
  const h = createHarness({ fixture: fixture('whole-dialog.html') })
  t.after(() => h.dom.window.close())
  const messages = [...h.document.querySelectorAll('.ds-message')]

  const built = h.testApi.buildTranscript(messages)

  assert.equal(built.count, 2, 'only loaded .ds-message elements belong to the transcript')
  assert.match(built.transcript, /^\[Пользователь\]\nВопрос 3: последний вопрос/)
  assert.match(built.transcript, /\[DeepSeek\]\nОтвет 3: последний ответ DeepSeek$/)
  assert.doesNotMatch(built.transcript, /Вопрос 1|Ответ 1|Вопрос 2|Ответ 2/)
})

test('collectWholeConversation loads older .ds-virtual-list pages and builds the full dialog', async (t) => {
  const h = createHarness({ fixture: fixture('whole-dialog.html'), fastTimers: true })
  t.after(() => h.dom.window.close())
  const v = installVirtualList(h)
  const initialGap = v.scroller.scrollHeight - v.scroller.clientHeight - v.scroller.scrollTop
  assert.equal(v.pages.length, 2)
  assert.equal(h.document.querySelectorAll('.ds-message').length, 2)

  const collected = await h.testApi.collectWholeConversation()

  assert.equal(collected.count, 6)
  assert.equal(v.pages.length, 0, 'both history pages should be loaded')
  assert.equal(h.document.querySelectorAll('.ds-message').length, 6)
  assert.deepEqual(collected, h.testApi.buildTranscript([...h.document.querySelectorAll('.ds-message')]))
  assert.equal(v.state.topWrites, 3, 'two growing passes plus one stable-height pass')
  assert.equal(v.scroller.scrollHeight - v.scroller.clientHeight - v.scroller.scrollTop, initialGap)

  const order = ['Вопрос 1', 'Ответ 1', 'Вопрос 2', 'Ответ 2', 'Вопрос 3', 'Ответ 3']
    .map(marker => collected.transcript.indexOf(marker))
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'messages remain chronological')
  assert.equal((collected.transcript.match(/^\[Пользователь\]$/gm) || []).length, 3)
  assert.equal((collected.transcript.match(/^\[DeepSeek\]$/gm) || []).length, 3)
  assert.match(collected.transcript, /• Первый пункт\n\n• Второй пункт/)
})

test('collectWholeConversation stops after the documented 15 scroll passes', async (t) => {
  const h = createHarness({ fixture: fixture('whole-dialog.html'), fastTimers: true })
  t.after(() => h.dom.window.close())
  const v = installVirtualList(h)
  let height = v.scroller.scrollHeight
  let topWrites = 0
  Object.defineProperty(v.scroller, 'scrollHeight', {
    configurable: true,
    get: () => height,
  })
  Object.defineProperty(v.scroller, 'scrollTop', {
    configurable: true,
    get: () => 0,
    set: value => {
      if (value !== 0) return
      topWrites += 1
      height += 100
    },
  })

  await h.testApi.collectWholeConversation()

  assert.equal(topWrites, 15)
})

test('a selection from the HTML fixture is offered as the selected-text mode', async (t) => {
  const h = createHarness({ fixture: fixture('selection.html') })
  t.after(() => h.dom.window.close())
  const range = h.document.createRange()
  range.selectNodeContents(h.document.getElementById('selected-fragment'))
  const selection = h.window.getSelection()
  selection.removeAllRanges()
  selection.addRange(range)

  const { textArea } = await h.openPanel()

  assert.equal(h.byId('dsb-mode').value, 'selection')
  assert.equal(h.byId('dsb-mode-sel').hidden, false)
  assert.equal(textArea.value, 'Выделенная фраза из ответа DeepSeek для передачи.')
  assert.match(h.byId('dsb-meta').textContent, /^Выделенный текст · 49 символов/)
})
