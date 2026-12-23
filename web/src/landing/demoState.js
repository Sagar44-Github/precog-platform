// The five moments of the demo attack, as the landing page tells them. The first is the page's opening view.
export const DEMO_STEPS = [
  { id: 'network' },
  { id: 'breach', title: 'Someone gets in', body: 'A guessed password opens Workstation A. The detector notices the login attempts and marks the computer red.' },
  { id: 'forecast', title: 'Precog names the next target', body: 'From the computer the attacker holds, only some others can be reached. Precog ranks them by how often earlier simulated attacks made the same move.' },
  { id: 'response', title: 'You close the door first', body: 'You choose a response, see what it would affect, and confirm it. Nothing happens on one click, and no real network is changed.' },
  { id: 'result', title: 'The attacker runs into the shield', body: 'The next move goes exactly where the forecast said, and it is blocked. Every forecast is checked against what really happened, the wrong ones too.' },
]

export function normalizeDemoStep(step) {
  const value = Number(step)
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(DEMO_STEPS.length - 1, Math.round(value)))
}

export function demoState(step) {
  const at = normalizeDemoStep(step)
  return { at, step: DEMO_STEPS[at], breached: at >= 1, forecast: at === 2 || at === 3, contained: at >= 3 }
}
