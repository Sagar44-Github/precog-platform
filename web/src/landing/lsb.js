// Hiding a message in the last bit of every colour value, for the landing page's "Try it". The layout is the one the
// platform's channel writes (graph/graph_channel/lsb.py): "PCL1", the length in four bytes, then the message, row by
// row through red, green and blue. So a picture saved here opens in the Stego Lab.
const MARKER = [80, 67, 76, 49]
const HEADER = 8

/** Bytes of message that fit in a picture with this many pixels. */
export const room = (pixels) => Math.max(0, Math.floor((pixels * 3) / 8) - HEADER)

/** The place of the n-th colour value in RGBA data (alpha is left alone). */
const place = (n) => n + Math.floor(n / 3)

/** A changed copy of the RGBA pixels, and how many colour values really changed. */
export function hide(rgba, message) {
  if (message.length > room(rgba.length / 4)) throw new RangeError(`${message.length} bytes do not fit`)
  const size = message.length
  const all = [...MARKER, (size >>> 24) & 255, (size >>> 16) & 255, (size >>> 8) & 255, size & 255, ...message]
  const out = new Uint8ClampedArray(rgba)
  let changed = 0
  all.forEach((byte, i) => {
    for (let b = 0; b < 8; b += 1) {
      const at = place(i * 8 + b)
      const next = (out[at] & 254) | ((byte >> (7 - b)) & 1)
      if (next !== out[at]) changed += 1
      out[at] = next
    }
  })
  return { rgba: out, changed, used: all.length * 8 }
}

/** The hidden bytes, or null when there is no message (any more). */
export function read(rgba) {
  const byteAt = (i) => {
    let value = 0
    for (let b = 0; b < 8; b += 1) value = (value << 1) | (rgba[place(i * 8 + b)] & 1)
    return value
  }
  if (rgba.length / 4 < 22 || MARKER.some((m, i) => byteAt(i) !== m)) return null
  const size = ((byteAt(4) << 24) | (byteAt(5) << 16) | (byteAt(6) << 8) | byteAt(7)) >>> 0
  if (size > room(rgba.length / 4)) return null
  return Uint8Array.from({ length: size }, (_, i) => byteAt(HEADER + i))
}
