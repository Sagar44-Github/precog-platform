// The tours. Plain, calm English; every tour says it is a simulation; no exclamation marks.
// A step: { title, text, kind: 'read' | 'do', target, route, prepare(h), scene, waitFor(h, ctx), doIt(h), missing }.
//   target   CSS selector, { host: id } (a node on the 3D map) or a function of the hooks returning either.
//   scene    { focus, pulse, arrow: [a, b] } (ids or functions of the hooks): drives the 3D map for this step.
//   waitFor  do steps: true once the real action happened (polled). doIt: what "Do it for me" runs.
//   missing  shown when the target is not on screen (for example a panel that needs replay data).
// Hooks (h) come from the live console: session(), network(), events(), lastSeq(), act(id, target, opts), sandbox(),
// ui(mode), tab(id), stage(id), select(id), command(id), verify(). They are null on other pages.

const CONSOLE = '/console'
const held = (h) => h.session()?.attacker?.foothold || []
const hostState = (h, id) => h.session()?.hosts?.[id] || {}
const since = (h, ctx, action) => (h.events() || []).some((e) => e.seq > ctx.since && e.action === action)
const did = (action) => (h, ctx) => since(h, ctx, action)
const tool = (key) => `.rng-tools .rng-tool[aria-keyshortcuts="${key}"]`
const topForecast = (h) => (h.session()?.forecast?.targets || []).slice().sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))
  .find((t) => !['shadowed', 'contained', 'compromised'].includes(hostState(h, t.host_id).state))?.host_id || null

/** Neighbours the attacker can reach next, best chance first (from the network's own attack edges). */
function frontier(h) {
  const mine = new Set(held(h))
  return (h.network()?.attack_edges || []).filter((e) => mine.has(e.src) && !mine.has(e.dst) && !['contained', 'shadowed'].includes(hostState(h, e.dst).state))
    .sort((a, b) => (b.probability ?? 0) - (a.probability ?? 0) || a.dst.localeCompare(b.dst)).map((e) => e.dst)
}

/** Retries an action (the dice are part of the model) until `ok` holds or the attempts run out. */
async function until(h, ok, attempt, tries = 10) {
  for (let i = 0; i < tries && !ok(); i += 1) await attempt(i)
  return ok()
}

const gainFoothold = (h) => until(h, () => held(h).length > 0, () => h.act('initial_access', 'host-a'), 14)
const jewelOrLast = (h) => (held(h).includes(h.network()?.crown_jewel) ? h.network().crown_jewel : held(h)[held(h).length - 1])

// Replay console steps that need a replay with an encrypted channel. Without one, the spotlight goes to the replay's
// Start control, or to the whole replay control bar while another replay is busy (Start is disabled then) or for a
// viewer (no Start button); it is never empty. Once the feed appears, the step's own target takes over by itself.
export const CHANNEL_SCENARIO = 'golden-path-shadow'
export const REPLAY_FALLBACK = [
  { target: '.c-replay .c-btn-start:not(:disabled)', note: `No replay with an encrypted channel is running yet. Choose ${CHANNEL_SCENARIO} under Scenario and press Start (highlighted); this step then moves to the feed by itself.` },
  { target: '.c-replay', note: `A replay is running (or your role cannot start one) and no channel is active. The feed opens here by itself when one starts; otherwise, once this replay has finished, an analyst can choose ${CHANNEL_SCENARIO} under Scenario and press Start.` },
]

