// Part 2 step E rehearsal: start a fresh live backend (temporary SQLite database, data dir and audit log, random
// admin password, port 55270), run lead-core/integration/golden_path.py --repeat N against it, save the output to
// web/e2e-artifacts/rehearsal/, then stop the backend and delete the temporary folder.
//
//   node scripts/golden-rehearsal.mjs            (5 runs)      REHEARSAL_RUNS=10 node scripts/golden-rehearsal.mjs
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
const repo = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const runs = String(Number(process.env.REHEARSAL_RUNS) || 5)
const out = join(repo, 'web', 'e2e-artifacts', 'rehearsal')
const port = 55270
const base = `http://127.0.0.1:${port}`
const python = join(repo, '.venv', 'Scripts', 'python.exe')
const dir = mkdtempSync(join(tmpdir(), 'precog-rehearse-'))
const password = randomBytes(18).toString('hex')
const env = { ...process.env, SECRET_KEY: randomBytes(32).toString('hex'), ADMIN_PASSWORD: password, DATA_MODE: 'live',
  DATABASE_URL: `sqlite:///${join(dir, 'rehearse.sqlite').replaceAll('\\', '/')}`, PRECOG_DATA_DIR: join(dir, 'data'),
  HOST: '127.0.0.1', PORT: String(port), COOKIE_SECURE: '0', AUTO_TRAIN_MODEL: '1', VALIDATE_CONTRACTS: '1', PUSH_WATCHER: '0' }
const child = spawn(python, ['lead-core/backend/run_app.py'], { cwd: repo, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
let log = ''
child.stdout.on('data', (c) => { log = (log + c).slice(-8000) })
child.stderr.on('data', (c) => { log = (log + c).slice(-8000) })
let code = 1
try {
  const deadline = Date.now() + 150000
  let health = null
  while (!health && Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`backend exited:\n${log}`)
    try { const r = await fetch(`${base}/api/x/health`); if (r.ok) health = await r.json() } catch { await new Promise((r) => setTimeout(r, 500)) }
  }
  if (!health) throw new Error(`backend did not start:\n${log}`)
  console.log(`fresh backend on ${base}, DATA_MODE=live, database, data and audit in ${dir}`)
  const r = spawnSync(python, ['lead-core/integration/golden_path.py', '--base', base, '--repeat', runs],
    { cwd: repo, env: { ...process.env, ADMIN_PASSWORD: password }, encoding: 'utf-8', timeout: 900000 })
  process.stdout.write(r.stdout || '')
  process.stderr.write(r.stderr || '')
  code = r.status
  mkdirSync(out, { recursive: true })
  writeFileSync(join(out, 'golden_path-runs.log'), `${new Date().toISOString()} ${base} DATA_MODE=live temp db/data/audit\n${r.stdout || ''}${r.stderr || ''}`)
  const audit = join(dir, 'data', 'audit', 'audit.jsonl')
  console.log(`temporary audit log: ${existsSync(audit) ? readFileSync(audit, 'utf-8').trim().split('\n').length + ' entries' : 'missing'}`)
} finally {
  child.kill()
  await new Promise((r) => setTimeout(r, 2000))
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
}
console.log(`golden_path exit ${code}`)
process.exitCode = code
