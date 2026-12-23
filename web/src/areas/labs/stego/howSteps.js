// What "How it works" says at each of its six steps, and which real values it shows. Pure; unit tested.
import { bitsOf, count, percent } from './logic.js'

/** The first letter starts after 64 bits (four marker bytes and the length): pixel 21 of the first row, its green value. */
export const FIRST_PIXEL = 21
export const FIRST_VALUE = 1
const COLOURS = ['Red', 'Green', 'Blue']

/** Colourful places of the sample pictures, for the enlarged piece: [column, row]. */
export const SPOTS = { tower: [278, 332], flower: [347, 248], badge: [224, 185], plan: [116, 150], terrain: [260, 11], city: [323, 257] }

/** The nine numbers of the letter's three pixels, before and after. `row` is a square of exact pixels from the first row. */
export function letterRows(row, code) {
  const bits = bitsOf(code)
  return Array.from({ length: 9 }, (_, i) => {
    const at = (FIRST_PIXEL - row.x) * 3 + i
    return { pixel: FIRST_PIXEL + Math.floor(i / 3), colour: COLOURS[i % 3], before: row.before[at], after: row.after[at], bit: i >= FIRST_VALUE ? bits[i - FIRST_VALUE] : null }
  })
}

export const HOW_STEPS = [
  {
    id: 'pixels', name: 'Pixels', title: 'A picture is a grid of pixels',
    text: 'Zoom in far enough, and every picture turns into small squares. Each square has exactly one colour.',
    why: 'This is a real piece of the picture, enlarged. Nothing is drawn by hand here.',
    facts: ({ item, spot }) => [['Picture', `${item.width} by ${item.height}, ${count(item.width * item.height)} pixels`], ['Enlarged piece', `columns ${spot[0]} to ${spot[0] + 11}, rows ${spot[1]} to ${spot[1] + 7}`]],
  },
  {
    id: 'numbers', name: 'Numbers', title: 'Every pixel is three numbers',
    text: 'A pixel stores how much red, green and blue it has. Each is a number from 0 to 255.',
    why: 'These three pixels come from the first row of the picture. The first letter of the message will go into them.',
    facts: ({ item, rows }) => [...[0, 1, 2].map((p) => [`Pixel ${FIRST_PIXEL + p}`, `red ${rows[p * 3].before}, green ${rows[p * 3 + 1].before}, blue ${rows[p * 3 + 2].before}`]), ['Numbers in the whole picture', count(item.width * item.height * 3)]],
  },
  {
    id: 'bits', name: 'Bits', title: 'Every number is eight bits',
    text: 'A computer writes each number with eight ones and zeros. The first bit counts for 128, the last one only for 1.',
    why: 'Swap the last bit, and the colour changes by one step of 255. No eye can see that.',
    facts: ({ rows }) => [[`${rows[0].before} in bits`, bitsOf(rows[0].before), true], ['With the other last bit', `${bitsOf(rows[0].before ^ 1)} = ${rows[0].before ^ 1}`, true], ['Difference', '1 of 255, or 0.4%']],
  },
  {
    id: 'letter', name: 'Message', title: 'The message is bits too',
    text: 'Every letter has a number, and that number is eight bits as well. So one letter needs eight hiding places.',
    why: 'In front of the message go a short mark and its length, so that the reader knows where it begins and ends.',
    facts: ({ item, letter, code }) => [['First letter', letter], ['Its number', String(code)], ['Its bits', bitsOf(code), true], ['Whole message', `${count(item.secret.bytes)} bytes, ${count(item.secret.bytes * 8)} bits`]],
  },
  {
    id: 'swap', name: 'Swap', title: 'Swap the last bits',
    text: 'Each bit of the letter takes the place of the last bit of one number. Three pixels hold one letter.',
    why: 'About half of the last bits are right by chance already. Only the others have to change.',
    facts: ({ rows }) => [['Bits of this letter', '8'], ['Had to change', String(rows.filter((r) => r.bit !== null && r.before !== r.after).length)]],
  },
  {
    id: 'result', name: 'Result', title: 'The picture looks the same',
    text: 'The pixels go back into the picture. To read the message, someone collects the last bits in the same order.',
    why: 'Nobody sees it, but anyone who knows the order can read it. The three other methods below deal with that.',
    facts: ({ item }) => [['Numbers that changed', `${count(item.quality.changed_values)} of ${count(item.width * item.height * 3)}, ${percent(item.quality.changed_share)}`], ['Largest change', `${item.quality.largest_change} of 255`], ['Signal to noise', item.quality.psnr_db === null ? null : `${item.quality.psnr_db} dB. Above 40 dB nobody sees a difference.`]],
  },
]

/** The four methods in more words, with what each is good and bad at. */
export const WAYS = [
  { id: 'row', text: 'Fills one number after the other, starting at the top left. It is fast and holds the most.', but: 'Anyone who reads the last bits in order finds the message.' },
  { id: 'scatter', text: 'The password is turned into a secret order of all numbers in the picture. The message is encrypted and follows that order.', but: 'The statistics of the picture still change a little, and that can be measured.' },
  { id: 'gentle', text: 'Uses the same secret order. But a wrong number goes up or down by 1 at random, instead of only swapping its last bit.', but: 'It is still gone after saving as JPEG.' },
  { id: 'robust', text: 'Works on blocks of 8 by 8 pixels, as JPEG does, and nudges the soft waves of brightness that JPEG keeps. The message repeats across the picture, and a repair code fixes wrong bits.', but: 'It holds little and changes the whole picture, so it can be noticed.' },
]
