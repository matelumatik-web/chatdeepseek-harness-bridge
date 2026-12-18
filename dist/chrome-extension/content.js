/*
 * ChatDeepSeek → DeepSeek Harness bridge (page half).
 *
 * Adds a floating «→ Harness» button to chat.deepseek.com. It reads the loaded
 * DeepSeek conversation (scrolling through its virtual list when necessary),
 * lets the user review/edit the text, then asks the service worker to POST it
 * to the local DSH bridge endpoint.
 */
(() => {
  'use strict'

  if (window.top !== window) return

  const HOST_ID = 'dsh-chatdeepseek-bridge-host'
  if (document.getElementById(HOST_ID)) return

  const host = document.createElement('div')
  host.id = HOST_ID
  host.style.cssText = 'all: initial; position: fixed; left: 0; top: 0; width: 0; height: 0; z-index: 2147483647;'
  document.documentElement.appendChild(host)
  const root = host.attachShadow({ mode: 'closed' })

  root.innerHTML = `
    <style>
      :host { all: initial; }
      [hidden] { display: none !important; }
      * { box-sizing: border-box; }
      #dsb-fab, #dsb-panel, #dsb-panel * {
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      }
      #dsb-fab {
        position: fixed; right: 22px; bottom: 100px; z-index: 2147483647;
        border: 0; border-radius: 999px; padding: 10px 16px;
        font-size: 13px; font-weight: 600; line-height: 1;
        background: #4d6bfe; color: #fff; cursor: pointer;
        box-shadow: 0 4px 16px rgba(35, 60, 180, .35);
      }
      #dsb-fab:hover { background: #3e5aec; }
      #dsb-panel {
        position: fixed; right: 22px; bottom: 100px; z-index: 2147483647;
        width: 460px; max-width: calc(100vw - 32px); max-height: min(78vh, 760px);
        display: flex; flex-direction: column; gap: 8px; padding: 14px;
        border-radius: 14px; border: 1px solid rgba(0, 0, 0, .14);
        background: #ffffff; color: #1c1c1c;
        box-shadow: 0 16px 48px rgba(0, 0, 0, .28);
        font-size: 13px; line-height: 1.35;
      }
      .dsb-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
      .dsb-title { font-size: 15px; font-weight: 700; }
      #dsb-close {
        border: 0; background: transparent; color: inherit; font-size: 22px; line-height: 1;
        width: 28px; height: 28px; border-radius: 6px; cursor: pointer; padding: 0;
      }
      #dsb-close:hover { background: rgba(0, 0, 0, .08); }
      .dsb-sub { opacity: .72; }
      #dsb-conn { padding: 6px 8px; border-radius: 8px; background: rgba(0, 0, 0, .045); font-size: 12px; white-space: pre-wrap; }
      #dsb-conn[data-kind="ok"] { color: #0b6b35; background: rgba(24, 140, 70, .10); }
      #dsb-conn[data-kind="warn"] { color: #8a5a00; background: rgba(190, 130, 0, .13); }
      #dsb-conn[data-kind="error"] { color: #a3251b; background: rgba(200, 48, 34, .10); }
      .dsb-connrow { display: flex; gap: 6px; align-items: stretch; }
      .dsb-connrow #dsb-conn { flex: 1; }
      #dsb-recheck { border: 1px solid rgba(0, 0, 0, .2); border-radius: 8px; background: transparent; color: inherit; cursor: pointer; font-size: 14px; padding: 0 8px; }
      #dsb-recheck:hover { background: rgba(0, 0, 0, .06); }
      .dsb-access { padding: 6px 8px; border-radius: 8px; background: rgba(190, 130, 0, .13); color: #8a5a00; font-size: 12px; }
      #dsb-meta { font-size: 12px; opacity: .75; min-height: 16px; }
      .dsb-check { display: flex; align-items: center; gap: 6px; font-size: 12px; cursor: pointer; }
      .dsb-moderow { display: flex; align-items: center; gap: 8px; font-size: 12px; }
      #dsb-mode {
        flex: 1 1 auto; font: inherit; border: 1px solid #c8cfd9; border-radius: 8px;
        padding: 5px 6px; background: #fbfbfd; color: inherit;
      }
      #dsb-text {
        width: 100%; flex: 1 1 auto; min-height: 180px; max-height: 46vh;
        resize: vertical; border: 1px solid #c8cfd9; border-radius: 8px;
        padding: 8px; background: #fbfbfd; color: inherit;
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 12px; line-height: 1.45; white-space: pre-wrap;
      }
      #dsb-text:disabled { opacity: .6; }
      .dsb-actions { display: flex; gap: 8px; align-items: center; }
      .dsb-actions button { font-size: 13px; font-weight: 600; padding: 8px 12px; border-radius: 8px; cursor: pointer; border: 1px solid transparent; }
      #dsb-send { background: #4d6bfe; color: #fff; }
      #dsb-send:hover { background: #3e5aec; }
      #dsb-send:disabled { background: #aeb9e8; cursor: default; }
      #dsb-cancel { background: transparent; color: inherit; border-color: rgba(0, 0, 0, .22); }
      #dsb-cancel:hover { background: rgba(0, 0, 0, .06); }
      #dsb-result { font-size: 12px; white-space: pre-wrap; }
      #dsb-result[data-kind="ok"] { color: #0b6b35; font-weight: 600; }
      #dsb-result[data-kind="error"] { color: #a3251b; white-space: pre-wrap; }
      #dsb-result[data-kind="warn"] { color: #8a5a00; white-space: pre-wrap; }
      .dsb-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; font-size: 11px; opacity: .68; }
      #dsb-options { border: 0; background: transparent; padding: 0; color: #4d6bfe; cursor: pointer; font-size: 11px; text-decoration: underline; }
      @media (prefers-color-scheme: dark) {
        #dsb-panel { background: #202226; color: #eceef3; border-color: rgba(255, 255, 255, .14); }
        #dsb-conn { background: rgba(255, 255, 255, .06); }
        #dsb-text { background: #17191d; border-color: #454b57; }
        #dsb-mode { background: #17191d; border-color: #454b57; }
        #dsb-cancel { border-color: rgba(255, 255, 255, .25); }
        #dsb-close:hover, #dsb-cancel:hover { background: rgba(255, 255, 255, .10); }
        #dsb-options { color: #93a6ff; }
      }
    </style>

    <button id="dsb-fab" type="button" title="Передать запрос в DeepSeek Harness">→ Harness</button>

    <section id="dsb-panel" role="dialog" aria-label="Передать запрос в DeepSeek Harness" hidden>
      <div class="dsb-head">
        <div class="dsb-title">→ DeepSeek Harness</div>
        <button id="dsb-close" type="button" aria-label="Закрыть">×</button>
      </div>
      <div class="dsb-sub" id="dsb-sub">Проверьте текст — он уйдёт в рабочую сессию Harness.</div>
      <div class="dsb-connrow">
        <div id="dsb-conn" role="status">Проверяю связь с Harness…</div>
        <button id="dsb-recheck" type="button" title="Проверить связь снова" aria-label="Проверить связь снова">↻</button>
      </div>
      <div id="dsb-access" class="dsb-access" hidden></div>
      <div class="dsb-moderow">
        <label for="dsb-mode">Передать:</label>
        <select id="dsb-mode">
          <option value="last">последний запрос</option>
          <option value="answer">последний ответ DeepSeek</option>
          <option value="all">весь диалог</option>
          <option value="selection" id="dsb-mode-sel" hidden>выделенный текст</option>
        </select>
      </div>
      <div id="dsb-meta"></div>
      <textarea id="dsb-text" spellcheck="false" placeholder="Текст запроса…" disabled></textarea>
      <div class="dsb-actions">
        <button id="dsb-send" type="button" disabled>Передать в Harness</button>
        <button id="dsb-cancel" type="button">Отмена</button>
      </div>
      <div id="dsb-result" role="status" aria-live="polite"></div>
      <div class="dsb-foot">
        <span>Запросы идут в одну и ту же сессию Harness</span>
        <button id="dsb-options" type="button">Настройки…</button>
      </div>
    </section>
  `

  const fab = root.getElementById('dsb-fab')
  const panel = root.getElementById('dsb-panel')
  const closeBtn = root.getElementById('dsb-close')
  const cancelBtn = root.getElementById('dsb-cancel')
  const connEl = root.getElementById('dsb-conn')
  const metaEl = root.getElementById('dsb-meta')
  const modeSel = root.getElementById('dsb-mode')
  const modeSelOption = root.getElementById('dsb-mode-sel')
  const textArea = root.getElementById('dsb-text')
  const sendBtn = root.getElementById('dsb-send')
  const resultEl = root.getElementById('dsb-result')
  const optionsBtn = root.getElementById('dsb-options')
  const subEl = root.getElementById('dsb-sub')
  const accessEl = root.getElementById('dsb-access')
  const recheckBtn = root.getElementById('dsb-recheck')
  const defaultSubText = subEl.textContent

  let selectionText = ''
  let lastRequestText = ''
  let lastAnswerText = ''
  let dialogTranscript = ''
  let dialogCount = 0
  let dialogLoaded = false
  let pendingCollect = 0
  let busy = false
  let completed = false
  let uncertainDelivery = null
  let connectionState = 'checking'
  let connectionSequence = 0

  function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms))
  }

  async function sendMessage(message) {
    try {
      const response = await chrome.runtime.sendMessage(message)
      return response || { ok: false, message: 'Пустой ответ расширения.' }
    } catch (error) {
      return { ok: false, message: (error && error.message) || String(error) }
    }
  }

  function setConnection(text, kind) {
    connEl.textContent = text
    connEl.dataset.kind = kind || ''
  }

  function setResult(text, kind) {
    resultEl.textContent = text || ''
    resultEl.dataset.kind = kind || ''
  }

  function isTrustedPanelEvent(event) {
    return event.isTrusted === true
      && typeof event.composedPath === 'function'
      && event.composedPath().includes(root)
  }

  function updateSend() {
    if (uncertainDelivery) {
      sendBtn.disabled = busy
      return
    }
    if (completed) {
      sendBtn.disabled = busy
      return
    }
    sendBtn.disabled = busy || connectionState !== 'ok'
      || textArea.disabled || textArea.value.trim().length === 0
  }

  function renderedTextOf(el) {
    const text = (el.innerText || '').trim()
    const lists = [...el.querySelectorAll('ol, ul')]
      .filter(list => !list.parentElement.closest('ol, ul'))
    let cursor = 0
    const parts = []
    for (const list of lists) {
      const listText = (list.innerText || '').trim()
      if (!listText) continue
      const at = text.indexOf(listText, cursor)
      if (at < 0) continue
      const ordered = list.tagName === 'OL'
      const start = Number.parseInt(list.getAttribute('start') || '1', 10)
      let index = Number.isFinite(start) ? start : 1
      const items = [...list.children]
        .filter(child => child.tagName === 'LI')
        .map(li => {
          const prefix = ordered ? `${index++}. ` : '• '
          const text = (li.innerText || li.textContent || '').trim()
          return prefix + text.replace(/\n/g, '\n  ')
        })
      if (items.length === 0) continue
      parts.push(text.slice(cursor, at), items.join('\n\n'))
      cursor = at + listText.length
    }
    if (parts.length === 0) return text
    parts.push(text.slice(cursor))
    return parts.join('').trim()
  }

  function messageTextOf(el) {
    const main = el.querySelector('.ds-assistant-message-main-content')
    if (main) {
      const text = renderedTextOf(main)
      return text ? { role: 'DeepSeek', text } : null
    }
    const text = renderedTextOf(el)
    return text ? { role: 'Пользователь', text } : null
  }

  function buildTranscript(messages) {
    const parts = []
    for (const el of messages) {
      const entry = messageTextOf(el)
      if (entry) parts.push(`[${entry.role}]\n${entry.text}`)
    }
    return { transcript: parts.join('\n\n'), count: parts.length }
  }

  function composePrompt(transcript) {
    return transcript
  }

  function lastTextsFromDom() {
    const messages = [...document.querySelectorAll('.ds-message')]
    const result = { request: '', answer: '', lastRole: '' }
    for (let i = messages.length - 1; i >= 0; i--) {
      const entry = messageTextOf(messages[i])
      if (!entry) continue
      if (!result.lastRole) result.lastRole = entry.role
      if (entry.role === 'Пользователь' && !result.request) result.request = entry.text
      if (entry.role === 'DeepSeek' && !result.answer) result.answer = entry.text
      if (result.request && result.answer) break
    }
    return result
  }

  async function collectLastTexts() {
    const scroller = document.querySelector('.ds-virtual-list')
    if (!scroller) return lastTextsFromDom()
    const gapFromBottom = scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop
    if (gapFromBottom <= 4) return lastTextsFromDom()
    const previousTop = scroller.scrollTop
    scroller.scrollTop = scroller.scrollHeight
    await sleep(600)
    const texts = lastTextsFromDom()
    scroller.scrollTop = previousTop
    return texts
  }

  async function collectWholeConversation() {
    const scroller = document.querySelector('.ds-virtual-list')
    if (!scroller) {
      return buildTranscript([...document.querySelectorAll('.ds-message')])
    }

    const gapFromBottom = scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop
    let previousHeight = -1
    for (let pass = 0; pass < 15; pass++) {
      scroller.scrollTop = 0
      await sleep(pass === 0 ? 700 : 500)
      const height = scroller.scrollHeight
      if (height === previousHeight) break
      previousHeight = height
    }
    await sleep(100)

    const result = buildTranscript([...document.querySelectorAll('.ds-message')])
    scroller.scrollTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight - gapFromBottom)
    return result
  }

  function setModeMeta() {
    if (modeSel.value === 'all') {
      metaEl.textContent = dialogLoaded
        ? (dialogCount > 0
            ? `Весь диалог: ${dialogCount} сообщений · ${dialogTranscript.length.toLocaleString('ru-RU')} символов`
            : 'Сообщения не найдены. Откройте чат или вставьте текст вручную.')
        : 'Читаю всю историю чата…'
    } else if (modeSel.value === 'selection') {
      metaEl.textContent = `Выделенный текст · ${selectionText.length.toLocaleString('ru-RU')} символов`
    } else if (modeSel.value === 'answer') {
      metaEl.textContent = lastAnswerText
        ? `Последний ответ DeepSeek · ${lastAnswerText.length.toLocaleString('ru-RU')} символов`
        : 'Последний ответ DeepSeek не найден. Выберите «весь диалог» или вставьте текст вручную.'
    } else {
      metaEl.textContent = lastRequestText
        ? `Последний запрос · ${lastRequestText.length.toLocaleString('ru-RU')} символов`
        : 'Последний запрос не найден. Выберите «весь диалог» или вставьте текст вручную.'
    }
  }

  function applyMode() {
    const transcript = modeSel.value === 'all'
      ? dialogTranscript
      : modeSel.value === 'selection'
        ? selectionText
        : modeSel.value === 'answer' ? lastAnswerText : lastRequestText
    textArea.value = composePrompt(transcript, modeSel.value)
    setModeMeta()
    updateSend()
  }

  async function loadWholeDialog() {
    if (dialogLoaded) return
    const sequence = pendingCollect
    modeSel.disabled = true
    textArea.disabled = true
    setModeMeta()
    updateSend()
    try {
      const collected = await collectWholeConversation()
      if (sequence !== pendingCollect) return
      dialogTranscript = collected.transcript
      dialogCount = collected.count
      dialogLoaded = true
    } catch (error) {
      if (sequence !== pendingCollect) return
      modeSel.disabled = false
      textArea.disabled = false
      modeSel.value = 'last'
      applyMode()
      setResult('Не удалось прочитать весь диалог: ' + ((error && error.message) || String(error)), 'error')
      return
    }
    modeSel.disabled = false
    textArea.disabled = false
    applyMode()
  }

  async function collect() {
    const sequence = ++pendingCollect
    metaEl.textContent = 'Читаю последнее сообщение…'
    textArea.disabled = true
    modeSel.disabled = true
    lastRequestText = ''
    lastAnswerText = ''
    dialogTranscript = ''
    dialogCount = 0
    dialogLoaded = false
    updateSend()
    try {
      const texts = await collectLastTexts()
      if (sequence !== pendingCollect) return
      lastRequestText = texts.request
      lastAnswerText = texts.answer
      if (modeSel.value !== 'selection') {
        modeSel.value = texts.lastRole === 'DeepSeek' ? 'answer' : 'last'
      }
    } catch (error) {
      if (sequence !== pendingCollect) return
      metaEl.textContent = 'Не удалось прочитать чат: ' + ((error && error.message) || String(error))
    }
    if (sequence !== pendingCollect) return
    modeSel.disabled = false
    textArea.disabled = false
    applyMode()
  }

  async function refreshConnection() {
    const sequence = ++connectionSequence
    connectionState = 'checking'
    setConnection('Проверяю связь с Harness…', '')
    accessEl.hidden = true
    updateSend()
    const status = await sendMessage({ type: 'dsb/status' })
    if (sequence !== connectionSequence) return
    if (status.ready) {
      const session = status.session || {}
      const sessionLabel = session.title || session.id || 'целевая сессия'
      setConnection(`✓ Связь с Harness есть · сессия «${sessionLabel}»`, 'ok')
      connectionState = 'ok'
      accessEl.hidden = true
    } else if (typeof status.ready === 'boolean') {
      const reason = status.listenError
        || (status.session && status.session.archived
          ? 'Целевая сессия Harness в архиве — верните её или укажите другую в настройках плагина.'
          : (status.sessionError || 'Целевая сессия Harness не найдена — проверьте sessionId в настройках плагина.'))
      setConnection('⚠ ' + reason, 'warn')
      connectionState = 'warn'
    } else {
      setConnection('✗ ' + (status.message || 'Harness не отвечает.'), 'error')
      connectionState = 'error'
    }
    updateSend()
  }

  async function openPanel() {
    panel.hidden = false
    fab.hidden = true

    if (uncertainDelivery) {
      textArea.value = uncertainDelivery.text
      textArea.disabled = true
      modeSel.disabled = true
      cancelBtn.textContent = 'Закрыть'
      subEl.textContent = 'Доставка запроса не подтверждена.'
      metaEl.textContent = `Ожидает подтверждения · ${uncertainDelivery.text.length.toLocaleString('ru-RU')} символов`
      setResult(
        uncertainDelivery.checked
          ? 'Harness не подтвердил получение запроса. Можно повторить с тем же ID — дубль не создастся.'
          : 'Доставка запроса неизвестна. Нажмите «Проверить доставку».',
        'warn',
      )
      sendBtn.textContent = uncertainDelivery.checked ? 'Повторить с тем же ID' : 'Проверить доставку'
      sendBtn.title = uncertainDelivery.checked
        ? 'Повторить с тем же clientRequestId'
        : 'Проверить, принял ли Harness этот запрос'
      busy = false
      completed = false
      updateSend()
      closeBtn.focus()
      void refreshConnection()
      return
    }

    selectionText = ((window.getSelection && window.getSelection().toString()) || '').trim()
    const hasSelection = selectionText.length >= 5
    modeSelOption.hidden = !hasSelection
    modeSelOption.textContent = `выделенный текст (${selectionText.length.toLocaleString('ru-RU')} симв.)`
    modeSel.value = hasSelection ? 'selection' : 'last'
    modeSel.disabled = false

    setResult('', '')
    sendBtn.textContent = 'Передать в Harness'
    sendBtn.title = ''
    busy = false
    completed = false
    subEl.textContent = defaultSubText
    cancelBtn.textContent = 'Отмена'
    textArea.disabled = true
    closeBtn.focus()
    void refreshConnection()
    await collect()
  }

  function closePanel() {
    pendingCollect++
    panel.hidden = true
    fab.hidden = false
  }

  function showUncertainDelivery() {
    completed = false
    textArea.disabled = true
    modeSel.disabled = true
    cancelBtn.textContent = 'Закрыть'
    subEl.textContent = 'Доставка запроса не подтверждена.'
    metaEl.textContent = `Ожидает подтверждения · ${uncertainDelivery.text.length.toLocaleString('ru-RU')} символов`
    sendBtn.textContent = uncertainDelivery.checked ? 'Повторить с тем же ID' : 'Проверить доставку'
    sendBtn.title = uncertainDelivery.checked
      ? 'Повторить с тем же clientRequestId'
      : 'Проверить, принял ли Harness этот запрос'
    setResult(
      uncertainDelivery.checked
        ? 'Harness не подтвердил получение запроса. Можно повторить с тем же ID — дубль не создастся.'
        : 'Доставка запроса неизвестна. Нажмите «Проверить доставку».',
      'warn',
    )
    updateSend()
  }

  async function sendHandoff(clientRequestId, text) {
    busy = true
    sendBtn.textContent = 'Передаю…'
    sendBtn.title = ''
    updateSend()
    setResult('Передаю в сессию Harness…', '')
    const response = await sendMessage({
      type: 'dsb/handoff',
      payload: {
        clientRequestId,
        text,
        title: document.title,
        source: { url: location.href, title: document.title },
      },
    })
    busy = false
    if (response.ok && response.sessionId) {
      uncertainDelivery = null
      completed = true
      textArea.disabled = true
      modeSel.disabled = true
      cancelBtn.textContent = 'Закрыть'
      subEl.textContent = 'Передано в сессию Harness. Открываю окно Harness…'
      const warnings = Array.isArray(response.warnings) && response.warnings.length > 0
      setResult(
        warnings
          ? 'Передано в сессию Harness. Замечания: ' + response.warnings.join('; ')
          : 'Передано в сессию Harness — она уже получила запрос.',
        warnings ? 'warn' : 'ok',
      )
      updateSend()
      await closeAndActivate()
      return
    }
    if (response.deliveryUnknown) {
      uncertainDelivery = {
        clientRequestId: typeof response.clientRequestId === 'string' ? response.clientRequestId : clientRequestId,
        text,
        checked: false,
      }
      showUncertainDelivery()
      return
    }
    sendBtn.textContent = 'Передать в Harness'
    const message = response.message || 'Не удалось передать запрос.'
    setResult(`${message}${response.sessionId ? `\nСессия: ${response.sessionId}` : ''}`, 'error')
    updateSend()
  }

  async function submit() {
    if (busy || completed || uncertainDelivery || connectionState !== 'ok') return
    const text = textArea.value.trim()
    if (!text) return
    await sendHandoff(crypto.randomUUID(), text)
  }

  async function checkDelivery() {
    if (busy || !uncertainDelivery) return
    busy = true
    sendBtn.textContent = 'Проверяю доставку…'
    updateSend()
    const response = await sendMessage({
      type: 'dsb/status',
      clientRequestId: uncertainDelivery.clientRequestId,
    })
    busy = false
    const delivery = response.delivery
    if (delivery && delivery.state === 'accepted') {
      completed = true
      uncertainDelivery = null
      textArea.disabled = true
      modeSel.disabled = true
      cancelBtn.textContent = 'Закрыть'
      subEl.textContent = 'Доставка подтверждена. Открываю окно Harness…'
      sendBtn.textContent = 'Открыть Harness'
      sendBtn.title = 'Открыть окно DeepSeek Harness'
      setResult('Доставка подтверждена — запрос уже в сессии Harness.', 'ok')
      updateSend()
      await closeAndActivate()
      return
    }
    if (delivery && delivery.state === 'pending') {
      uncertainDelivery.checked = false
      setResult('Harness ещё обрабатывает запрос. Проверьте доставку снова через несколько секунд.', '')
      sendBtn.textContent = 'Проверить доставку'
      updateSend()
      return
    }
    if (delivery && delivery.state === 'unknown') {
      uncertainDelivery.checked = true
      setResult('Harness не подтвердил получение запроса. Можно повторить с тем же ID — дубль не создастся.', 'warn')
      sendBtn.textContent = 'Повторить с тем же ID'
      updateSend()
      return
    }
    sendBtn.textContent = 'Проверить доставку'
    setResult('Не удалось проверить доставку: ' + (response.message || 'неизвестная ошибка'), 'error')
    updateSend()
  }

  async function retryUncertainDelivery() {
    if (busy || !uncertainDelivery || !uncertainDelivery.checked) return
    await sendHandoff(uncertainDelivery.clientRequestId, uncertainDelivery.text)
  }

  async function closeAndActivate() {
    if (busy || !completed) return
    busy = true
    sendBtn.textContent = 'Открываю Harness…'
    sendBtn.title = ''
    updateSend()
    const response = await sendMessage({ type: 'dsb/activate' })
    busy = false
    if (!response.ok) {
      sendBtn.textContent = 'Открыть Harness'
      sendBtn.title = 'Открыть окно DeepSeek Harness'
      subEl.textContent = 'Запрос передан в сессию Harness. Нажмите «Открыть Harness», чтобы вывести окно на передний план.'
      updateSend()
      setResult(
        'Запрос передан, но не удалось открыть окно Harness: '
          + (response.message || 'неизвестная ошибка'),
        'warn',
      )
      return
    }
    closePanel()
  }

  fab.addEventListener('mousedown', event => event.preventDefault())
  fab.addEventListener('click', event => {
    if (!isTrustedPanelEvent(event)) return
    void openPanel()
  })
  closeBtn.addEventListener('click', event => {
    if (!isTrustedPanelEvent(event)) return
    closePanel()
  })
  cancelBtn.addEventListener('click', event => {
    if (!isTrustedPanelEvent(event)) return
    closePanel()
  })
  modeSel.addEventListener('change', event => {
    if (!isTrustedPanelEvent(event)) return
    if (modeSel.value === 'all' && !dialogLoaded) {
      void loadWholeDialog()
      return
    }
    applyMode()
  })
  textArea.addEventListener('input', updateSend)
  sendBtn.addEventListener('click', event => {
    if (!isTrustedPanelEvent(event)) return
    if (uncertainDelivery) {
      if (uncertainDelivery.checked) void retryUncertainDelivery()
      else void checkDelivery()
    } else if (completed) void closeAndActivate()
    else void submit()
  })
  recheckBtn.addEventListener('click', event => {
    if (!isTrustedPanelEvent(event)) return
    void refreshConnection()
  })
  optionsBtn.addEventListener('click', event => {
    if (!isTrustedPanelEvent(event)) return
    void sendMessage({ type: 'dsb/options' })
  })
  window.addEventListener('keydown', event => {
    if (event.isTrusted === true && event.key === 'Escape' && !panel.hidden) closePanel()
  }, true)

  // Test-only access to the pure DOM readers. Content scripts run in an isolated
  // world, and production never sets this flag.
  if (globalThis.__DSH_CHAT_BRIDGE_TEST__ === true) {
    Object.defineProperty(globalThis, '__dshChatBridgeTest', {
      configurable: true,
      value: Object.freeze({ collectLastTexts, buildTranscript, collectWholeConversation }),
    })
  }
})()
