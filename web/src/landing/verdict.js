/** One honest sentence about Precog against the simple rules, from the numbers and their standard errors. */
export function verdict({ top1, ruleBased }) {
  const lead = Math.round((top1.value - ruleBased.value) * 1000) / 10
  const error = Math.hypot(top1.standardError, ruleBased.standardError) * 100
  if (lead <= 0) return 'Precog is not better than simple rules here.'
  const by = `${lead} point${lead === 1 ? '' : 's'}`
  return lead > 2 * error
    ? `Precog beats the simple rules by ${by}, more than twice the possible error.`
    : `Precog is ${by} ahead of simple rules. That is less than the possible error, so we do not call it better.`
}
