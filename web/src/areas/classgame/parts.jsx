// Pieces that the big screen and the phones share.
import { EASE } from './logic.js'

/** Value as five marks and in words, so it does not depend on counting. */
export function About({ option }) {
  return (
    <span className="cg-about">
      <span className="cg-value"><i aria-hidden="true">{[1, 2, 3, 4, 5].map((n) => <u key={n} data-on={n <= option.value || undefined} />)}</i>Value {option.value} of 5</span>
      <span>{EASE[option.ease]}</span>
    </span>
  )
}

export function Clock({ left, share }) {
  return <div className="cg-clock" role="timer" aria-label={`${left} seconds left`}><b>{left}</b><i aria-hidden="true"><u style={{ inlineSize: `${share * 100}%` }} /></i></div>
}
