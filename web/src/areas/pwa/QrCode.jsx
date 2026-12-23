import { useMemo } from 'react'
import qrcode from 'qrcode-generator'

const QUIET = 4 // the empty border every scanner needs

/** One path for all dark squares: rows of neighbours are joined, so there are no hairlines between them. */
export function qrPath(text) {
  const code = qrcode(0, 'M')
  code.addData(text)
  code.make()
  const size = code.getModuleCount()
  let path = ''
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (!code.isDark(y, x)) continue
      let end = x
      while (end < size && code.isDark(y, end)) end += 1
      path += `M${x + QUIET} ${y + QUIET}h${end - x}v1h${x - end}z`
      x = end
    }
  }
  return { path, size: size + 2 * QUIET }
}

/** Always dark on white, in both themes: many phone cameras cannot read a light code on a dark ground. */
export default function QrCode({ text, label, className = '' }) {
  const { path, size } = useMemo(() => qrPath(text), [text])
  return (
    <svg className={`qr ${className}`.trim()} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect className="qr-ground" width={size} height={size} /><path className="qr-dark" d={path} />
    </svg>
  )
}
