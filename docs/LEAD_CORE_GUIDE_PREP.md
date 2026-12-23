# LEAD-CORE guide preparation

Use this as a rehearsal sheet for explaining Sagar's assigned PRECOG work. It follows the current repository and project documents. Explain the system as a bounded prototype; do not claim production detection or real attacker prediction.

## My part in one sentence

My assigned part is **LEAD-CORE**: I lead backend integration, provide the shared interfaces that let the modules work together, and build the Precog engine that ranks possible next hosts from replay-route evidence.

The team split recorded in the project documents is: DETECT handles event processing and detection, GRAPH handles replay and topology, VIZ handles visualization and containment UI, and LEAD-CORE handles backend integration and forecasting. My integration work connects these parts; it does not mean that every team's UI or detector implementation is mine.

## A two-minute opening

> PRECOG is a simulation-first cybersecurity operations prototype. It connects a replayed security event to a host and network graph, then estimates which reachable host may be targeted next. The operator can inspect the event, graph path, and forecast in a web interface, and can try a response through a separate proposal and confirmation flow. That response changes only the simulation state; it does not block a real network.
>
> My assigned area is LEAD-CORE. I built the backend integration around Flask and the Precog forecasting engine. The backend gives the other modules shared hooks, a thread-safe WorldState, API routes, schema checks, and workspace switching. The replay and graph modules tell Precog when a host is compromised and when the next move is attempted. Precog filters the graph to feasible targets, ranks those targets from route-transition evidence, publishes the forecast, then resolves it when replay reveals the next move.
>
> The host predictor is a first-order Markov transition model with additive smoothing. In larger generated workspaces, the model can also back off to route-stage and zone patterns when exact host history is sparse. Its technique hint is a separate component; technique IDs do not rank the hosts. We evaluated using held-out generated routes and compared the model with uniform and rule-based baselines. Those results measure recovery of the supplied route generator, not performance against real attackers. The main contribution is an inspectable end-to-end integration prototype and a safe way to demonstrate that analyst workflow.

## Project purpose and boundary

**Problem:** An alert by itself does not show which other assets are reachable, how an intrusion could move through them, or what the next likely host might be. PRECOG joins those views in a replay-based workflow.

**What it does:** loads a selected workspace, replays scripted or supported recorded events, normalizes events, updates graph and host state, ranks feasible next hosts, shows evidence, records analyst decisions, and calculates session metrics.

**What it does not do:** no live packet sniffing is started; no exploit is run; there is no active scanning; containment is not sent to a firewall, endpoint, or production network. The bundled workspace packs are generated simulations. Real public-source datasets are documented or gated, but their raw traffic is not bundled and they have not established real-route ground truth here.

## System flow from input to screen

```mermaid
flowchart LR
    A[Scenario or installed pack] --> B[Replay / event adapter]
    B --> C[DETECT event processing]
    B --> D[GRAPH topology and live state]
    C --> E[Shared WorldState]
    D --> E
    D --> F[Precog: feasible candidates]
    F --> G[Host transition model]
    G --> E
    E --> H[Flask API /api/x]
    H --> I[React PWA /app]
    I --> J[Analyst reviews and confirms simulated response]
    J --> D
```

