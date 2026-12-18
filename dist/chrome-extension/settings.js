export const LOOPBACK_ENDPOINT_HINT = 'Разрешён только http://127.0.0.1:<порт> или http://localhost:<порт>.'

export function parseLoopbackEndpoint(raw) {
  let url
  try {
    url = new URL(String(raw ?? '').trim())
  } catch {
    return { ok: false, message: `Некорректный адрес. ${LOOPBACK_ENDPOINT_HINT}` }
  }
  if (url.protocol !== 'http:') {
    return { ok: false, message: `Нужен HTTP-адрес. ${LOOPBACK_ENDPOINT_HINT}` }
  }
  if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') {
    return { ok: false, message: `Токен нельзя отправлять на внешний адрес. ${LOOPBACK_ENDPOINT_HINT}` }
  }
  if (!url.port) {
    return { ok: false, message: `Укажите порт явно. ${LOOPBACK_ENDPOINT_HINT}` }
  }
  if (url.username || url.password || url.search || url.hash || (url.pathname !== '/' && url.pathname !== '')) {
    return { ok: false, message: `Адрес должен состоять только из схемы, хоста и порта. ${LOOPBACK_ENDPOINT_HINT}` }
  }
  return { ok: true, endpoint: url.origin }
}

export function validateToken(raw) {
  const token = String(raw ?? '').trim()
  if (new TextEncoder().encode(token).length < 32) {
    return { ok: false, message: 'Токен должен быть не короче 32 байт (64 hex-символа).' }
  }
  if (!/^[0-9a-f]{64,}$/i.test(token) || new Set(token.toLowerCase()).size < 10) {
    return { ok: false, message: 'Токен должен состоять из 64+ случайных hex-символов (минимум 10 разных цифр).' }
  }
  return { ok: true, token }
}
