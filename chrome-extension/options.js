import { DEFAULT_SETTINGS } from './config.js'
import { LOOPBACK_ENDPOINT_HINT, parseLoopbackEndpoint, validateToken } from './settings.js'

const SETTINGS_KEY = 'dshChatBridge.settings'

const endpointEl = document.getElementById('endpoint')
const tokenEl = document.getElementById('token')
const statusEl = document.getElementById('status')
const saveBtn = document.getElementById('save')
const testBtn = document.getElementById('test')
const defaultsBtn = document.getElementById('defaults')

function show(text, kind) {
  statusEl.textContent = text || ''
  statusEl.className = kind || ''
}

async function load() {
  const stored = await chrome.storage.local.get(SETTINGS_KEY)
  const saved = stored[SETTINGS_KEY] || {}
  endpointEl.value = saved.endpoint || DEFAULT_SETTINGS.endpoint
  tokenEl.value = saved.token || ''
}

async function save() {
  const endpointCheck = parseLoopbackEndpoint(endpointEl.value)
  if (!endpointCheck.ok) {
    show(endpointCheck.message, 'error')
    return false
  }
  const tokenCheck = validateToken(tokenEl.value)
  if (!tokenCheck.ok) {
    show(tokenCheck.message, 'error')
    return false
  }
  const settings = { endpoint: endpointCheck.endpoint, token: tokenCheck.token }
  await chrome.storage.local.set({ [SETTINGS_KEY]: settings })
  endpointEl.value = settings.endpoint
  tokenEl.value = settings.token
  show('Сохранено.', 'ok')
  return true
}

async function test() {
  show('Проверяю связь…', '')
  let response
  try {
    response = await chrome.runtime.sendMessage({ type: 'dsb/status' })
  } catch (error) {
    show('Нет связи с service worker расширения: ' + ((error && error.message) || String(error)), 'error')
    return
  }
  if (response && response.ready) {
    const session = response.session || {}
    show(`✓ Связь есть. Плагин: ${response.plugin} ${response.version || ''}\nСессия: ${session.title || session.id}\nID сессии: ${session.id}`, 'ok')
  } else if (response && typeof response.ready === 'boolean') {
    const session = response.session || {}
    const why = response.listenError
      || response.sessionError
      || (session.id
        ? (session.archived ? 'текущая сессия в архиве' : 'текущая сессия не найдена')
        : 'в DeepSeek Harness не открыта сессия')
    show(`Плагин отвечает, но мост не готов: ${why}.${session.id ? `\nID сессии: ${session.id}` : ''}`, 'error')
  } else {
    show((response && response.message) || 'Harness не отвечает.', 'error')
  }
}

saveBtn.addEventListener('click', () => { void save() })
testBtn.addEventListener('click', async () => {
  if (await save()) await test()
})
defaultsBtn.addEventListener('click', () => {
  endpointEl.value = DEFAULT_SETTINGS.endpoint
  show(`Подставлен адрес по умолчанию. Токен не изменён. ${LOOPBACK_ENDPOINT_HINT}`, '')
})
load()
