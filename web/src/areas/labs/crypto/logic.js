// Pure helpers of the Crypto Lab page: no DOM, no three.js, unit tested.

export const OPERATIONS = {
  SubBytes: { title: 'Swap every byte', text: 'Each byte is looked up in a fixed table (the S-box) and replaced. This is the only step that is not linear, and it is what stops the cipher from being solved with equations.' },
  ShiftRows: { title: 'Shift the rows', text: 'Row 2 moves one place to the left, row 3 two places and row 4 three places. Bytes that shared a column are now spread over all four.' },
  MixColumns: { title: 'Mix the columns', text: 'The four bytes of each column are blended, so every byte of the result depends on all four. The last round leaves this step out.' },
  AddRoundKey: { title: 'Add the round key', text: 'The block is combined (XOR) with 16 bytes made from the key. Only someone with the key can do or undo this step.' },
}

/** Every operation on the first AES block, in order: [{ round, op, matrix, state, roundKey }]. */
export function traceSteps(trace) {
  const block = trace?.aes?.blocks?.[0]
  if (!block?.rounds) return []
  const steps = []
  for (const round of block.rounds) {
    for (const stage of round.stages || []) steps.push({ round: round.round, op: stage.op, matrix: stage.matrix, state: stage.state, roundKey: stage.round_key_fingerprint || null })
  }
  return steps
}

/** 32 hex characters as AES lays them out: down the columns first. */
export function stateMatrix(hex) {
  const bytes = String(hex || '').match(/../g) || []
  return Array.from({ length: 4 }, (_, row) => Array.from({ length: 4 }, (_, col) => parseInt(bytes[col * 4 + row] || '00', 16)))
}

/** The block AES starts from, then the state after each operation. */
export function statesOf(trace) {
  const steps = traceSteps(trace)
  return steps.length ? [stateMatrix(trace.aes.blocks[0].counter_block), ...steps.map((s) => s.matrix)] : []
}

const UNITS = [['year', 31557600], ['month', 2629800], ['day', 86400], ['hour', 3600], ['minute', 60], ['second', 1]]

/** "3 seconds", "about 40 years", "longer than the universe has existed". */
export function humanTime(seconds) {
  if (seconds === null || seconds === undefined || Number.isNaN(seconds)) return 'not known'
  if (seconds < 0.001) return 'instantly'
  if (seconds < 1) return `${Math.max(1, Math.round(seconds * 1000))} ms`
  if (seconds > 4.35e17) return 'longer than the universe has existed'
  for (const [name, size] of UNITS) {
    if (seconds < size) continue
    const n = seconds / size
    if (name === 'year' && n >= 1e9) return `${short(n / 1e9)} billion years`
    if (name === 'year' && n >= 1e6) return `${short(n / 1e6)} million years`
    const shown = n < 10 ? Math.round(n * 10) / 10 : Math.round(n)
    return `${shown.toLocaleString('en')} ${name}${shown === 1 ? '' : 's'}`
  }
  return 'instantly'
}

function short(n) { return n < 10 ? Math.round(n * 10) / 10 : Math.round(n).toLocaleString('en') }

/** 21975500000 -> "22 billion"; 5.7 -> "5.7". */
export function humanCount(n) {
  if (n === null || n === undefined) return 'not known'
  for (const [name, size] of [['billion', 1e9], ['million', 1e6]]) if (n >= size) return `${short(n / size)} ${name}`
  return n < 100 ? String(Math.round(n * 10) / 10) : Math.round(n).toLocaleString('en')
}

export function humanBytes(n) {
  if (n < 1024) return `${n} B`
  const units = ['KB', 'MB', 'GB']
  let value = n
  let unit = 'B'
  for (const u of units) { if (value < 1024) break; value /= 1024; unit = u }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${unit}`
}

/** First and last characters of long hex, in pairs of bytes. */
export function shortHex(hex, keep = 12) {
  const text = String(hex || '')
  return text.length <= keep * 2 + 2 ? text : `${text.slice(0, keep)}\u2026${text.slice(-6)}`
}

/** Splits two strings into runs that are equal or different, for highlighting what an attack changed. */
export function diffRuns(before, after) {
  const runs = []
  const length = Math.max(before.length, after.length)
  for (let i = 0; i < length; i += 1) {
    const changed = before[i] !== after[i]
    const last = runs[runs.length - 1]
    if (last && last.changed === changed) last.text += after[i] ?? ''
    else runs.push({ changed, text: after[i] ?? '' })
  }
  return runs.filter((r) => r.text)
}

/** The padding-oracle answer as frames: after `n` bytes, the text recovered so far (the last byte comes first). */
export function oracleFrame(steps, length, n) {
  const chars = Array(length).fill(null)
  let questions = 0
  for (const step of steps.slice(0, n)) {
    if (step.at < length) chars[step.at] = step.char
    questions += step.questions
  }
  return { chars, questions }
}

/** What to do to a locked file to test it. Each returns the new parts for a Blob made from `file`. */
export const FILE_ATTACKS = {
  flip: { label: 'Change one byte', make: async (file) => {
    const at = Math.floor(file.size * 0.6)
    const byte = new Uint8Array(await file.slice(at, at + 1).arrayBuffer())[0]
    return [file.slice(0, at), new Uint8Array([byte ^ 1]), file.slice(at + 1)]
  } },
  cut: { label: 'Cut off the end', make: async (file, info) => {
    const block = info.block_bytes + 16
    const start = info.sealed_size - info.size - 16 * info.blocks
    return [file.slice(0, info.blocks > 1 ? start + block * (info.blocks - 1) : Math.max(1, file.size - 20))]
  } },
  swap: { label: 'Swap two blocks', needs: 2, make: async (file, info) => {
    const block = info.block_bytes + 16
    const start = info.sealed_size - info.size - 16 * info.blocks
    return [file.slice(0, start), file.slice(start + block, start + 2 * block), file.slice(start, start + block), file.slice(start + 2 * block)]
  } },
}
