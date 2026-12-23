// The class game's words and small rules, shared by the big screen and the phones. No React, no browser.
export const LETTERS = ['A', 'B', 'C', 'D']
export const EASE = { easy: 'Easy to reach', medium: 'Medium to reach', hard: 'Hard to reach' }
export const CODE_LENGTH = 5

/** What people type or scan: capital letters and digits only. */
export const cleanCode = (text) => String(text || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH)

export const place = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th'}`
export const times = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

/** Milliseconds until the next question to the server. Phones that have voted only wait for the end of the vote. */
export function waitFor(view, { host = false, luck = Math.random() } = {}) {
  if (host) return 1000
  const spread = luck * 500 // so a whole class does not ask at the same moment
  if (!view || view.phase === 'end') return 10000 + spread
  if (view.phase === 'vote') return Math.max(400, Math.min(2500, (view.ends_in_ms ?? 0) + 900)) + spread
  return 2000 + spread
}

export const nameOf = (view, id) => view.question?.options.find((o) => o.id === id)?.name || ''

/** One sentence about what happened in the round. */
export function storyOf(view) {
  const { move, protected: kept, blocked, goal } = view.result
  const target = nameOf(view, move)
  if (blocked) return `The attacker tried ${target}. You had cut it off.`
  if (!kept) return `Nobody voted. The attacker took ${target}.`
  return `You protected ${nameOf(view, kept)}, but the attacker took ${target}${goal ? ', the most valuable computer' : ''}.`
}

/** Class against Precog, at the end. */
export function verdictOf({ together, precog }) {
  if (together > precog) return 'The class beat Precog'
  return together === precog ? 'A draw between the class and Precog' : 'Precog beat the class'
}
