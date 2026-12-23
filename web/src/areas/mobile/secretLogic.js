// The secret photo on the phone: words, limits, and making the photo small enough to send.
export const SIDE = 1400        // pixels of the longer side; also what a small free server can check quickly
export const MAX_BYTES = 200

export const WAYS = [
  ['easy', 'Hide it simply', 'Easy to catch.'],
  ['disguised', 'Hide it in disguise', 'Scattered over the photo. Hard to catch.'],
  ['tough', 'Hide it to survive', 'Still readable after a chat app shrinks the photo. Leaves a pattern.'],
  ['none', 'Hide nothing', 'Will the laptop accuse an innocent photo?'],
]

export const OUTCOMES = {
  caught: ['The laptop caught you', 'It noticed that something is hidden.', false],
  fooled: ['You fooled the laptop', 'All six tests found nothing.', true],
  unsure: ['The laptop is not sure', 'It finds the photo suspicious, but cannot prove it.', true],
  right: ['The laptop was right', 'Nothing was hidden, and it said so.', false],
  false_alarm: ['False alarm', 'The laptop accused an innocent photo.', true],
}

export const bytesOf = (text) => new TextEncoder().encode(text).length

/** Width and height that fit into `side`, never larger than the photo itself. */
export function fitted(width, height, side = SIDE) {
  const factor = Math.min(1, side / Math.max(width, height))
  return [Math.max(1, Math.round(width * factor)), Math.max(1, Math.round(height * factor))]
}

/** The photo drawn again in a smaller size. Drawing it again also drops its place, time and camera data. */
export async function shrink(file) {
  let picture
  try { picture = await createImageBitmap(file, { imageOrientation: 'from-image' }) } catch { throw new Error('This photo cannot be opened. Take a new one, or choose a JPEG or PNG.') }
  const canvas = document.createElement('canvas')
  ;[canvas.width, canvas.height] = fitted(picture.width, picture.height)
  canvas.getContext('2d').drawImage(picture, 0, 0, canvas.width, canvas.height)
  picture.close()
  const blob = await new Promise((done) => { canvas.toBlob(done, 'image/jpeg', 0.9) })
  if (!blob) throw new Error('This photo is too large for this phone. Try another one.')
  return new File([blob], 'photo.jpg', { type: 'image/jpeg' })
}
