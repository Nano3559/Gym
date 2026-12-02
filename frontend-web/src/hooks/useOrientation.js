import { useSyncExternalStore } from 'react'









const PORTRAIT_QUERY = '(orientation: portrait)'

function subscribe(onChange) {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {}
  const query = window.matchMedia(PORTRAIT_QUERY)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

function getSnapshot() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia(PORTRAIT_QUERY).matches
}

export default function useOrientation() {
  const isPortrait = useSyncExternalStore(subscribe, getSnapshot, () => false)
  return {
    orientation: isPortrait ? 'portrait' : 'landscape',
    isPortrait,
    isLandscape: !isPortrait,
  }
}

export { useOrientation }
