import test from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import { latestTap, LiveChannelCard, tapRows } from './LiveChannel.jsx'
import { NOT_RECORDED } from '../../console/ChannelInspector.jsx'

const opened = { event_id: 'ch-000001', session_id: 'ses-1', kind: 'opened', route: 'real', cipher_suite: 'X25519-HKDF-SHA256-AES-256-GCM', key_fingerprint: '0123456789abcdef' }
const command = { event_id: 'ch-000002', session_id: 'ses-1', kind: 'command', route: 'real', nonce_hex: '000000010000000000000001', aad: 'ses-1|attacker_to_target|1', cipher_preview: 'ab'.repeat(24), ciphertext_length: 52, ciphertext_len: 52, cipher_suite: 'X25519-HKDF-SHA256-AES-256-GCM' }
const png = { ...command, event_id: 'ch-000003', kind: 'exfil', route: 'decoy', file: 'org-chart.png', ciphertext_length: 9000 }

test('latestTap picks the newest wire frame and its session opened event', () => {
  assert.equal(latestTap([opened, command]).frame, command)
  assert.equal(latestTap([opened, command]).opened, opened)
  assert.equal(latestTap([opened, command, png], { images: true }).frame, png)
  assert.equal(latestTap([opened, command], { images: true }), null)
  assert.equal(latestTap(null), null)
})

test('tap rows show the real fields, the key only as a fingerprint, and never invent a missing one', () => {
  const rows = Object.fromEntries(tapRows({ frame: command, opened }))
  assert.equal(rows['Key fingerprint'], '0123456789abcdef')
  assert.equal(rows['Nonce (dir ‖ seq)'], command.nonce_hex)
  assert.equal(rows['Ciphertext, first 24 bytes'], command.cipher_preview)
  assert.equal(rows['Ciphertext length'], '52')
  const old = Object.fromEntries(tapRows({ frame: { kind: 'command', ciphertext_len: 40 }, opened: null }))
  assert.equal(old['Ciphertext length'], '40')
  assert.equal(old['Nonce (dir ‖ seq)'], NOT_RECORDED)
  assert.equal(old['Key fingerprint'], NOT_RECORDED)
  assert.equal(tapRows({ frame: png, opened })[0][1], 'org-chart.png')
})

test('the live channel card starts by reading the feed', () => {
  const out = renderToStaticMarkup(<LiveChannelCard client={{ channelFeed: () => new Promise(() => {}) }} />)
  assert.match(out, /Live channel frame/)
  assert.match(out, /Reading/)
})