1. The Flask app is created by `lead-core/backend/run_app.py`. It loads configuration, initializes the existing NIDS database and users, and imports the NIDS Flask app without editing the vendored NIDS files.
2. `lead-core/backend/addons/loader.py` creates the add-on context: configuration, contracts, hooks, and one `WorldState`. It discovers and registers role packages.
3. Role packages register objects under hook names. For example: `replay`, `events`, `graph`, `precog`, and `containment`. This keeps the modules connected through small interfaces instead of importing each other's internals.
4. During replay, DETECT creates normalized event records and GRAPH updates the graph. When a host becomes compromised, GRAPH calls `precog.on_compromise(host)`.
5. Precog asks GRAPH for one-hop feasible targets that are still in a normal state. It ranks them, creates a pending forecast, validates it against the forecast contract when validation is enabled, publishes it to WorldState, captures bounded explanation inputs, and writes an audit summary.
6. When the next attempted move is observed, GRAPH calls `precog.on_attempt(from_host, to_host, blocked)`. Precog resolves the pending forecast as a hit or miss, updates session metrics, and saves a throttled session snapshot.
7. Flask serves JSON endpoints under `/api/x`; React is served under `/app/`. The shared frontend polling hook asks for state every 1.5 seconds and can send the last version so unchanged state can return a small response.
8. A response is proposed and separately confirmed by an authorized user. It updates simulated host state and an audit record only.

## My backend integration contribution

### Add-on hooks

`lead-core/backend/addons/hooks.py` defines the allowed hook names and the object methods each role promises. `loader.py` imports each package and calls its `register(ctx)` function. The context is the common connection point. A missing optional module is reported as missing; a broken import or registration is recorded in the load report. Routes that need an unavailable hook return a clear `501 not built` error.

**Why:** multiple teammates could implement separate parts against agreed interfaces. Integration does not require rewriting one module every time another role changes. It also makes startup diagnostics and partial development clearer.

### Shared state and contracts

`lead-core/backend/addons/world_state.py` owns the current graph snapshot, alerts, forecast list, actions, replay status, metrics, sessions, and bounded time-travel history. An `RLock` protects reads and writes from concurrent replay and web-request threads. Every state change increments a version; clients can poll with `since=<version>`. The state object returns copies so a route cannot mutate internal state by holding a reference.

`lead-core/backend/addons/contracts.py` validates important API and event objects against JSON Schemas. The contracts in `contracts/schemas/` give teams a shared payload shape. This catches incompatible data at module boundaries and lets frontend/backend development proceed in parallel.

**Why:** replay runs in the background while multiple browser clients read state. One synchronized owner is easier to reason about than separate copies of graph, alert, and forecast state. Contracts make the integration boundary explicit.

### Workspace switching

`lead-core/backend/addons/workspaces.py` loads a validated installed pack by ID. On activation it stops active replay/streaming, saves bounded workspace history, rebuilds the topology and host maps, swaps in that pack's Precog model, resets pending forecast/explanation state and transient graph state, and binds audit/session/analytics paths to the selected workspace. `demo-6` remains the boot default.

**Why:** a forecast must use the active workspace's model and topology. Resetting transient state prevents a pending forecast or cache from one workspace leaking into another. Pack IDs are validated identifiers; the runtime does not accept an arbitrary filesystem path or remote URL.

### Web and deployment integration

The backend exposes the React bundle and the API from one Flask service. Local launch uses Waitress, which works on Windows; the hosted blueprint uses Gunicorn with one worker and four threads. WorldState is in process memory, so one worker keeps all API requests on the same state. The database is SQLite for this local prototype.

## How the Precog model works

### Inputs and target

The training input is the ordered `path` in each workspace's `routes.jsonl`. A path such as `[host-a, server-b, file-server]` gives transitions `host-a → server-b` and `server-b → file-server`. The model's question is narrow: given the current source host and current feasible candidates, which candidate is the next hop in a route?

The detector event stream is not used as a host-ranking feature. Protocol, port, bytes, detector label, and ATT&CK technique do not enter the host transition score. This avoids treating event records as route labels when the records are not aligned to complete labeled attack paths.

### Exact-host transition model

The base model counts how often training routes move from host `u` to host `v`. For current feasible candidate set `C`, it calculates:

```text
P(v | u, C) = (count(u → v) + α) /
              (sum(count(u → c), for c in C) + α × |C|)
```

`α` is additive smoothing. It prevents unseen but feasible candidates from automatically receiving zero probability. Probabilities are normalized over the current feasible candidate set, not over every host in the workspace. If the smoothing denominator is zero, the implementation returns a uniform distribution. Scores are sorted high-to-low; ties are broken by host ID so output is repeatable.

