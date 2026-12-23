// Export helpers for the lab panels: LaTeX for equations, CSV for measured tables. Pure; unit tested.

/** One align block per equation: the symbolic form, then the same form with the real numbers. */
export function equationsLatex(equations) {
  return (equations || []).map((e) => `% ${e.title}\n\\begin{align}\n${e.symbolic} \\\\\n${e.numeric}\n\\end{align}`).join('\n\n')
}

function csvCell(value) {
  if (value === null || value === undefined) return ''
  const text = String(value)
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function toCsv(head, rows) {
  return [head.join(','), ...rows.map((row) => row.map(csvCell).join(','))].join('\n')
}

export function benchmarkCsv(bench) {
  return toCsv(
    ['bytes', 'runs', 'encrypt_mean_ms', 'encrypt_std_ms', 'decrypt_mean_ms', 'throughput_mb_s', 'ciphertext_entropy'],
    (bench?.rows || []).map((r) => [r.bytes, r.runs, r.encrypt_ms.mean, r.encrypt_ms.std, r.decrypt_ms.mean, r.throughput_mb_s, r.ciphertext_entropy]),
  )
}
