export function capabilityLabel(value) {
  if (value === 'native') return 'Included in source pack'
  if (value === 'derived') return 'Derived for this simulation'
  return 'Not provided'
}

export function isSwitchable(workspace) {
  return Boolean(workspace && workspace.status !== 'unavailable')
}

/** Router paths are relative to BrowserRouter's /app basename. */
export function workspaceDetailPath(workspaceId) {
  return `/forecasts/data/${encodeURIComponent(workspaceId)}`
}