export const TOURS = [
  {
    id: 'welcome',
    title: 'Welcome',
    summary: 'Thirty seconds: what this console is and where things are.',
    route: CONSOLE,
    prepare: async (h) => { if (!h.session()) await h.sandbox(); h.ui('simple'); h.stage('world') },
    steps: [
      { title: 'This is a simulation', target: '.rng-sim, .app-topbar .sim-badge', text: 'The live console runs a closed simulation of a small company network. Nothing here touches a real network: every attack is a labelled change of state in a model.' },
      { title: 'Your goal', target: '.rng-goal, .rng-map-heading', text: 'This banner says what to aim for in the current mode, and the next sensible move. It updates as you play.' },
      { title: 'The map', target: '.rng-stage', scene: { focus: (h) => h.network()?.crown_jewel, pulse: (h) => h.network()?.crown_jewel }, text: 'Each block is a host, grouped into districts. The pulsing one is the crown jewel the attacker wants. Drag to pan, scroll to zoom, right-drag to rotate.' },
      { title: 'Next step', target: '.rng-actionbar, .rng-tools', text: 'The suggested action is highlighted. An action you cannot use yet says why. Switch to Advanced in the view bar for every action.' },
      { title: 'What happened', target: '.rng-timeline', text: 'Events from the simulation land here. Repeats are grouped, and the newest entry is drawn larger. Click one for details.' },
      { title: 'Tours and help', target: '[aria-label="Help and tours"]', text: 'Open this any time for the red team, blue team and both-teams tours, a tour of the other pages, presenter mode and the shortcuts. On a projector, Shift+F (or the Focus view button beside this one) shows only the 3D console, full screen.' },
    ],
  },
  {
    id: 'red',
    title: 'Red team',
    summary: 'All nine attacker actions, then the Crypto Lab and the Stego Lab.',
    route: CONSOLE,
    prepare: async (h) => { await h.sandbox(); h.ui('advanced'); h.stage('world'); h.select(null) },
    steps: [
      { title: 'Red team, in a simulation', target: '.rng-tools .side-attacker', text: 'You play the attacker against a six-host model network. The seed is fixed, so this tour plays the same way every time. Each action changes labelled states inside the simulation only.' },
      {
        kind: 'do', title: 'Initial access', target: tool('1'), scene: { focus: 'host-a', pulse: 'host-a' },
        text: 'Select Workstation A, which faces the internet, then press Initial access. It can fail; the chance is part of the model, so try again if it does.',
        waitFor: (h) => held(h).length > 0, doIt: gainFoothold,
      },
      { kind: 'do', title: 'Scan', target: tool('2'), text: 'Press Scan with nothing selected to sweep from your foothold. It reveals services and weaknesses on the neighbours.', waitFor: did('scan'), doIt: (h) => h.act('scan', null) },
      {
        kind: 'do', title: 'Brute-force', target: tool('3'), scene: { focus: 'host-b', pulse: 'host-b', arrow: ['host-a', 'host-b'] },
        text: 'Brute-force guesses passwords on a login service. Select Workstation B and press Brute-force.',
        waitFor: did('brute_force'), doIt: (h) => h.act('brute_force', 'host-b'),
      },
      {
        kind: 'do', title: 'Exploit', target: tool('4'), scene: { focus: 'server-b', pulse: 'server-b', arrow: ['host-a', 'server-b'] },
        text: 'Exploit uses a weakness the scan found. Select the DMZ web server and press Exploit.',
        waitFor: did('exploit'),
        doIt: async (h) => {
          const pick = ['server-b', ...frontier(h)].find((id) => hostState(h, id).state !== 'compromised')
          if (!pick) return
          if (!hostState(h, pick).scanned) await h.act('scan', pick)
          await until(h, () => hostState(h, pick).state === 'compromised', () => h.act('exploit', pick), 6)
        },
      },
      {
        kind: 'do', title: 'Lateral move', target: tool('5'), scene: { pulse: (h) => frontier(h)[0] },
        text: 'Lateral move hops from a host you hold to a neighbour over an allowed service. Select the pulsing host and press Lateral move.',
        waitFor: did('lateral_move'),
        doIt: async (h) => { const before = held(h).length; await until(h, () => held(h).length > before, () => { const t = frontier(h)[0]; return t ? h.act('lateral_move', t) : null }, 6) },
      },
      { kind: 'do', title: 'Exfiltrate', target: tool('6'), text: 'Exfiltrate streams data from a host you hold to the internet. Select a held host and press Exfiltrate.', waitFor: did('exfiltrate'), doIt: (h) => h.act('exfiltrate', jewelOrLast(h)) },
      { kind: 'do', title: 'Plant persistence', target: tool('7'), text: 'Persistence lets a foothold survive a reboot. Select a held host and press Plant persistence.', waitFor: did('persist'), doIt: (h) => h.act('persist', held(h).find((id) => !hostState(h, id).persistence) || held(h)[0]) },
      { kind: 'do', title: 'Encrypted C2', target: tool('8'), text: 'Encrypted C2 seals a command packet with AES-256-GCM under its channel\u2019s session key and sends it from a held host. The timeline shows its size and byte entropy, all inside the simulation.', waitFor: did('send_encrypted'), doIt: (h) => h.act('send_encrypted', h.session()?.attacker?.position || held(h)[0]) },
      { kind: 'do', title: 'Hide in image', target: tool('9'), text: 'Hide in image smuggles data out inside a PNG using least-significant-bit steganography.', waitFor: did('hide_in_image'), doIt: (h) => h.act('hide_in_image', jewelOrLast(h)) },
      { title: 'Crypto Lab', target: '#rng-tabpanel-crypto', prepare: (h) => h.stage('crypto'), text: 'The Crypto Lab traces the same AES-256-GCM sealing step by step: the key fingerprint (first 8 bytes of its SHA-256; the key itself is never shown), the 12-byte nonce (direction and sequence number), the AAD, all 14 AES rounds, the ciphertext and the GHASH tag. Decrypt checks the tag before it decrypts; Flip & send changes one bit in transit and the tag no longer matches.' },
      { title: 'Stego Lab', target: '#rng-tabpanel-stego', prepare: (h) => h.stage('stego'), text: 'The Stego Lab hides a message in the lowest bit of each pixel of a PNG and shows which bits changed, the PSNR, the bit planes and the chi-square detector. Extract with the right passphrase recovers the message; a wrong passphrase is rejected, and a payload larger than the image\u2019s capacity is refused.' },
      { title: 'That was the red team', target: null, prepare: (h) => h.stage('world'), text: 'You used every attacker action, all inside the simulation. Replay this tour, or try the blue team, from the help and tours menu.' },
    ],
  },
  {
    id: 'blue',
    title: 'Blue team',
    summary: 'Alerts, forecast, Contain, Shadow, Cut, decoys, the channel feed, packets, honeytokens, audit, checks, governance, outcomes.',
    route: CONSOLE,
    prepare: async (h) => { await h.sandbox(); h.ui('advanced'); h.stage('world'); await gainFoothold(h); await h.act('scan', null); h.select(null) },
    steps: [
      { title: 'Blue team, in a simulation', target: { host: 'host-a' }, scene: { focus: 'host-a', pulse: 'host-a' }, text: 'In this simulation an attacker already holds Workstation A. Your job is to keep it away from the database server.' },
      { title: 'Alerts', target: '.rng-timeline', text: 'Detections raise the threat level at the top and appear in the timeline. Red entries happened; violet ones are predictions.' },
      { title: 'Forecast', target: '#rng-tabpanel-forecast', prepare: (h) => h.tab('forecast'), scene: { pulse: topForecast, arrow: (h) => ['host-a', topForecast(h)] }, text: 'Precog predicts the attacker\u2019s next host, with a confidence. The predicted host pulses on the map.' },
      { kind: 'do', title: 'Shadow', target: tool('Shift+S'), scene: { focus: topForecast }, text: 'Select the predicted host and press Shadow. Its traffic goes to a decoy twin: the attacker keeps the same session and sees no reconnect, but everything it does now lands in the trap.', waitFor: (h) => Object.values(h.session()?.hosts || {}).some((s) => s.state === 'shadowed'), doIt: (h) => h.act('shadow', topForecast(h)) },
      { kind: 'do', title: 'Contain', target: tool('Shift+C'), scene: { focus: 'host-a' }, text: 'Contain cuts a held host off the network. Select Workstation A, press Contain, then confirm. It is strong, and it stops the host working. A shadowed host cannot be contained: cut its channel instead.', waitFor: (h) => Object.values(h.session()?.hosts || {}).some((s) => s.state === 'contained'), doIt: (h) => h.act('contain', 'host-a', { confirm: true }) },
      { kind: 'do', title: 'Cut channel', target: tool('Shift+X'), text: 'Cut channel severs one link, or every link of a host. Select Workstation B, press Cut channel, then confirm.', waitFor: did('cut_channel'), doIt: (h) => h.act('cut_channel', 'host-b', { confirm: true }) },
      { kind: 'do', title: 'Deploy a decoy', target: tool('Shift+D'), text: 'A decoy is a tempting fake host. Select a district (click its floor) and press Deploy decoy.', waitFor: did('deploy_decoy'), doIt: (h) => h.act('deploy_decoy', { kind: 'zone', id: 'servers' }) },
      { title: 'Channel feed', route: '/console-classic', target: '.c-channel-feed', missing: 'The feed fills once a replay with a deception channel is running.', fallback: REPLAY_FALLBACK, text: 'The replay console shows the attacker\u2019s encrypted channel, decrypted by the tap. Each line carries a REAL badge before Shadow and a DECOY badge after it, with the same session id throughout. The handshake panel shows the cipher suite, the key fingerprint and the session.' },
      { title: 'Packet inspector and tamper', route: '/console-classic', target: '.c-insp-tamper, .c-channel-feed', missing: 'Open a command or exfil packet in the feed to see it.', fallback: REPLAY_FALLBACK, text: 'Inspect encrypted packet shows the wire frame (nonce, AAD, ciphertext, GCM tag, length and key fingerprint) next to the tap-decrypted plaintext. Tamper one bit flips a single bit of the frame; the tag check fails and the packet is rejected, as it should be.' },
      { title: 'Honeytoken', route: '/console-classic', target: '.c-insp-honey, .c-channel-feed', missing: 'Honeytoken traces appear on exfil packets that carry one.', fallback: REPLAY_FALLBACK, text: 'The decoy serves payroll.png with an HMAC-signed honeytoken in it. Honeytoken trace recovers the token from the exfiltrated image, checks its HMAC and names the session it was served to, which proves the theft. It survives lossless PNG copies but not lossy JPEG recompression.' },
      { title: 'Security checks', route: '/console-classic', prepare: () => document.querySelector('.c-rail [aria-label="Metrics"]')?.click(), target: '[aria-label="Security checks"]', fallback: [{ target: '.c-rail [aria-label="Metrics"]', note: 'The security checks are in the Metrics view: press Metrics (highlighted).' }], text: 'Replay a used confirmation sends an already-used Confirm token again: the server refuses it and nothing changes. Tamper a copy of the audit log edits a temporary copy and shows the hash chain breaking at that entry, while the real log stays intact.' },
      { title: 'Audit log', route: '/audit', target: '.app-shell-content h1, main h1', text: 'Every action, yours included, is written to a hash-chained audit log. The trust demos never modify it.' },
      { title: 'Response governance', route: '/containment', target: '.app-shell-content h1, main h1', text: 'In the replay, Shadow and Cut are proposed first. The server signs a one-time confirmation that expires (60 seconds by default, shown as a countdown), and only Confirm applies it. Shadow redirects the channel to the decoy; Cut closes the channel and contains the host. Every step is simulated and recorded.' },
      { title: 'Outcomes', route: CONSOLE, target: '#rng-tabpanel-results', prepare: (h) => h.tab('results'), text: 'Results compares what Precog predicted with what happened, and scores both sides. That ends the blue team tour of the simulation.' },
    ],
  },
  {
    id: 'both',
    title: 'Both teams',
    summary: 'Attack, watch the forecast, shadow the target, and see the attacker land in the trap.',
    route: CONSOLE,
    prepare: async (h) => { await h.sandbox(); h.ui('simple'); h.stage('world'); h.select(null) },
    steps: [
      { title: 'Both teams, in a simulation', target: '.rng-goal, .rng-map-heading', text: 'In sandbox mode you play both sides of the same simulation, one move at a time.' },
      { kind: 'do', title: 'Break in', target: '.rng-actionbar, .rng-tools', scene: { focus: 'host-a', pulse: 'host-a' }, text: 'As the attacker, press the suggested Initial access on Workstation A. Try again if it fails.', waitFor: (h) => held(h).length > 0, doIt: gainFoothold },
      { title: 'Precog predicts', target: '#rng-tabpanel-forecast', prepare: (h) => h.tab('forecast'), scene: { pulse: topForecast, arrow: (h) => ['host-a', topForecast(h)] }, text: 'Precog now predicts where the attacker goes next. The predicted host pulses on the map.' },
      { kind: 'do', title: 'Shadow the target', target: '.rng-actionbar, .rng-tools', scene: { focus: topForecast }, text: 'As the defender, press the suggested Shadow. The predicted host is swapped for a decoy twin.', waitFor: (h) => Object.values(h.session()?.hosts || {}).some((s) => s.state === 'shadowed'), doIt: (h) => h.act('shadow', topForecast(h)) },
      {
        kind: 'do', title: 'Into the trap', target: '.rng-actionbar, .rng-tools', text: 'As the attacker again, move into the shadowed host. Select it and use Lateral move, or let the tour do it.',
        scene: { pulse: (h) => Object.entries(h.session()?.hosts || {}).find(([, s]) => s.state === 'shadowed')?.[0] },
        waitFor: did('lateral_move'), doIt: (h) => h.act('lateral_move', Object.entries(h.session()?.hosts || {}).find(([, s]) => s.state === 'shadowed')?.[0]),
      },
      { title: 'Results', target: '#rng-tabpanel-results', prepare: (h) => h.tab('results'), text: 'The attacker hit a decoy while the real host stayed safe. Results scores both sides of the simulation.' },
    ],
  },
  {
    id: 'pages',
    title: 'Other pages',
    summary: 'A short stop on every other page of the workspace.',
    route: CONSOLE,
    steps: [
      ['/incidents', 'Incidents', 'Incidents group related alerts from the simulated replay into one case you can work through.'],
      ['/twin', 'Network twin', 'The network twin is a model of the simulated network: zones, hosts and how they connect.'],
      ['/hosts', 'Hosts and assets', 'Every simulated host with its role, services and synthetic risk profile.'],
      ['/alerts', 'Alerts', 'Detections from the NIDS detector running over scripted packets, with severity and technique.'],
      ['/forecasts', 'Forecasts', 'Each recorded prediction and whether it came true. A forecast is a ranked guess, not a guarantee.'],
      ['/containment', 'Response governance', 'Proposed Shadow, Cut and Contain actions wait for an explicit, signed, time-limited confirmation.'],
      ['/replay', 'Replay studio', 'Step through a recorded replay, scrub snapshots and compare sessions.'],
      ['/scenarios', 'Scenarios', 'The scripted scenarios the replay can run.'],
      ['/runs', 'Run history', 'Past runs and their counters.'],
      ['/datasets', 'Datasets', 'The data packs behind the workspace, with source, scope and capabilities.'],
      ['/analytics', 'Analytics', 'Charts of detections, forecasts and responses over time.'],
      ['/reports', 'Reports', 'Finished sessions, ready to review and export.'],
      ['/audit', 'Audit log', 'The hash-chained record of every action.'],
      ['/system', 'System health', 'Service status for the simulation backend.'],
      ['/settings', 'Settings', 'Your preferences, including theme and motion.'],
      ['/console-classic', 'Replay console', 'The original replay console, with the channel feed, the packet inspector and the Propose and Confirm dialog for Shadow and Cut.'],
      ['/help', 'Help', 'Guides and answers. Everything in this workspace is a simulation.'],
    ].map(([route, title, text]) => ({ route, title, text, target: '.app-shell-content h1, main h1, h1' })).concat([
      { route: CONSOLE, title: 'Back to the live console', target: null, text: 'That was every page. All of them show the same simulation from a different angle.' },
    ]),
  },
]

export const TOURS_BY_ID = Object.fromEntries(TOURS.map((t) => [t.id, t]))
