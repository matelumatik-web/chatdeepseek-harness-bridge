import { DEFAULT_SETTINGS } from './config.js'
import { parseLoopbackEndpoint, validateToken } from './settings.js'

const SETTINGS_KEY = 'dshChatBridge.settings'
const STATUS_PATH = '/chatdeepseek-bridge/status'
const HANDOFF_PATH = '/chatdeepseek-bridge/handoff'
const ACTIVATE_PATH = '/chatdeepseek-bridge/activate'
const REQUEST_TIMEOUT_MS = 35_000

async function getSettings() {
  const stored = await chrome.storage.local.get(SETTINGS_KEY)
  const saved = stored[SETTINGS_KEY] || {}
  const endpointCheck = parseLoopbackEndpoint(saved.endpoint || DEFAULT_SETTINGS.endpoint)
  if (!endpointCheck.ok) return { error: endpointCheck.message }
  const tokenCheck = validateToken(saved.token)
  if (!tokenCheck.ok) return { error: tokenCheck.message }
  return { endpoint: endpointCheck.endpoint, token: tokenCheck.token }
}

function unreachableMessage(error) {
  const detail = error && error.message ? error.message : String(error)
  return `Harness недоступен по этому адресу (${detail}). Проверьте, что DeepSeek Harness запущен, плагин «Мост ChatDeepSeek» включён, а адрес в настройках расширения совпадает.`
}

function bodyOf(data) {
  return data && typeof data === 'object' && !Array.isArray(data) ? data : {}
}

async function getStatus(clientRequestId) {
  const settings = await getSettings()
  if (settings.error) return { ok: false, message: settings.error }
  const { endpoint, token } = settings
  let response
  try {
    const query = typeof clientRequestId === 'string' && clientRequestId
      ? `?clientRequestId=${encodeURIComponent(clientRequestId)}`
      : ''
    response = await fetch(`${endpoint}${STATUS_PATH}${query}`, {
      method: 'GET',
      headers: { 'x-dsh-bridge-token': token },
      cache: 'no-store',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
  } catch (error) {
    return { ok: false, unreachable: true, message: unreachableMessage(error) }
  }
  let data = null
  try { data = await response.json() } catch {}
  const body = bodyOf(data)
  if (!response.ok) {
    return {
      ...body,
      ok: false,
      status: response.status,
      message: response.status === 401
        ? 'Harness отклонил токен. Сверьте токен в настройках расширения и в конфигурации плагина.'
        : (body.message || `Harness ответил HTTP ${response.status}.`),
    }
  }
  return data || { ok: false, message: 'Пустой ответ Harness.' }
}

async function handoff(payload) {
  if (!payload || typeof payload.text !== 'string' || !payload.text.trim()) {
    return { ok: false, message: 'Пустой текст для передачи.' }
  }
  if (typeof payload.clientRequestId !== 'string' || !payload.clientRequestId.trim()) {
    return { ok: false, message: 'Не удалось сформировать идентификатор запроса.' }
  }
  const settings = await getSettings()
  if (settings.error) return { ok: false, message: settings.error }
  const { endpoint, token } = settings
  const clientRequestId = payload.clientRequestId
  let response
  try {
    response = await fetch(`${endpoint}${HANDOFF_PATH}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-dsh-bridge-token': token,
      },
      body: JSON.stringify(payload),
      cache: 'no-store',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
  } catch (error) {
    return {
      ok: false,
      unreachable: true,
      deliveryUnknown: true,
      clientRequestId,
      message: unreachableMessage(error),
    }
  }
  let data = null
  try { data = await response.json() } catch {}
  const body = bodyOf(data)
  if (!response.ok) {
    const deliveryUnknown = response.status >= 500 || body.deliveryUnknown === true
    return {
      ...body,
      ok: false,
      status: response.status,
      clientRequestId: typeof body.clientRequestId === 'string' ? body.clientRequestId : clientRequestId,
      deliveryUnknown,
      message: response.status === 401
        ? 'Harness отклонил токен. Сверьте токен в настройках расширения и в конфигурации плагина.'
        : (body.message || `Harness ответил HTTP ${response.status}.`),
    }
  }
  return data
    ? { ...data, clientRequestId: typeof data.clientRequestId === 'string' ? data.clientRequestId : clientRequestId }
    : { ok: false, message: 'Пустой ответ Harness.', clientRequestId }
}

async function activate() {
  const settings = await getSettings()
  if (settings.error) return { ok: false, message: settings.error }
  const { endpoint, token } = settings
  let response
  try {
    response = await fetch(`${endpoint}${ACTIVATE_PATH}`, {
      method: 'POST',
      headers: { 'x-dsh-bridge-token': token },
      cache: 'no-store',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
  } catch (error) {
    return { ok: false, unreachable: true, message: unreachableMessage(error) }
  }
  let data = null
  try { data = await response.json() } catch {}
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      message: (bodyOf(data).message) || `Harness ответил HTTP ${response.status}.`,
    }
  }
  return data || { ok: false, message: 'Пустой ответ Harness.' }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== 'object') return

  if (message.type === 'dsb/status') {
    getStatus(message.clientRequestId).then(sendResponse).catch(error => sendResponse({ ok: false, message: String(error) }))
    return true
  }

  if (message.type === 'dsb/handoff') {
    handoff(message.payload).then(sendResponse).catch(error => sendResponse({ ok: false, message: String(error) }))
    return true
  }

  if (message.type === 'dsb/activate') {
    activate().then(sendResponse).catch(error => sendResponse({ ok: false, message: String(error) }))
    return true
  }

  if (message.type === 'dsb/options') {
    chrome.runtime.openOptionsPage()
    sendResponse({ ok: true })
    return
  }
})

chrome.action.onClicked.addListener(() => {
  chrome.runtime.openOptionsPage()
})
