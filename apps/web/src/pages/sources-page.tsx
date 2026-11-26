import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { PageTitle } from '@/components/page-title'
import { AddSources } from '@/components/sources/add-sources'
import { SourcesTable } from '@/components/sources/sources-table'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { fetchSources, sourcesKey } from '@/lib/sources'

export function SourcesPage() {
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: sourcesKey,
    queryFn: fetchSources,
    // A sync started elsewhere (another tab, later the schedule) shows as
    // running: poll until it ends so the row turns into its result
    refetchInterval: (query) => (query.state.data?.some((s) => s.lastRun?.status === 'running') ? 3_000 : false),
  })
  const [addOpen, setAddOpen] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  // With no sources, adding is the only thing to do here, so the card opens.
  // It is set in state, not derived: the card stays open (with its results)
  // once the first source is added and the list is no longer empty.
  const empty = data?.length === 0
  if (empty && !addOpen) setAddOpen(true)

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <PageTitle title="Sources" />
          <p className="text-muted-foreground">
            Company job boards the radar reads. Sync one by hand for now; the daily schedule comes later.
          </p>
        </div>
        {!empty && (
          <Button variant={addOpen ? 'outline' : 'default'} aria-expanded={addOpen} onClick={() => setAddOpen(!addOpen)}>
            {addOpen ? 'Close' : '+ Add sources'}
          </Button>
        )}
      </div>

      {addOpen && <AddSources />}

      {notice && (
        <div role="status" className="flex items-center justify-between rounded-lg bg-muted px-4 py-2 text-sm">
          {notice}
          <Button size="xs" variant="ghost" onClick={() => setNotice(null)}>
            Dismiss
          </Button>
        </div>
      )}

      {isPending ? (
        <div className="space-y-3 rounded-xl border bg-card p-4" aria-label="Loading sources">
          {[95, 90, 92, 88].map((w) => (
            <Skeleton key={w} className="h-5" style={{ width: `${w}%` }} />
          ))}
        </div>
      ) : isError ? (
        <div role="alert" className="flex items-center justify-between rounded-xl border bg-card p-4">
          <span className="text-bad">Could not load the sources: the API did not answer.</span>
          <Button variant="outline" onClick={() => refetch()}>
            Try again
          </Button>
        </div>
      ) : empty ? (
        <div className="rounded-xl border bg-card p-6 text-center">
          <b>No sources on the radar</b>
          <p className="text-muted-foreground">
            Add five to ten company job boards you would really apply to.
          </p>
        </div>
      ) : (
        <SourcesTable sources={data} onDeleted={setNotice} />
      )}
    </div>
  )
}
