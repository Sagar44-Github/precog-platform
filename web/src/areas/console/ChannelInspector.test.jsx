import test from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import { DiffHeatmap, FORENSIC_NOTE, HandshakePanel, HoneytokenResult, NOT_RECORDED, PacketInspector, packetPath, routeBadge, shown } from './ChannelInspector.jsx'
import { findPacketLink } from '../../shared/network3d/Scene3D.jsx'
import { ChannelFeed } from './panels.jsx'

const opened = { event_id: 'ch-000001', ts: '2026-12-01T09:30:00Z', session_id: 'ses-1', host: 'server-b', direction: 'attacker_to_target', route: 'real', seq: 0, kind: 'opened', text: 'Channel opened', ciphertext_len: 0, entropy: null, file: null }
const command = { ...opened, event_id: 'ch-000002', seq: 1, kind: 'command', text: 'ls', ciphertext_len: 52 }

test('a field an event does not carry reads "not recorded on this event", never a made-up value', () => {
  assert.equal(shown(null), NOT_RECORDED)
  assert.equal(shown(undefined), NOT_RECORDED)
  assert.equal(shown('a1b2'), 'a1b2')
  const out = renderToStaticMarkup(<HandshakePanel event={opened} />)
  assert.match(out, /Cipher suite/)
  assert.match(out, new RegExp(NOT_RECORDED))
  assert.doesNotMatch(out, /not available yet|waiting for the tap/)
  assert.ok(out.includes(FORENSIC_NOTE))
})

test('the handshake panel shows tap-provided cipher suite and fingerprint', () => {
  const out = renderToStaticMarkup(<HandshakePanel event={{ ...opened, cipher_suite: 'X25519 + HKDF-SHA256 + AES-256-GCM', key_fingerprint: '0123456789abcdef' }} />)
  assert.match(out, /AES-256-GCM/)
  assert.match(out, /0123456789abcdef/)
})

test('route badge is REAL or DECOY with words, not colour alone', () => {
  assert.deepEqual(routeBadge('decoy'), { label: 'DECOY', className: 'c-route-decoy' })
  assert.deepEqual(routeBadge('REAL'), { label: 'REAL', className: 'c-route-real' })
})

test('packets travel to the decoy mirror once the route is decoy', () => {
  assert.equal(packetPath({ ...command, route: 'decoy' }).to, 'decoy:server-b')
  assert.equal(packetPath(command).to, 'server-b')
  const links = [{ source: { id: 'host-a' }, target: { id: 'server-b' }, encrypted: true }, { source: 'host-a', target: 'decoy:server-b', decoyRoute: true }]
  assert.equal(findPacketLink(links, { to: 'decoy:server-b' }), links[1])
  assert.equal(findPacketLink(links, { to: 'server-b' }), links[0])
  assert.equal(findPacketLink(links, { to: 'nowhere' }), null)
})

test('the channel feed offers the handshake and packet inspection', () => {
  const out = renderToStaticMarkup(<ChannelFeed feed={{ events: [opened, command], loading: false, error: '' }} state={{ channel: { state: 'open', route: 'real' } }} />)
  assert.match(out, /Handshake/)
  assert.match(out, /Inspect encrypted packet/)
  assert.doesNotMatch(renderToStaticMarkup(<PacketInspector event={command} />), /Honeytoken trace/)
  assert.match(renderToStaticMarkup(<PacketInspector event={{ ...command, kind: 'exfil', file: 'payroll.png' }} />), /Honeytoken trace/)
})

test('the tamper heatmap marks changed bytes with an outline and a count', () => {
  const out = renderToStaticMarkup(<DiffHeatmap map={[0, 1, 0]} />)
  assert.match(out, /3 bytes; 1 bit changed/)
  assert.equal((out.match(/is-changed/g) || []).length, 1)
})

test('honeytoken result shows HMAC validity and the substituted formulas', () => {
  const result = { session_id: 'ses-1', hmac_valid: true, mac_prefix_hex: 'abcd', reason: null,
    metrics: { mse: 0.25, psnr_db: 54.15, ssim: 0.998, chi_square_cover: { chi_square: 900, p_value: 0 }, chi_square_stego: { chi_square: 80, p_value: 0.9, suspicious: true }, chi_square_direction: 'LSB embedding evens out pairs' } }
  const out = renderToStaticMarkup(<HoneytokenResult result={result} />)
  assert.match(out, /valid/)
  assert.match(out, /54\.15/)
  assert.match(out, /suspicious/)
  assert.match(out, /evens out pairs/)
})
