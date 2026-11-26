import { useSyncExternalStore } from 'react'

const MOBILE_BREAKPOINT = 768
const query = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`)

function subscribe(onChange: () => void) {
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

// useSyncExternalStore reads the media query during render, so the first render
// already has the right answer: no effect, no second render, no flash
export function useIsMobile(): boolean {
  return useSyncExternalStore(subscribe, () => query.matches)
}
