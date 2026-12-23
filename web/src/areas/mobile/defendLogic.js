// What the phone offers the defender, and which events it tells. Pure, so it is unit-tested (nativeApp.test.js).
import { checkAction } from '../console/range/logic/actions.js'

const MOST = 4
const WORDS = {
  shadow: { label: (n) => `Shadow ${n}`, done: (n) => `${n} is now a decoy`, tone: 'shadow' },
  contain: { label: (n) => `Contain ${n}`, done: (n) => `${n} is cut off`, tone: 'contain' },
  cut_channel: { label: (n) => `Cut the channel of ${n}`, done: (n) => `The channel of ${n} is cut`, tone: 'cut' },
}

/** Up to four answers, the best first: protect the predicted host, then deal with the ones already taken. */
export function defences(session, network) {
  if (!session || session.status !== 'active' || !network) return []
  const name = (id) => network.hosts.find((h) => h.id === id)?.name || id
  const out = []
  const offer = (id, target, why) => {
    if (out.length >= MOST || out.some((o) => o.id === id && o.target === target)) return
    if (!checkAction(id, { session, network, selection: { kind: 'host', id: target } }).enabled) return
    out.push({ id, target, why, label: WORDS[id].label(name(target)), done: WORDS[id].done(name(target)), tone: WORDS[id].tone })
  }
  const top = session.forecast?.status === 'pending' ? session.forecast.targets?.[0] : null
  if (top) {
    const why = `Predicted next, ${Math.round(top.confidence * 100)}% likely`
    offer('shadow', top.host_id, `${why}. The attacker lands in a trap.`)
    offer('contain', top.host_id, `${why}. Cut it off before they arrive.`)
  }
  const states = session.hosts || {}
  for (const id of session.attacker?.foothold || []) {
    if (states[id]?.state === 'compromised') offer('contain', id, 'The attacker holds it now.')
  }
  for (const [id, h] of Object.entries(states)) if (h.state === 'shadowed') offer('cut_channel', id, 'The attacker is in the decoy. End the visit.')
  return out
}

const SIDES = { attacker: 'red', defender: 'teal', precog: 'violet' }

/** The newest events worth telling, newest first. */
export function newsOf(events, most = 6) {
  return (events || []).filter((e) => SIDES[e.actor] && e.action !== 'tick' && e.summary).slice(-most).reverse().map((e) => ({ seq: e.seq, text: e.summary, side: SIDES[e.actor] }))
}