### Context backoff for generated packs

Larger generated workspaces have sparse exact host-to-host counts. Where a pack has complete host-zone metadata, the model can also estimate target-zone distributions pooled by route-stage bucket and by route stage plus source zone. Late route stages are pooled into one bucket. Candidate hosts inherit their zone's share, adjusted for how many feasible candidates are in that zone. The model blends the exact-host and context distributions.

The smoothing value and the exact/context and source-zone mixture weights are selected by negative log loss on an inner validation split taken only from training routes. If no usable context exists, prediction uses the exact-host component. Legacy models without context continue to load. The six-host demo retains its legacy exact-host model.

### Separate technique hint

The engine looks up the last known ATT&CK technique for the compromised host and returns a likely-next-technique hint using a technique-transition table or curated lookup fallback. This is a separate hint from the host ranking. It does **not** change candidate probabilities or host order. ATT&CK is a behavior vocabulary, not proof that a record is malicious.

### Forecast resolution and metrics

The forecast contains up to three target hosts with ranks and confidence scores. When replay reveals the attempted host, the forecast is a hit if that host appeared in the Top 3; rank 1 is the Top-1 result. The engine records whether the move was blocked and refreshes metrics.

- **Top-1:** actual next host was ranked first.
- **Top-3 hit:** actual next host appeared among the first three. The project's JSON field is called `precision_at_3`, but it is a hit indicator, not classical precision@3.
- **MRR:** rewards placing the actual host higher in the ranking.
- **Log loss / negative log likelihood:** penalizes assigning low probability to the actual next host.
- **ECE:** estimates calibration error by comparing stated confidence with observed frequency in confidence bins.
- **Containment success rate:** in the replay, how often a simulated executed containment of a predicted target blocked the subsequent move.

None of these session metrics establish live SOC effectiveness.

## Evaluation evidence and limitations

The evaluation splits whole route sequences with a fixed seed. Hyperparameters are chosen on a validation subset of the training routes; the held-out routes are used for reported scores. It compares the learned model with a uniform baseline and a simple edge-likelihood/rule baseline. The current documented results are:

| Workspace | Hosts | Held-out forecasts | Top-1 | Uniform Top-1 | Rule Top-1 | Top-3 hit | ECE |
|---|---:|---:|---:|---:|---:|---:|---:|
| demo-6 | 6 | 149 | 0.6510 | 0.5503 | 0.6376 | 1.0000 | 0.0572 |
| synth-enterprise-30 | 30 | 74 | 0.2703 | 0.2162 | 0.1892 | 0.6622 | 0.0340 |
| synth-enterprise-120 | 120 | 98 | 0.1735 | 0.1020 | 0.0612 | 0.4898 | 0.0316 |
| synth-enterprise-300 | 300 | 153 | 0.1569 | 0.1046 | 0.1503 | 0.4444 | 0.0467 |
| synth-datacenter-300 | 300 | 157 | 0.1783 | 0.1401 | 0.1210 | 0.3758 | 0.0339 |

These are generator-specific, held-out generated-route results. The Top-1 gains are modest and sample counts are limited. The six-host demo's Top-3 hit of 1.0 is structurally uninformative because there are never more than three feasible candidates. The 300-host datacenter model has slightly worse log loss than uniform despite better Top-1, so its probabilities are not consistently better. Route files lack capture timestamps, so this is not a chronological or real-network generalization test.

The latest saved prediction audit documents 580 Python tests passed / 1 skipped, 174 web tests passed, 71 contracts validated, and 144 browser checks passed. These are stored project audit results, not tests rerun for this prep.

## Key design decisions and why

