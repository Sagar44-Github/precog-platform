// The Stego Lab page: eight sections on one address, /console/stego/<section>. They work on the same picture.
import { lazy, Suspense } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import { LoadingState } from '../../../shared/components.jsx'
import { LabShell } from '../parts.jsx'
import { BenchProvider, STEGO_BASE } from './bench.jsx'
import './stego.css'

export const STEGO_SECTIONS = [
  { id: 'hide', label: 'Hide', glyph: 'image', page: lazy(() => import('./Hide.jsx')) },
  { id: 'how', label: 'How it works', glyph: 'play', page: lazy(() => import('./How.jsx')) },
  { id: 'reveal', label: 'Read it back', glyph: 'key', page: lazy(() => import('./Reveal.jsx')) },
  { id: 'detect', label: 'Detect', glyph: 'radar', page: lazy(() => import('./Detect.jsx')) },
  { id: 'phone', label: 'From a phone', glyph: 'camera', page: lazy(() => import('./FromPhone.jsx')) },
  { id: 'survive', label: 'Does it survive?', glyph: 'scissors', page: lazy(() => import('./Survive.jsx')) },
  { id: 'sound', label: 'Sound', glyph: 'sound', page: lazy(() => import('./Sound.jsx')) },
  { id: 'numbers', label: 'Measurements', glyph: 'chip', page: lazy(() => import('./Numbers.jsx')) },
]
export { STEGO_BASE }

export default function StegoPage() {
  const { section = 'hide' } = useParams()
  const found = STEGO_SECTIONS.find((s) => s.id === section)
  if (!found) return <Navigate to={STEGO_BASE} replace />
  const Section = found.page
  return (
    <LabShell title="Stego Lab" base={STEGO_BASE} sections={STEGO_SECTIONS} lead="Hide a message or a file inside an ordinary picture or sound, try to find it again, and see what destroys it. Every picture is really changed; nothing is staged.">
      <BenchProvider>
        <Suspense fallback={<LoadingState />}><Section /></Suspense>
      </BenchProvider>
    </LabShell>
  )
}
