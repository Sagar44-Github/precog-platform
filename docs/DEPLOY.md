# Hosted demo deployment

## Render Free Web Service

The repository includes `render.yaml` for a single Render web service. Render's free web services can sleep after 15 minutes without inbound traffic, take about a minute to wake, and lose local filesystem changes after a restart or sleep. Treat the demo database and audit file as temporary. See [Render's free service limits](https://render.com/docs/free).

Build from the repository root using the command in `render.yaml`. The service command runs from `lead-core/backend`:

```sh
gunicorn --workers 1 --threads 4 --timeout 120 --bind 0.0.0.0:$PORT wsgi:application
```

Keep one worker because `WorldState` is in memory and must be shared by every request.

Set these environment variables in Render's service settings:

| Variable | Value |
|---|---|
| `SECRET_KEY` | A long random Flask session secret; Render can generate this value. |
| `ADMIN_PASSWORD` | A private password of at least 8 characters. |
| `SIGNING_KEY` | A stable 64-character hexadecimal Ed25519 private key. Generate with `python -c "import secrets; print(secrets.token_hex(32))"` and store it only in Render's environment settings. |
| `DATA_MODE` | `live` |
| `COOKIE_SECURE` | `1` |
| `REPLAY_DECISION_TIMEOUT` | `120` seconds, or a larger value for a slow demo. |

The service must accept loopback TCP connections for the deception channel. GRAPH's router currently opens a TCP listener on `127.0.0.1` with a dynamically assigned port. The code has no in-process `socketpair` fallback. If the host blocks loopback TCP listeners, Shadow cannot run there until that fallback is implemented and verified.

## Before the demo

1. Open the public service URL at least two minutes before presenting; wait for `/api/x/health` to return HTTP 200 after any cold start.
2. Sign in and confirm the dashboard loads over HTTPS.
3. Check `/api/x/system` for live mode and the `channel`, `graph`, `replay`, `events`, `containment`, and `precog` hooks.
4. Check `/api/x/channel/status`, then run one low-speed direct-contain rehearsal with `python lead-core/integration/golden_path.py --no-shadow --repeat 1`.
5. Verify the channel's loopback TCP listener works before presenting Shadow. Keep the service active while rehearsing; free instances may restart and their local files are ephemeral.

The live HTTP Shadow→Cut flow is implemented. The current `golden-path-shadow` scenario has no attack attempt before Cut, so it cannot produce a forecast outcome with `shadowed: true`; that scenario assertion remains unverified until GRAPH adds a pre-Cut attempt. The direct-contain rehearsal does not cover Shadow.