1. **Replay and simulation first.** This makes the entire workflow demonstrable without running an attack or touching infrastructure. Every screen and response action should preserve this boundary.
2. **Separate event detection from next-host prediction.** Detection asks whether an event looks suspicious; Precog asks which feasible host follows a route. They use different labels and evidence.
3. **Use a transparent first-order Markov model.** The route corpus is small and synthetic. A count-based model is easy to inspect, explain, and compare with simple baselines. A deep model would imply more data and validation than the project has.
4. **Filter by graph feasibility before ranking.** The forecast should not recommend an impossible direct move or an already compromised host. The probabilities are conditional on this candidate set.
5. **Smooth sparse counts and tune only on training validation data.** Smoothing reduces zero probabilities. Keeping held-out routes separate avoids using test outcomes to choose model settings.
6. **Add zone/stage context only when metadata supports it.** It shares evidence across hosts in larger sparse graphs while preserving the exact-host baseline and compatibility with older models.
7. **Keep technique hints separate.** ATT&CK transition hints provide context but are not a host score and are not evidence of actual maliciousness.
8. **Use hooks, a shared state owner, and JSON contracts.** These enable parallel work across DETECT, GRAPH, VIZ, and LEAD-CORE with stable module boundaries.
9. **Switch workspaces as an isolated context.** Stop active work, swap model/topology, reset transient state, and use workspace-specific histories to avoid cross-pack contamination.
10. **Keep one server worker.** The authoritative WorldState is in memory and not shared across multiple worker processes.
11. **Keep generated labels clearly marked as simulation.** Do not bundle raw data without recorded source terms, checksums, and defensible label semantics.
12. **Use two-step, role-checked containment.** Preview/propose and confirm are separate so the analyst can inspect the simulated effect. No production control plane is contacted.

## Likely questions from the guide

**What exactly is your contribution?**  
My assigned responsibility is LEAD-CORE: the backend add-on integration, hook and state interfaces, and the Precog host-forecasting engine. The other roles own their detector, replay/graph, and visualization/containment pieces; my work connects them through shared contracts and APIs.

**What is a Markov model in this project?**  
It estimates the next state from the current state using observed transitions. Here, states are host IDs and transitions are consecutive hosts in training routes. It is first-order because the exact-host component conditions on the current host, with optional route-stage and zone backoff for supported packs.

**Why not use a neural network or claim AI prediction?**  
The available route set is small and generated. A simple transition model is inspectable and gives an honest baseline. More complex models would need more representative, timestamped routes and stronger validation.

**How do you stop impossible predictions?**  
GRAPH supplies only one-hop feasible hosts still in the normal state. Precog normalizes and ranks only that candidate set. If no candidates remain, it does not create a forecast.

**How do you prevent data leakage in evaluation?**  
Routes are split into training and held-out sets with a fixed seed. Alpha and context weights are selected on an inner validation split from training routes only. The held-out routes are used for reporting, not tuning.

**What does 65.1% mean?**  
For the six-host generated demo routes, the Top-1 target matched the held-out next host in 65.1% of 149 forecasts. The rule baseline was 63.76%, and uniform was 55.03%. This is not real attacker accuracy. The Top-3 number is 100% because at most three candidates exist, so it does not show a useful improvement.

**Is 65.1% really better than simple rules (63.8%)?**  
Not proven by that test: it has only 149 forecasts, so the possible error (±3.9 points) is larger than the lead. So we made a bigger one: 2,500 new simulated attacks on each of eight networks (`lead-core/precog/tools/evaluate_fresh.py`). There Precog's first guess beats simple rules on every network by 2.4 to 6.2 points, each time more than three times the possible error. On the demo network it is 60.5% against 56.8%. All attacks are simulated, so this says nothing about real attackers.

**Why not a stronger model, then?**  
We tried. The attackers in our simulation choose partly at random, so we can calculate the best score anyone could reach: 60.8% on the demo network. Precog is already at 60.5%, so no model can do much better there. On the live console's larger networks counting was not enough, because most connections never appear in training. There a **target choice model** (a conditional logit: how easy is the move, how valuable is the target, how often did it happen before) lifts the first guess from 34.8% to 38.0% on the 40-host network, where the best possible is 38.1%.

