// Which rows of a long list are on screen, plus a few above and below.
export function virtualWindow(itemCount, scrollTop, rowHeight, viewportHeight, overscan = 5) {
  if (![itemCount, rowHeight, viewportHeight].every(Number.isFinite) || itemCount < 0 || rowHeight <= 0 || viewportHeight < 0) {
    return { start: 0, end: 0, offset: 0, totalHeight: 0 }
  }
  const maxScroll = Math.max(0, itemCount * rowHeight - viewportHeight)
  const safeScroll = Math.max(0, Math.min(Number(scrollTop) || 0, maxScroll))
  const visible = Math.ceil(viewportHeight / rowHeight)
  const start = Math.max(0, Math.floor(safeScroll / rowHeight) - Math.max(0, overscan))
  const end = Math.min(itemCount, start + visible + Math.max(0, overscan) * 2)
  return { start, end, offset: start * rowHeight, totalHeight: itemCount * rowHeight }
}
