# Polish audit: what makes the live console feel busy

Step 0 of the polish pass (branch `lead-core-polish`, from `lead-core-merge` at `a32e435`, tag
`backup-before-polish-2026-12-20`). Nothing in the app was changed for this audit.

## How it was captured

`web/scripts/polish-shots.mjs` (`POLISH_TAG=before`) starts its own throwaway backend, signs in headless (no mouse
takeover) and opens `/app/console` on the six-host sandbox (seed 1337, quality Medium, auto-quality off). It captures
light and dark at 1366x768 and 1920x1080 in eight states and measures every visible element of the page, the app
chrome included:

| State | How it is reached |
|---|---|
| `simple-idle` | Simple mode (the default), new session |
| `network-idle` | Advanced mode, Network view, nothing happened yet |
| `mid-attack` | Initial access on Workstation A until it succeeds, then a scan |
| `shadowed` | The defender shadows the forecast's top host |
| `crypto-lab`, `stego-lab` | The Crypto Lab and Stego Lab views |
| `results`, `graphics` | Network view with the Results and Graphics inspector tabs |

Files: `docs/polish/before-<theme>-<size>-<state>.png` (32 screenshots) and `docs/polish/before-metrics.json`
(all numbers below). No console errors were logged in any capture.

## Numbers (dark, 1366x768; light differs by at most 1 per row)

| State | Colours (hue families) | Font sizes / weights / families | Bordered elements | Boxes | Caps micro-labels | Letter-spaced | Badges | Controls | Scene labels | FPS | Draw calls |
|---|---|---|---|---|---|---|---|---|---|---|---|
| simple-idle | 16 (4) | 10 / 6 / 2 | 49 | 22 | 10 | 10 | 5 | 50 | 1 | 60 | 74 |
| network-idle | 22 (5) | 10 / 6 / 2 | 58 | 24 | 17 | 16 | 9 | 72 | 1 | 60 | 74 |
| mid-attack | 24 (5) | 10 / 6 / 2 | 66 | 29 | 17 | 16 | 9 | 76 | 5 | 60 | 82 |
| shadowed | 25 (5) | 10 / 6 / 2 | 69 | 31 | 17 | 16 | 9 | 77 | 7 | 60 | 84 |
| crypto-lab | 24 (6) | 12 / 6 / 2 | 69 | 38 | 15 | 14 | 8 | 61 | 5 | 60 | 59 |
| stego-lab | 21 (5) | 12 / 6 / 2 | 60 | 30 | 15 | 14 | 8 | 58 | 0 | 60 | 35 |
| results | 25 (5) | 11 / 6 / 2 | 101 | 33 | 18 | 16 | 9 | 81 | 7 | 60 | 84 |
| graphics | 25 (5) | 13 / 6 / 2 | 83 | 44 | 18 | 16 | 9 | 79 | 7 | 59 | 84 |

On every screen: 7 different corner radii and 6 to 7 different icon sizes. Definitions:

- **Colours**: distinct computed text, background and border colours.
- **Hue families**: 30° bins of the saturated colours.
- **Boxes**: elements with both a border and a background, larger than 2500 px².
- **Caps micro-labels**: all-caps text at 12 px or less.
- **Badges**: pills and score chips.
- **Controls**: every visible button, select, input, link and tab.

Scene post-processing at the default Medium preset:

- **Dark:** bloom always on (strength 0.85), a constant chromatic aberration of 0.15, a vignette of 0.9, and heat
  distortion as soon as an attack starts (passes `render+bloom+heat+finish+fxaa`).
- **Light:** no bloom, but the aberration is still 0.15, with a vignette of 0.3.

Stylesheets:

- `range.css` uses 18 font-size values (9 px to 24 px, plus two for the 2D map), 12 border-radius values and 85
  border declarations.
- `console.css` adds 14 more font sizes, including 7 px and 8 px.
- `theme.css` defines the radius tokens twice (4/6/8/12 px, then 6/12/20 px).

## What makes it busy, ranked by impact

1. **Four bands of chrome above the scene.** In this order:
   - the app header (breadcrumb, dataset, New incident, search, theme, SIMULATION);
   - the data-scope strip;
   - the console top bar (a second SIMULATION badge, the threat level, the session control in its own pill, ATK/DEF
     chips, Connected);
   - the view rail (Simple/Advanced, three views, Camera, Quality, an FPS readout, Labels, Lite 2D and four icons).

   Together they take about 220 of 768 px (29 %) before the scene starts, with 72 to 81 controls visible at once in
   Advanced mode. The two SIMULATION badges say the same thing twice.
2. **Glow everywhere in the dark scene.**
   - Always-on effects: the constant bloom, the aberration and the vignette.
   - Emissive hosts and neon zone edges in five zone hues (campus blue, DMZ amber, core gold, data centre, servers).
   - Background motion: drifting ambient particles and a twinkling sky.
   - Heat distortion that stays on during an attack.

   The strong effects are meant for events (compromise, shadow, cut) but are on at idle, so the events do not stand
   out.
3. **Too many colours compete with the three meanings.** 22 to 25 colours and 5 to 6 hue families are on screen at
   once. The zone hues, the gold encrypted links, the amber detection, the blue accent and the coloured
   ATTACK/DEFEND headings all sit next to red (happened), violet (predicted) and teal (defender). So the semantic
   colours are no longer the only saturated thing.