**Does the automatic attacker use Precog's forecast?**  
Not any more. It used to weigh the forecast when choosing, which made the forecast look better than it was. It now chooses by ease and value only, and a test makes sure it never reads the forecast.

**Does the model use alerts or packet features?**  
No. The current host ranking uses the route transition model, feasible candidates, and supported route-stage/zone context. Detector labels, ports, bytes, and ATT&CK techniques do not affect the host score. Technique prediction is a separate hint.

**What happens when a workspace changes?**  
The manager stops active replay/streaming, saves bounded workspace history, rebuilds graph and host mappings, loads the pack's own model, clears pending forecast and transient state, then activates that context. This prevents a previous pack's model or pending state from being used in the new pack.

**Why can the app use one worker only?**  
The live WorldState is an in-memory object owned by one process. Multiple independent workers would each have a different copy. A shared external state store would be needed before safely scaling to multiple workers.

**Is containment real?**  
No. It updates the simulated graph/host state and the audit trail after proposal and confirmation. There is no firewall, endpoint, or production-network call.

**What are the biggest limitations?**  
The routes are generated, the sample counts are modest, and there are no route timestamps for chronological validation. Detection modes for the generated packs are demonstration modes, and the real-source raw datasets are not installed. The forecast is a ranked hypothesis for an analyst, not a reliable operational prediction.

**What would you do next?**  
Obtain a legally usable, time-stamped dataset with defensible host-to-host route labels; evaluate chronologically on held-out environments; expand and validate detector modes separately; then study richer graph-conditioned models and calibration. Keep the simulation boundary until any production integration has its own security and operational review.

**Is a PWA really a mobile app?**
It installs from the browser, has its own icon and window, opens without a connection, uses the camera and the fingerprint reader, and receives notifications while it is closed. One code base runs on Android, iPhone and the desktop, and an update needs no store. What it cannot do: run code in the background for long, or appear in the Play Store without a wrapper.

**How does the fingerprint work without the server seeing it?**
The phone holds a private key (a passkey) and unlocks it with the fingerprint. The server sends a one-time challenge, the phone signs it, and the server checks the signature with the public key. For a defence, the challenge belongs to that one action, so an old signature is useless. Code: `lead-core/backend/addons/phone/passkeys.py`.

**How do notifications work without Firebase?**
Browsers have a standard for it. The phone's browser gives the server an address at its own push service; the server encrypts each message for that one phone (RFC 8291) and proves who it is with a signature (RFC 8292). The push service cannot read the message. Code: `lead-core/backend/addons/phone/web_push.py`.

**Why does Precog name a certain computer?**
The model multiplies three factors: how easy the move is, how valuable the target is, and what earlier attackers did. The panel shows each factor against the average computer in reach. Multiplied and scaled to 100% they are the forecast itself, so the explanation is not made up afterwards.

**Is the class game fair?**
The attacker's move is drawn before the vote opens, from the same rule as the simulated attacks Precog learned from: ease and value, with luck. It sees neither votes nor the forecast, and nothing about the answer is sent to a phone before the vote closes. In 240 simulated rounds blind guessing was right 26% of the time, Precog 43%, and always taking the best mix of ease and value also 43%. A class can win.

## Plain-language project questions

These are the broader questions a guide may ask to understand the purpose and judgment behind the project. Keep answers conversational and connect each choice to the project’s scope.

**Why did you choose simulation mode?**  
We are building a student prototype, and working with a real organization’s network would require permission, safe access, and reliable real data. Simulation lets us demonstrate the whole workflow without risking real systems. It also gives us repeatable scenarios, so we can compare runs and explain exactly what happened.

