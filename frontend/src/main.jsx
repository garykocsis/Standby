import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'

import './index.css'

// `/` is the canonical Standby demonstration. `/?demo=gpu-overflow` is the GPU Overflow replay, which reads
// only the run files the presenter loads and opens no chain connection. Each page is loaded on its own, so
// the replay never evaluates the canonical app's manifest or RPC modules.
const Page =
  new URLSearchParams(window.location.search).get('demo') === 'gpu-overflow'
    ? lazy(() => import('./replay/GpuOverflowReplay.jsx'))
    : lazy(() => import('./App.jsx'))

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Suspense fallback={null}>
      <Page />
    </Suspense>
  </StrictMode>,
)
