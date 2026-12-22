// The Crypto Lab page: seven sections on one address, /console/crypto/<section>.
import { lazy, Suspense } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import { LoadingState } from '../../../shared/components.jsx'
import { LabShell } from '../parts.jsx'

export const CRYPTO_SECTIONS = [
  { id: 'tour', label: 'Guided tour', glyph: 'play', page: lazy(() => import('./Tour.jsx')) },
  { id: 'ciphers', label: 'Compare ciphers', glyph: 'layers', page: lazy(() => import('./Ciphers.jsx')) },
  { id: 'attacks', label: 'Attacks', glyph: 'bolt', page: lazy(() => import('./Attacks.jsx')) },
  { id: 'files', label: 'Lock a file', glyph: 'lock', page: lazy(() => import('./Files.jsx')) },
  { id: 'passwords', label: 'Passwords', glyph: 'key', page: lazy(() => import('./Passwords.jsx')) },
  { id: 'signatures', label: 'Signatures', glyph: 'check', page: lazy(() => import('./Signatures.jsx')) },
  { id: 'aes', label: 'Inside AES', glyph: 'chip', page: lazy(() => import('./InsideAes.jsx')) },
]
export const CRYPTO_BASE = '/console/crypto'

export default function CryptoPage() {
  const { section = 'tour' } = useParams()
  const found = CRYPTO_SECTIONS.find((s) => s.id === section)
  if (!found) return <Navigate to={CRYPTO_BASE} replace />
  const Section = found.page
  return (
    <LabShell title="Crypto Lab" base={CRYPTO_BASE} sections={CRYPTO_SECTIONS} lead="Follow one message from plain text to a sealed parcel and back, then try to break it. All values are real; keys show only as fingerprints.">
      <Suspense fallback={<LoadingState />}><Section /></Suspense>
    </LabShell>
  )
}