**If it is simulated, what is its practical use?**  
It is useful for learning and evaluating the workflow: how an alert relates to a host, how a possible attack path is shown, how a next-host suggestion is presented, and how an analyst reviews a response. It can also reveal integration and usability problems before anyone considers connecting to real infrastructure. It is a prototype and teaching aid, not a security product that protects a live network.

**How did you train the model?**  
We used ordered host paths in the project’s route files. For every consecutive pair, we counted how often the route moved from one host to the next. Those counts form a simple transition model. We then evaluated it on routes held out from training. For generated packs with zone information, we also tested whether broad route-stage and zone patterns helped when individual host histories were sparse.

**What parameters did you use? How did you choose them?**  
The main parameter is alpha, which adds a small amount of smoothing so a transition not seen in the training routes does not automatically get a zero score. For the current six-host demo the saved model uses alpha 0.01. For the generated workspaces, alpha and the context mixture weights were selected from documented candidate values using a validation portion of the training routes. The held-out routes were kept aside for the reported evaluation. The precise selected values differ by workspace, so I would show that workspace’s model/evaluation card if asked for its exact settings.

**Why did you use a simple transition model instead of a more advanced AI model?**  
The available route data is small and generated. A simple model is easier to inspect and explain, and it lets us compare results with a uniform guess and a basic rule. A more complex model would not fix the lack of representative real routes; it could make the result harder to explain without giving us stronger evidence.

**What problems led you to choose simulation?**  
The project does not have authorized access to a real operational network or a sufficiently documented, time-stamped set of real host-to-host attack paths. Running live capture or containment without that access would be unsafe and outside the project scope. Some public datasets also have licensing, download, storage, labeling, and format questions. Simulation gives us a controlled path to build and demonstrate the integration while being honest about what is not yet validated.

**Why are some datasets not installed?**  
Listing a dataset in the documentation does not mean we have the source files or permission to redistribute them. Before installing or shipping a real dataset, we need to check its licence and terms, record the exact files and checksums, understand what its labels actually mean, and confirm that it supports our task. A dataset labeled by network flows, for example, may not tell us the true sequence of hosts an attacker moved through. We left uncertain datasets unavailable instead of treating their labels as route ground truth. The packs that are installed for this prototype are generated and marked as simulation.

**Can this predict what a real attacker will do?**  
We have not shown that. The current evaluation asks whether the model can rank the next host in held-out routes from the same generated workspaces. Real networks and attackers may behave differently. It should be described as a next-host hypothesis for the simulated scenario, not a reliable real-world prediction.

**If you were to implement this for a real organization, what would your plan be?**  
I would proceed in stages. First, work with the organization’s security and network teams to define the use case, permissions, privacy rules, and safety limits. Second, begin in read-only mode and integrate approved alert and asset inventory sources. Third, collect representative, time-stamped incident and movement data with carefully reviewed labels. Fourth, evaluate on later time periods and separate networks, compare against simple baselines, measure false alarms and calibration, and have analysts review the recommendations. Fifth, run the system in shadow mode where it suggests actions but does not execute them. Only after security review, reliability evidence, audit controls, rollback plans, and explicit organizational approval should any carefully limited response automation be considered.

**What would need to change before real deployment?**  
We would need real and representative data, stronger chronological and cross-network evaluation, validated detection for the organization’s traffic, authentication and access controls suited to its environment, durable shared state and audit storage, monitoring and recovery procedures, and security review. Any response integration would need least-privilege access, human approval, testing, and a rollback path. The current simulation does not provide those things by itself.

**What is the biggest lesson from choosing simulation?**  
Simulation helped us prove that the parts can work together and made the workflow repeatable. It also forced us to be clear about the gap between a working demonstration and evidence that a system is effective in a real security operation.

## Model performance: which numbers belong to which model?

If asked “what is the accuracy?”, first clarify which model and task the guide means. This project has a **next-host forecaster**, a **live replay detector**, and a **separate offline detector experiment**. Their scores are not interchangeable.

