// Asks the server again and again how the game stands, and counts down between two answers.
import { useCallback, useEffect, useRef, useState } from 'react'
import { waitFor } from './logic.js'

export function useGame(load, { host = false, active = true } = {}) {
  const [view, setView] = useState(null)
  const [error, setError] = useState(null)
  const timer = useRef(0)
  const turn = useRef(0)
  const take = useCallback((next) => { setView(next && { ...next, ends_at: next.ends_in_ms == null ? null : performance.now() + next.ends_in_ms }); setError(null) }, [])
  const ask = useCallback(async () => {
    const mine = turn.current += 1
    window.clearTimeout(timer.current)
    let next = null
    try { next = await load(); if (mine === turn.current) take(next) } catch (reason) { if (mine === turn.current) setError(reason) }
    if (mine === turn.current) timer.current = window.setTimeout(ask, next ? waitFor(next, { host }) : 3000)
  }, [load, take, host])
  useEffect(() => {
    if (!active) return undefined
    ask()
    const back = () => { if (!document.hidden) ask() }
    document.addEventListener('visibilitychange', back)
    return () => { turn.current += 1; window.clearTimeout(timer.current); document.removeEventListener('visibilitychange', back) }
  }, [ask, active])
  /** Uses an answer that came with an action, so the page does not wait for the next question. */
  const show = useCallback((next) => { turn.current += 1; take(next); window.clearTimeout(timer.current); timer.current = window.setTimeout(ask, waitFor(next, { host })) }, [ask, take, host])
  return { view, error, show }
}

/** Whole seconds left, and the share of the time that is left (0 to 1). */
export function useCountdown(view) {
  const [, tick] = useState(0)
  const open = view?.phase === 'vote'
  useEffect(() => {
    if (!open) return undefined
    const timer = window.setInterval(() => tick((n) => n + 1), 200)
    return () => window.clearInterval(timer)
  }, [open])
  if (!open) return { left: 0, share: 0 }
  const ms = Math.max(0, view.ends_at - performance.now())
  return { left: Math.ceil(ms / 1000), share: Math.min(1, ms / (view.seconds * 1000)) }
}
