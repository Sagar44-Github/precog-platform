// Pure helpers of the Stego Lab page: sizes, bits, words. No React, no browser.
export const bytesOf = (text) => new TextEncoder().encode(text).length

/** What the server really hides: the message plus its envelope (addons/lab/stego_codec.py, packed_size). */
export function packedSize(bytes, name = null, password = '') {
  if (name === null && !password) return bytes
  return 6 + Math.min(120, bytesOf(name || '')) + bytes + (password ? 44 : 0)
}

export const bitsOf = (value) => value.toString(2).padStart(8, '0')

export const count = (n) => Math.round(n).toLocaleString('en')

export function percent(share) {
  const p = share * 100
  if (p === 0) return '0%'
  if (p < 0.01) return 'under 0.01%'
  return `${p < 1 ? p.toFixed(2) : p < 10 ? p.toFixed(1) : Math.round(p)}%`
}

/** Two pictures as a sentence: how many colour values changed, and by how much. */
export function changeText(quality, values) {
  if (!quality.changed_values) return 'Nothing changed.'
  const by = quality.largest_change === 1 ? 'each by 1' : `each by at most ${quality.largest_change}`
  return `${count(quality.changed_values)} of ${count(values)} colour values changed, ${by}.`
}

/** PSNR in words. Above 40 dB people cannot tell two photos apart side by side. */
export const looksText = (psnr) => (psnr === null ? 'The pictures are identical.' : psnr >= 40 ? 'The two pictures look the same.' : psnr >= 34 ? 'You have to look closely to see a difference.' : 'The difference can be seen.')

export const METHOD_NAMES = { row: 'Row by row', scatter: 'Scattered', gentle: 'Scattered and disguised', robust: 'JPEG-safe' }
export const METHOD_NOTES = {
  row: 'Simple and large. Easy to catch.',
  scatter: 'Encrypted and spread out. Needs a password.',
  gentle: 'Also hides from the statistical tests.',
  robust: 'Survives JPEG, cropping and resizing. Holds little.',
}
export const needsPassword = (method) => method === 'scatter' || method === 'gentle'

/** The detectors, in the order the server runs them (addons/lab/stego_detect.py). */
export const TESTS = [
  { id: 'pairs', name: 'Pairs of values', text: 'The test this project already uses. It checks whether neighbouring values, such as 148 and 149, appear equally often. Plain text slips past it.' },
  { id: 'rs', name: 'RS analysis', text: 'Flips last bits on purpose and compares how much rougher the picture gets. Estimates how full the picture is.' },
  { id: 'sample', name: 'Sample pairs', text: 'Compares each pixel with its neighbour. A second opinion on how full it is.' },
  { id: 'past', name: 'JPEG past', text: 'Most photos were a JPEG once, and JPEG leaves smooth areas perfectly smooth. Hidden bits disturb that, whatever trick was used.' },
  { id: 'reading', name: 'Just reading', text: 'Reads the last bits in the usual orders and looks for text and known file types.' },
  { id: 'pattern', name: 'Repeating pattern', text: 'The JPEG-safe method repeats itself across the picture. This looks for the repetition.' },
]
export const LEVELS = {
  found: { word: 'Found something', glyph: 'eye' },
  unsure: { word: 'Not sure', glyph: 'help' },
  clear: { word: 'Found nothing', glyph: 'minus' },
  none: { word: 'Cannot tell here', glyph: 'more' },
}

/** One test's answer in a few words, next to its level. */
export function answerText(id, answer) {
  if (answer.level === 'none') return id === 'past' ? 'this picture has no JPEG past to compare with' : 'mostly flat colour, nothing to measure'
  if (id === 'pairs') return `score ${answer.score.toFixed(2)} of 1`
  if (id === 'reading') {
    if (answer.kind === 'marker') return answer.locked ? `a locked message of ${count(answer.bytes)} bytes` : `a message of ${count(answer.bytes)} bytes`
    if (answer.kind === 'file') return `looks like ${answer.what}`
    return answer.kind === 'text' ? 'readable text' : ''
  }
  if (id === 'pattern') return answer.level === 'found' ? (answer.readable ? 'and it can be read' : 'but it needs a password') : ''
  return answer.level === 'clear' ? '' : `about ${percent(answer.filled)} filled`
}

/** Rows as CSV text; the first row holds the names. */
export const csv = (rows) => rows.map((row) => row.map((cell) => (/[",\n]/.test(String(cell)) ? `"${String(cell).replaceAll('"', '""')}"` : cell)).join(',')).join('\n')

export function latexTable(head, rows, caption) {
  const safe = (v) => String(v).replace(/([%&_#])/g, '\\$1')
  return ['\\begin{table}[ht]', '\\centering', `\\begin{tabular}{${'r'.repeat(head.length)}}`, '\\hline', `${head.map(safe).join(' & ')} \\\\`, '\\hline', ...rows.map((r) => `${r.map(safe).join(' & ')} \\\\`), '\\hline', '\\end{tabular}', `\\caption{${safe(caption)}}`, '\\end{table}', ''].join('\n')
}

/** Column names and which rows of a picture lie inside the magnifier: keeps a `size` square inside the picture. */
export function spotIn(x, y, width, height, size = 16) {
  const keep = (v, max) => Math.max(0, Math.min(max - 1, Math.round(v)))
  const col = keep(x, width)
  const row = keep(y, height)
  const start = (v, max) => Math.max(0, Math.min(max - size, v - size / 2))
  return { x: col, y: row, left: start(col, width), top: start(row, height) }
}