### Precog next-host forecasting model

Precog does not use ordinary binary classification accuracy as its main score. At each point it ranks candidate next hosts, so the clearest measure is **Top-1 hit rate**: the share of held-out route steps where rank 1 was the actual next host.

For `demo-6`, the saved evaluation used 149 held-out forecasts:

| Measure | Precog | Rule baseline | Uniform baseline | Plain meaning |
|---|---:|---:|---:|---|
| Top-1 hit rate | 65.10% | 63.76% | 55.03% | How often the first-ranked host was the actual next host |
| Top-3 hit rate | 100% | 100% | 100% | Actual host was somewhere in first three; not useful here because there are at most three candidates |
| Expected calibration error | 5.72% | 4.17% | 0% | How far stated confidence tends to differ from observed hit frequency; lower is better |
| Top-1 standard error | 3.90 percentage points | 3.94 pp | 4.08 pp | A rough indication of sampling uncertainty in each estimate |

The model is only modestly ahead of the rule baseline on this demo, and the estimates have uncertainty. Do not say “the model is 100% accurate”: that would misuse the Top-3 result. Do not call Top-1 “real-world accuracy”; say **65.1% Top-1 on held-out routes generated for the six-host simulation**.

The installed generated packs also have Top-1 results in the earlier table. They are separate workspaces with different graph sizes and generated route patterns; scores will naturally differ. On `synth-datacenter-300`, for example, Top-1 is above uniform but held-out log loss is slightly worse than uniform. This shows why we look at more than one metric and avoid claiming that the model is reliably calibrated everywhere.

### Separate offline intrusion-detection experiment

The DETECT part also contains an offline LCCDE ensemble experiment using LightGBM, XGBoost, and CatBoost on a 5% CICIDS2017 sample. On its random stratified 80/20 split, after data cleaning, the saved binary BENIGN-versus-attack results are:

| Measure | Saved result | Plain meaning |
|---|---:|---|
| Precision | 99.78% | Of rows called attacks, this share really had an attack label in this test split |
| Recall | 99.71% | Of attack-labelled rows in this test split, this share were flagged |
| F1 | 99.74% | One combined score balancing precision and recall |
| False-positive rate | 0.23% | Of benign rows, this share were incorrectly flagged |

These high scores apply to a **random test split from the same prepared dataset**, not future traffic. The experiment also hid one attack class from training at a time. In those checks, the hidden attack detection rate ranged from 0% to 6% by class. That is a crucial limitation: high scores on familiar labels do not mean the model recognizes an attack type it has never seen. The offline experiment is separate from the live NIDS detector and should not be presented as its accuracy.

### Anomaly detection: the answer to unknown attack types

`detect/offline_model/run_anomaly.py` tests a second detector that learns **only normal traffic** and flags what does not fit, so no attack type is new to it. Mean of five random splits, with false alarms on 5% of normal traffic:

| Attack type | Trained detector, type left out | Anomaly detector |
|---|---:|---:|
| Port scan | 4% | 97% |
| Infiltration (only 36 rows) | 0% | 93% |
| Web attack | 1% | 89% |
| DoS | 3% | 86% |
| Brute force | 6% | 41% |
| Bot | 0% | 3% |

Say the price too: 5% false alarms is far too many to page a person for. With only 2%, it finds 36% on average instead of 68%. Bot traffic looks like normal traffic to it. The live detector does not use this model.

### Live NIDS detector and generated-pack modes

The demo replay calls the vendored NIDS Isolation Forest detector. The project does not present a comparable held-out score for this live replay detector in the saved offline report. Avoid borrowing the offline LCCDE score and attributing it to NIDS. For larger generated packs, `labels` mode replays known generated labels and is not prospective detection; `graph-novelty` is a simple first-seen-edge heuristic, not a trained detector. They are demonstration modes, so do not report their replay label agreement as real detector accuracy.

