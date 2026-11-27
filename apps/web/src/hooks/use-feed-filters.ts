import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useSearchParams } from 'react-router'
import { fromSearch, rememberedFilters, rememberFilters, toSearch, type FeedFilters } from '@/lib/feed-filters'

// The feed's filters live in the URL; localStorage only remembers the last
// ones. Opening /feed with no query (from the sidebar) restores them; a link
// with a query wins, so a shared or bookmarked URL shows what it says.
export function useFeedFilters(): [FeedFilters, (next: FeedFilters) => void] {
  const [params, setParams] = useSearchParams()
  // The URL /feed was opened with, before any restoring
  const arrival = useRef(params.toString())

  useEffect(() => {
    if (arrival.current) return
    const saved = rememberedFilters()
    // replace: restoring is not a step the Back button should undo
    if (saved) setParams(new URLSearchParams(saved), { replace: true })
    // Only on arrival: clearing every filter later must not bring them back
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Whatever the URL holds is what to remember: a click on a filter, Reset
  // all, and also the Back button. Skipped while the arrival is still an
  // empty URL waiting to be restored, or that empty URL would overwrite the
  // saved filters first.
  const search = params.toString()
  useEffect(() => {
    if (!search && !arrival.current && rememberedFilters()) {
      arrival.current = 'restored'
      return
    }
    arrival.current = arrival.current || 'restored'
    rememberFilters(search)
  }, [search])

  const filters = useMemo(() => fromSearch(params), [params])

  const setFilters = useCallback(
    (next: FeedFilters) => {
      // Each filter change is a history entry: Back undoes it. Typing in the
      // search box is debounced, so it adds one entry, not one per key.
      setParams(toSearch(next))
    },
    [setParams],
  )

  return [filters, setFilters]
}
