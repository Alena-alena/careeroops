import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { useLayoutEffect, useRef } from 'react'
import { Link, useNavigationType } from 'react-router'
import { FilterBar } from '@/components/jobs/filter-bar'
import { JobCard } from '@/components/jobs/job-card'
import { PageTitle } from '@/components/page-title'
import { RadarBanner } from '@/components/radar-banner'
import { StableLabel } from '@/components/stable-label'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useFeedFilters } from '@/hooks/use-feed-filters'
import { useRadar } from '@/hooks/use-radar'
import { radarProblem } from '@/lib/radar'
import { BLANK, toApiParams } from '@/lib/feed-filters'
import { fetchFacets, fetchFeed, jobsKey } from '@/lib/jobs'
import { syncedAt } from '@/lib/format'
import { fetchSources, sourcesKey } from '@/lib/sources'
import { BTN, BTN_ON, MAIN_BLEED_X, MAIN_PAD_X } from '@/lib/styles'
import { cn } from '@/lib/utils'

export function FeedPage() {
  const [filters, setFilters] = useFeedFilters()
  const params = toApiParams(filters)
  // The key holds the query string: other filters are another list in the
  // cache, and coming back to these is instant
  const apiKey = params.toString()

  const feed = useInfiniteQuery({
    queryKey: [...jobsKey, 'feed', apiKey],
    queryFn: ({ pageParam }) => fetchFeed(params, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    // While another filter loads, the old cards stay instead of a skeleton
    placeholderData: keepPreviousData,
  })
  const facets = useQuery({
    queryKey: [...jobsKey, 'facets', apiKey],
    queryFn: () => fetchFacets(params),
    placeholderData: keepPreviousData,
  })
  const sources = useQuery({ queryKey: sourcesKey, queryFn: fetchSources })
  const radar = useRadar()
  const watched = sources.data?.filter((s) => !s.paused) ?? []

  const jobs = feed.data?.pages.flatMap((p) => p.items) ?? []
  // No source at all: nothing can ever show up, so the page says how to start
  const noSources = sources.data?.length === 0
  // The prototype's "Radar ran today 07:00 · newest first"
  const run = radar.latest?.run
  // A failed run says so in the subtitle too, not "Radar ran"
  const problem = radarProblem(run, sources.data)
  const order = filters.sort === 'fit' ? 'best fit first' : 'newest first'
  const listRef = useListScroll(feed.isSuccess)

  return (
    // The prototype's .main gap (18px) and .head: title and button aligned at the bottom.
    // As tall as the window less the main area's padding (py-7): the head,
    // the banner and the filters stay, only the list scrolls. On a narrow
    // or short screen the window scrolls, as there is no room to keep them
    <div className="flex h-[calc(100svh-3.5rem)] flex-col gap-[18px] narrow:h-auto [@media(max-height:720px)]:h-auto">
      <div className="flex flex-wrap items-end justify-between gap-3.5">
        <div className="flex min-w-0 flex-col gap-1.5">
          <PageTitle title="Feed" />
          <p className={cn('text-muted-foreground', run?.status === 'failed' && problem && 'font-medium text-bad')}>
            {noSources
              ? 'The radar has nothing to check yet.'
              : run?.status === 'running'
                ? `Radar is checking sources · ${order}`
                : run
                  ? `${run.status === 'failed' && problem ? 'Radar run failed' : 'Radar ran'} ${syncedAt(run.startedAt)} · ${order}`
                  : order[0].toUpperCase() + order.slice(1)}
          </p>
        </div>
        <Button disabled={watched.length === 0 || radar.running} onClick={() => radar.start.mutate()}>
          <StableLabel variants={[<><Loader2 className="animate-spin" aria-hidden />Syncing…</>, 'Sync now']}>
            {radar.running && <Loader2 className="animate-spin" aria-hidden />}
            {radar.running ? 'Syncing…' : 'Sync now'}
          </StableLabel>
        </Button>
      </div>

      {!noSources && <RadarBanner where="feed" />}

      {noSources ? (
        <State title="No jobs yet">
          <p>
            The radar hasn’t found anything because no sources are on it. Add a few company job boards, and the first
            jobs appear after a sync.
          </p>
          <Link to="/sources" className={cn(BTN, BTN_ON, 'no-underline')}>
            Add sources
          </Link>
        </State>
      ) : (
        <>
          <FilterBar filters={filters} onChange={setFilters} facets={facets.data} />
          {/* The list's own scroll, out to the window's edge so the scrollbar
              sits there and not next to the cards */}
          <div
            ref={listRef}
            className={cn(
              '-mt-[18px] min-h-0 flex-1 overflow-y-auto pt-[18px] pb-4 narrow:overflow-visible [@media(max-height:720px)]:overflow-visible',
              MAIN_BLEED_X,
              MAIN_PAD_X,
            )}
          >
          {feed.isPending ? (
            <div className="flex flex-col gap-3.5" aria-label="Loading jobs">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-36 rounded-lg" />
              ))}
            </div>
          ) : feed.isError && jobs.length === 0 ? (
            <State title="Could not load the jobs" tone="bad">
              <p>The API did not answer. Your filters are kept.</p>
              <Button variant="outline" onClick={() => feed.refetch()}>
                Try again
              </Button>
            </State>
          ) : jobs.length === 0 ? (
            <State title="No jobs match these filters">
              <p>
                {facets.data?.all
                  ? `${facets.data.all} jobs are hidden by the filters or the search.`
                  : 'The sources have no open jobs yet. Sync them to look again.'}
              </p>
              {facets.data?.all ? (
                <Button variant="outline" onClick={() => setFilters({ ...BLANK, sort: filters.sort })}>
                  Reset filters
                </Button>
              ) : null}
            </State>
          ) : (
            // Dimmed while new filters load, so stale cards aren't mistaken for the answer
            // The prototype's .stack: 14px between cards
            <div className={cn('flex flex-col gap-3.5', feed.isPlaceholderData && 'opacity-60')}>
              {jobs.map((job) => (
                <JobCard key={job.id} job={job} />
              ))}
              {feed.hasNextPage && (
                <div className="flex justify-center pt-1">
                  <Button variant="outline" disabled={feed.isFetchingNextPage} onClick={() => feed.fetchNextPage()}>
                    <StableLabel variants={[<><Loader2 className="animate-spin" aria-hidden />Show more</>]}>
                      {feed.isFetchingNextPage && <Loader2 className="animate-spin" aria-hidden />}
                      Show more
                    </StableLabel>
                  </Button>
                </div>
              )}
              {feed.isFetchNextPageError && (
                <p role="alert" className="text-center text-sm text-bad">
                  The next jobs did not load. Press Show more to try again.
                </p>
              )}
            </div>
          )}
          </div>
        </>
      )}
    </div>
  )
}

