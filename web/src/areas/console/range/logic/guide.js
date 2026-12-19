// Guided demo: short steps that check the REAL session state. The user can do each step themselves,
// or press "Do it" to send the same request the HUD would send. Pure checks; unit tested.

export const GUIDE_STEPS = [
  {
    id: 'start', title: 'Start a sandbox city',
    text: 'A six-host office twin: user campus, DMZ, servers, data centre and the domain core. You control both sides.',
    done: ({ session }) => Boolean(session && session.preset === 'demo-6' && session.mode === 'sandbox'),
  },
  {
    id: 'access', title: 'Break in from the internet',
    text: 'Select Workstation A and use Initial access. A red light trail runs from the internet globe; a hit leaves a breach crystal and heat haze.',
    done: ({ session }) => Object.values(session?.hosts || {}).some((h) => h.state === 'compromised'),
  },
  {
    id: 'forecast', title: 'Read Precog\u2019s forecast',
    text: 'Violet beams fan out from the foothold. Each beam\u2019s brightness and % label is the model\u2019s probability for the next hop.',
    done: ({ session, tab }) => Boolean(session?.forecast || (session?.forecasts || []).length) && tab === 'forecast',
  },
  {
    id: 'shadow', title: 'Shadow the most likely target',
    text: 'Pick the #1 predicted host and use Shadow. A holographic decoy twin takes its place; the real host is safe.',
    done: ({ session }) => Object.values(session?.hosts || {}).some((h) => h.state === 'shadowed'),
  },
  {
    id: 'trap', title: 'Let the attacker walk into the trap',
    text: 'Use Lateral move toward the shadowed host. The trail bends into the twin and the move is recorded as redirected.',
    done: ({ events }) => (events || []).some((e) => e.result === 'redirected'),
  },
  {
    id: 'c2', title: 'Send encrypted command-and-control',
    text: 'Encrypted C2 seals a real AES-256-GCM packet. Gold lock particles show ciphertext on the wire.',
    done: ({ events }) => (events || []).some((e) => e.action === 'send_encrypted'),
  },
  {
    id: 'tamper', title: 'Inspect the link and watch tampering fail',
    text: 'Inspect traffic on the attacker\u2019s host, then send again: the inspector flips one bit and the packet shatters (authentication fails).',
    done: ({ events }) => (events || []).some((e) => e.action === 'send_encrypted' && e.detail?.packet?.tampered),
  },
  {
    id: 'crypto', title: 'Open the Crypto Lab',
    text: 'Fly up to the cipher engine and step through the 14 AES rounds of a real trace.',
    done: ({ stage, trace }) => stage === 'crypto' && Boolean(trace),
  },
  {
    id: 'stego', title: 'Hide data in an image',
    text: 'Embed a message, compare the height fields, scrub the bit-planes, then try the wrong passphrase.',
    done: ({ stage, embed }) => stage === 'stego' && Boolean(embed),
  },
  {
    id: 'results', title: 'Collect the results',
    text: 'Every number you produced, exportable as CSV, JSON or LaTeX.',
    done: ({ tab }) => tab === 'results',
  },
]

export function guideProgress(ctx) {
  const states = GUIDE_STEPS.map((step) => ({ ...step, complete: Boolean(step.done(ctx)) }))
  const current = states.findIndex((s) => !s.complete)
  return { states, current: current === -1 ? states.length : current }
}
