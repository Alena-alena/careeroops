import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { Link } from 'react-router'
import { FilterBar } from '@/components/jobs/filter-bar'
import { JobCard } from '@/components/jobs/job-card'
import { PageTitle } from '@/components/page-title'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useFeedFilters } from '@/hooks/use-feed-filters'
import { useSyncAll } from '@/hooks/use-sync-all'
import { BLANK, toApiParams } from '@/lib/feed-filters'
import { fetchFacets, fetchFeed, jobsKey } from '@/lib/jobs'
import { daysAgo, formatDate } from '@/lib/format'
import { fetchSources, sourcesKey } from '@/lib/sources'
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
  const { syncAll } = useSyncAll()
  const watched = sources.data?.filter((s) => !s.paused) ?? []

  const jobs = feed.data?.pages.flatMap((p) => p.items) ?? []
  // No source at all: nothing can ever show up, so the page says how to start
  const noSources = sources.data?.length === 0
  // The prototype's "Radar ran today 07:00 · newest first": the newest
  // successful sync of any source
  const lastSync = sources.data
    ?.map((s) => s.lastRun)
    .filter((run) => run?.status === 'succeeded')
    .map((run) => run!.startedAt)
    .sort()
    .at(-1)

  return (
    // The prototype's .main gap (18px) and .head: title and button aligned at the bottom
    <div className="flex flex-col gap-[18px]">
      <div className="flex flex-wrap items-end justify-between gap-3.5">
        <div className="flex min-w-0 flex-col gap-1.5">
          <PageTitle title="Feed" />
          <p className="text-muted-foreground">
            {noSources
              ? 'The radar has nothing to check yet.'
              : lastSync
                ? `Radar ran ${syncedAt(lastSync)} · newest first`
                : 'Newest first'}
          </p>
        </div>
        <Button
          disabled={watched.length === 0 || syncAll.isPending}
          onClick={() => syncAll.mutate(watched.map((s) => s.id))}
        >
          {syncAll.isPending && <Loader2 className="animate-spin" aria-hidden />}
          {syncAll.isPending ? 'Syncing…' : 'Sync now'}
        </Button>
      </div>

      {noSources ? (
        <State title="No jobs yet">
          <p>
            The radar hasn’t found anything because no sources are on it. Add a few company job boards, and the first
            jobs appear after a sync.
          </p>
          <Link
            to="/sources"
            className="rounded-[9px] bg-primary px-3.5 py-[7px] text-[13.5px] text-primary-foreground no-underline"
          >
            Add sources
          </Link>
        </State>
      ) : (
        <>
          <FilterBar filters={filters} onChange={setFilters} facets={facets.data} />
          {feed.isPending ? (
            <div className="flex flex-col gap-3.5" aria-label="Loading jobs">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-36 rounded-xl" />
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
                <Button variant="outline" onClick={() => setFilters(BLANK)}>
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
                    {feed.isFetchingNextPage && <Loader2 className="animate-spin" aria-hidden />}
                    Show more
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
        </>
      )}
    </div>
  )
}

// The prototype's .card.state: a roomy centred message, the title in the heading font
function State({ title, tone, children }: { title: string; tone?: 'bad'; children: React.ReactNode }) {
  return (
    <div
      role={tone === 'bad' ? 'alert' : undefined}
      className="flex flex-col items-center gap-2 rounded-xl border bg-card px-5 py-11 text-center text-muted-foreground [&_p]:max-w-[52ch]"
    >
      <b className={cn('font-heading text-base', tone === 'bad' ? 'text-bad' : 'text-foreground')}>{title}</b>
      {children}
    </div>
  )
}

const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' })

// "today 07:00", "yesterday 07:00", "24 Nov 07:00"
function syncedAt(iso: string): string {
  const day = daysAgo(iso)
  return `${day === 'today' || day === 'yesterday' ? day : formatDate(iso)} ${time.format(new Date(iso))}`
}