4. **Typography has no scale.**
   - 10 to 13 font sizes and 6 weights per screen.
   - The UI font and the mono font are mixed inside one control: the selects and the session buttons are mono, the
     labels are sans, and the one-line summary, the timeline and the label sub-lines are mono.
   - 15 to 18 all-caps letter-spaced micro-labels per screen (`TACTICAL NETWORK VIEW / 3D`, `SESSION CONTROL`,
     `THREAT LEVEL`, `CAMERA`, `QUALITY`, `LABELS`, `ATTACK`, `DEFEND`, `EVENT TIMELINE`, `06 ASSETS`…).
5. **Boxes inside boxes.**
   - 49 to 121 bordered elements and 22 to 44 boxes per screen.
   - The scene carries its own cards: the map totals card, the tool palette panel, the camera button column, the
     minimap frame and its Hide pill, and the heading.
   - The timeline is a row of 58 px cards, each with a coloured left rule (solid, dashed or double), a border and a
     background.
   - The inspector nests bordered sections and metric tiles.
6. **Scene labels are boxed and loud.** Each host label is a bordered box with a mono sub-line; forecast labels are
   violet-filled dashed boxes. District names are spaced capitals on the ground. When a forecast is open, three
   forecast boxes sit next to the host boxes, so five to seven boxes float over six hosts.
7. **Badges and counters.** Scattered across the top bar and the heading, they repeat what the timeline and the
   Results tab already show:
   - the ATK and DEF score chips, the AP chip and the SIMULATION pills;
   - the event count, ×N counts and a "latest" tag;
   - zero-padded `06 / 05 / 05` totals.
8. **Inconsistent shape and spacing.**
   - 7 radii on screen: 4, 6, 12 and 20 px, plus 50 % and 999 px pills.
   - 6 to 7 icon sizes: 12, 13, 14, 15 and 16 px glyphs, and the Unicode ▶ Ⅱ ↺.
   - Paddings of 3, 6, 7, 9 and 11 px that are not on the 4 px grid.
9. **Decorative effects in the HTML UI.** A radial-gradient ring on the action menu, a backdrop blur on dialogs, a
   striped gradient on baseline bars, the pop animation on toasts, and shadows on the hint card and the dialogs. Each
   is small, but together they add texture the product does not need.
10. **The left tool strip is wide and always fully listed.** It is 184 px wide, with all 9 attacker and 4 defender
    actions in Advanced mode. Disabled rows are only dimmed: there is no explanation unless you hover, and no way to
    collapse the strip.

## What already works and must stay

- The neutral surface scale, the single blue accent and the semantic state tokens (`--state-*`, `--forecast`,
  `--range-*`). The scene reads every colour from CSS, and `noColourCodes.test.js` keeps colour literals out of the
  console code.
- Contrast: the earlier UX pass (`docs/ux/UX_REPORT.md`) measured node contrast of 3:1 or more, and label text of
  4.5:1 or more, in both themes.
- The light theme already turns bloom off and uses matte hosts with outlines.
- Shapes and labels carry the state as well as colour, so colour is never the only cue.
- Performance: 60 FPS (the vsync cap) at 1366x768 on Medium; 44 to 60 FPS at 1920x1080 while the page is also
  running the capture script; 74 to 84 draw calls in the Network view.
- Frame rate and draw calls from `web/scripts/perf-presets.mjs` on this commit (headless Iris Xe, `docs/polish/perf-before.json`):

  | Preset | Medium FPS | Medium draw calls | High FPS | High draw calls |
  |---|---|---|---|---|
  | demo-6 | 60.0 | 74 | 44.0 | 221 |
  | office-40 | 60.0 | 105 | 46.3 | 325 |
  | enterprise-120 | 60.0 | 117 | 36.5 | 365 |
  | datacenter-150 | 60.0 | 114 | 43.1 | 355 |

- Bundle: the entry chunk is 77.9 KiB gzipped; total JavaScript is 829.8 KiB gzipped and CSS 62.5 KiB (the 3D chunk
  is 234.7 KiB and the console chunk 46.0 KiB).

## What the next steps change, in impact order

| Rank | Change | Step |
|---|---|---|
| 1 | Fold the console chrome into one toolbar with three zones and a status strip; one SIMULATION badge | 3 |
| 2 | Effects only on events: lower bloom, no constant aberration, vignette and heat off by default | 2 |
| 3 | Zone hues muted to near-neutral tints; the semantic colours are the only saturated hues | 1, 2 |
| 4 | A type scale: 5 sizes, 2 weights, sentence case, mono only for numbers and ids | 1 |
| 5 | Thin dividers instead of nested cards; a single-row timeline | 3 |
| 6 | One small label style, budget of about 6 | 2 |
| 7 | Fewer badges: one status strip | 3 |
| 8 | One radius scale, the 4 px spacing grid, 16 and 20 px icons | 1 |
| 9 | No gradients or blur in the HTML UI; one focus ring | 1 |
| 10 | A narrower, collapsible action dock with reasons on disabled actions | 3 |
