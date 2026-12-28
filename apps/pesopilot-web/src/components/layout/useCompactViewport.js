import { useSyncExternalStore } from 'react'

const query = '(max-width: 1023px)'
const getSnapshot = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.(query).matches)
function subscribe(notify) {
  const media = typeof window !== 'undefined' ? window.matchMedia?.(query) : null
  media?.addEventListener('change', notify)
  return () => media?.removeEventListener('change', notify)
}

export function useCompactViewport() {
  return useSyncExternalStore(subscribe, getSnapshot, () => false)
}