// Where the list was scrolled, kept for Back from a job: the list is its
// own scroll box, which the browser does not restore. A new visit to the
// feed starts at the top.
const SCROLL_KEY = 'feed-scroll'

function useListScroll(loaded: boolean) {
  const ref = useRef<HTMLDivElement>(null)
  const navigation = useNavigationType()
  // Restored once, when the cards are there: after a while on a job page the
  // list loads again, and a scroll set on the skeletons would be lost
  const restored = useRef(false)
  useLayoutEffect(() => {
    const el = ref.current
    if (!loaded || !el || restored.current) return
    restored.current = true
    if (navigation !== 'POP') return
    try {
      const saved = Number(sessionStorage.getItem(SCROLL_KEY))
      if (saved) el.scrollTop = saved
    } catch {
      // Storage blocked: the list starts at the top
    }
  }, [loaded, navigation])
  // Saved on the way out. Keyed on `loaded` so the box is caught even when
  // it first appeared after the page mounted
  useLayoutEffect(() => {
    const el = ref.current
    return () => {
      if (!el) return
      try {
        sessionStorage.setItem(SCROLL_KEY, String(el.scrollTop))
      } catch {
        // As above
      }
    }
  }, [loaded])
  return ref
}

// The prototype's .card.state: a roomy centred message, the title in the heading font
function State({ title, tone, children }: { title: string; tone?: 'bad'; children: React.ReactNode }) {
  return (
    <div
      role={tone === 'bad' ? 'alert' : undefined}
      className="flex flex-col items-center gap-2 rounded-lg border bg-card px-5 py-11 text-center text-muted-foreground [&_p]:max-w-[52ch]"
    >
      <b className={cn('font-heading text-base', tone === 'bad' ? 'text-bad' : 'text-foreground')}>{title}</b>
      {children}
    </div>
  )
}
