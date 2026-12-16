import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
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
