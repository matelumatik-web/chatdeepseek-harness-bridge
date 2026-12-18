import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { DEFAULT_SETTINGS } from '../chrome-extension/config.js'
import { parseLoopbackEndpoint, validateToken } from '../chrome-extension/settings.js'

test('extension defaults no longer contain a shared secret', () => {
  assert.deepEqual(DEFAULT_SETTINGS, { endpoint: 'http://127.0.0.1:52723' })
  assert.equal('token' in DEFAULT_SETTINGS, false)
})

test('endpoint validation accepts only explicit loopback origins', () => {
  assert.deepEqual(parseLoopbackEndpoint('http://127.0.0.1:52723'), { ok: true, endpoint: 'http://127.0.0.1:52723' })
  assert.deepEqual(parseLoopbackEndpoint(' http://localhost:52723/ '), { ok: true, endpoint: 'http://localhost:52723' })

  for (const value of [
    'https://127.0.0.1:52723',
    'http://192.168.1.10:52723',
    'http://localhost.evil.example:52723',
    'http://127.0.0.1:52723/path',
    'http://user@127.0.0.1:52723',
    'http://127.0.0.1:52723?x=1',
    'http://127.0.0.1',
    'not a URL',
    '',
  ]) {
    assert.equal(parseLoopbackEndpoint(value).ok, false, value)
  }
})

test('token validation requires 64+ random hex characters', () => {
  const good = randomBytes(32).toString('hex')
  assert.deepEqual(validateToken(good), { ok: true, token: good })
  assert.equal(validateToken('a'.repeat(64)).ok, false)
  assert.equal(validateToken('short').ok, false)
  assert.equal(validateToken(`${good}!`).ok, false)
  assert.equal(validateToken('g'.repeat(64)).ok, false)
})

test('manifest.key pins the extension ID used by the CORS allowlist', () => {
  const manifest = JSON.parse(readFileSync(new URL('../chrome-extension/manifest.json', import.meta.url), 'utf8'))
  const example = readFileSync(new URL('../dsh-chatdeepseek-bridge/cordis.patch.example.yml', import.meta.url), 'utf8')
  assert.equal(typeof manifest.key, 'string')
  assert.match(manifest.key, /^[A-Za-z0-9+/]+={0,2}$/)

  const hash = createHash('sha256').update(Buffer.from(manifest.key, 'base64')).digest('hex')
  const extensionId = [...hash.slice(0, 32)]
    .map(hex => String.fromCharCode(97 + Number.parseInt(hex, 16)))
    .join('')
  assert.equal(extensionId, '<EXTENSION_ID>')
  assert.match(example, new RegExp(`chrome-extension://${extensionId}\\b`))
})
