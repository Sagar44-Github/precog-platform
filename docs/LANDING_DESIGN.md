# The front page and the sign-in page

`/app/` is the public front page: one attack, told while the page scrolls, on the same 3D network as the live console.
After it come two things to try, the phone app, the measured results and the team. There is **one** main action, "Open the
console", at the top and at the end.

## The story

The network stays in place behind the text (`position: sticky`); the text passes over it. Which part is on the reading
line decides the step (`useStoryStep` in `web/src/landing/LandingPage.jsx`). Each step moves the camera and changes the
network.

| Step | What the network shows | Source |
|---|---|---|
| `network` | Six computers, nothing happened; the camera circles slowly | `contracts/data/hosts.json`, `web/src/areas/console/range/fixtures/demo-6.json` |
| `breach` | A red trail runs from the internet to Workstation A, which turns red | `graph/graph_replay/scenarios/golden-path.json` |
| `forecast` | Violet marks on the three hosts Precog ranks, with their percentages | `lead-core/precog/precog_engine/data/node_model.json` |
| `response` | A teal shield closes around the predicted host | the Golden Path's proposed response |
| `result` | The attack runs into the shield | the Golden Path's attempt |

The steps and their texts are in `landing/demoState.js`; what the network shows for each is in `landing/cityScript.js`
(pure, unit-tested); the camera and the effects are in `three/CityStage.jsx`. The sign-in page shows the same network at
the forecast.

On a screen up to 900 px wide the network takes the upper part and stays there while the story passes below it.

## Try it yourself

Both demos really run, in the visitor's browser, and send nothing anywhere.

- **Lock a message** (`landing/seal.js`): AES-256-GCM with the browser's own WebCrypto and a new random key. The key is
  never shown, only a fingerprint of it. "Change one bit on the way" changes a real bit, and the real check refuses it.
- **Hide a message in a picture** (`landing/lsb.js`): the last bit of each colour value, in the same format as the
  platform's `lsb` code, so a saved picture opens in the Stego Lab. `tryIt.test.js` checks that with the project's Python
  reader. "Send it as a JPEG" really encodes a JPEG and really loses the message.

WebCrypto only works on https or localhost. Elsewhere the first demo says so instead of pretending.

## Numbers

`npm run build-landing-data` reads the result files in the repository, records their hashes and writes
`web/src/landing/data.generated.json`; it runs before every test and build, and a test fails when the file is out of date.
No number is typed by hand. The sentence that compares Precog with simple rules is worked out from the numbers and their
standard errors (`shared/measured.jsx`, `landing/verdict.js`): it only claims a win that is larger than the possible error.
The two charts are the same parts as on **Forecast model → How good is it?**

`landingRules.test.js` keeps the limits on the page (simulation, held-out data, unseen attack types, no claim about future
or live traffic) and keeps colour codes out of the sources. Institution, course, guide and team are in
`web/landing.config.json`.

## Without 3D

No WebGL2, "save data", a lost graphics context, or the visitor's own choice ("Show a flat plan", remembered) gives the
flat plan of the same network, `landing/CityPlan.jsx`, with the same steps. With reduced motion the camera jumps instead of
flying, nothing repeats, and no trails run.

## Pictures

`web/public/landing/picture.jpg` (the picture for the hiding demo) is a screenshot of the live console.
`phone-{home,forecast,confirm}-{dark,light}.webp` are screenshots of the real phone app during the demo attack, not
drawings. `node scripts/landing-pictures.mjs` in `web/` makes all of them again.

## Checks

`npm run e2e:landing` in `web/` (needs a build): both themes at 1440, 1366, 820 and 390 px, no sideways scrolling, no text
over a host label, contrast, axe, one h1; every step of the story moves the camera and changes the network; graphics memory
does not grow; both demos, including a wrong bit and a JPEG; the flat plan; reduced motion; the way to the console through
the sign-in page.

The first version of this page (numbered replay controls) and its audit are in the git history before `lead-core-polish`
step 5; its screenshots are still in `docs/audit/screenshots/landing/`.