### Explain the common terms simply

- **Accuracy:** out of all test examples, how many labels were right. It can hide poor performance on rare classes, so say what dataset and split it came from.
- **Precision:** when the model raises an alert, how often it is correct. Low precision means more false alarms.
- **Recall:** of the actual attacks in the test data, how many it catches. Low recall means missed attacks.
- **F1:** a single balance of precision and recall; it does not replace looking at both.
- **False-positive rate:** how often benign examples are incorrectly flagged as attacks.
- **Calibration / ECE:** whether a forecast's confidence matches how often forecasts at that confidence level come true. A low ECE is about confidence quality, not about ranking every next host correctly.
- **Baseline:** a simple comparison such as guessing uniformly or ranking by edge likelihood. A model result is more informative when compared against a reasonable baseline.

**Safe answer to “So is your model accurate?”**  
> For Precog, on the six-host generated-route evaluation, the Top-1 forecast matched the next host 65.1% of the time across 149 held-out forecasts. That was above the uniform baseline of 55.03% and slightly above the rule baseline of 63.76%. The sample is small and generated, so this only shows learning of those simulated routes; it does not establish real-world prediction accuracy. The separate offline detector had high scores on its random CICIDS2017 split, but it struggled when attack classes were omitted from training, so we do not claim production detection performance.

## Five-minute demo order

1. Open the active workspace card and explain its provenance, capabilities, and limits.
2. Start a built-in scenario replay and show the alert/event plus the host/edge state change.
3. Show the pending forecast and point out the feasible candidate set and Top-1/Top-3 ranks.
4. Open the explanation/model view and distinguish exact transition counts, smoothing, and the separate technique hint.
5. Use a proposal then confirmation for a simulated response; show the simulation label and audit entry.
6. Let the next replay move resolve the forecast, then show that the metrics are session/replay metrics.
7. Finish with the limitations: generated route evidence, no live sniffing, no real containment.

## Source map to keep open while rehearsing

- Backend startup and composition: `lead-core/backend/run_app.py`, `lead-core/backend/addons/loader.py`
- Hook contracts and shared state: `lead-core/backend/addons/hooks.py`, `lead-core/backend/addons/world_state.py`, `contracts/schemas/`
- Precog algorithm and runtime: `lead-core/precog/precog_engine/model.py`, `lead-core/precog/precog_engine/engine.py`, `lead-core/precog/precog_engine/technique_layer.py`
- Live console forecast: `lead-core/precog/precog_engine/choice.py`, `train_forecast` in `lead-core/backend/addons/lab/netgen.py`
- Larger tests: `lead-core/precog/tools/evaluate_fresh.py`, `detect/offline_model/run_anomaly.py`
- Phone app: `lead-core/backend/addons/phone/`, `web/src/areas/pwa/`, `web/public/sw.js`; class game: `lead-core/backend/addons/classgame/`, `web/src/areas/classgame/`
- Evaluation: `lead-core/precog/precog_engine/evaluation.py`, `lead-core/precog/precog_engine/metrics.py`, `lead-core/precog/tools/evaluate_precog.py`
- Workspace isolation: `lead-core/backend/addons/workspaces.py`, `docs/WORKSPACES.md`
- Current prediction analysis and caveats: `docs/PRECOG_PREDICTION_AUDIT.md`
- Recorded project decisions and response boundary: `docs/DECISIONS.md`, `docs/RESPONSE_GOVERNANCE.md`
- Team responsibilities and complete architecture: `docs/MASTER_PROJECT_DOCUMENT.md`, `PRECOG_Review1_Report.docx`

## Final rehearsal reminder

Know these five points without looking: **my role**, **the event-to-forecast flow**, **the smoothed transition formula**, **the held-out generated-route result and its limits**, and **the fact that containment is simulation-only**. If asked a question beyond the evidence, state what the current implementation shows and name the validation needed next.
