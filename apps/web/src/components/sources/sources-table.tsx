import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ApiError } from '@/lib/api'
import { deleteSource, PROVIDER_NAME, setPaused, sourcesKey, syncSource, type Run, type Source } from '@/lib/sources'

const when = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

const errorText = (err: unknown) => (err instanceof ApiError ? err.message : 'Could not reach the API')

function LastRun({ run, syncing }: { run: Run | null; syncing: boolean }) {
  if (syncing || run?.status === 'running') {
    return (
      <Badge variant="secondary">
        <Loader2 className="animate-spin" aria-hidden /> Syncing
      </Badge>
    )
  }
  if (!run) return <span className="text-faint">Never synced</span>
  const at = when.format(new Date(run.startedAt))
  if (run.status === 'failed') {
    return (
      <>
        <Badge variant="bad">Failed · {at}</Badge>
        <div className="text-xs text-faint">{run.error}</div>
      </>
    )
  }
  const changes = [
    run.newCount && `${run.newCount} new`,
    run.updatedCount && `${run.updatedCount} updated`,
    run.closedCount && `${run.closedCount} closed`,
  ].filter(Boolean)
  return (
    <>
      <span>{at}</span>
      <div className="text-xs text-faint">{changes.length ? changes.join(' · ') : 'No changes'}</div>
    </>
  )
}

function SourceRow({ source, onDeleted }: { source: Source; onDeleted: (message: string) => void }) {
  const queryClient = useQueryClient()
  const [confirming, setConfirming] = useState(false)
  const name = source.company.name
  const refresh = () => queryClient.invalidateQueries({ queryKey: sourcesKey })

  // The PATCH answers with the updated source: put it in the cache, no refetch
  const pause = useMutation({
    mutationFn: (paused: boolean) => setPaused(source.id, paused),
    onSuccess: (updated) =>
      queryClient.setQueryData<Source[]>(sourcesKey, (list) => list?.map((s) => (s.id === updated.id ? updated : s))),
  })
  // A failed sync is recorded as a run too, so refresh either way: the row
  // then shows the new last run, failed or not
  const sync = useMutation({ mutationFn: () => syncSource(source.id), onSettled: refresh })
  const remove = useMutation({
    mutationFn: () => deleteSource(source.id),
    onSuccess: ({ deletedJobs, keptJobs }) => {
      onDeleted(
        `Deleted ${name}: ${deletedJobs} ${deletedJobs === 1 ? 'job' : 'jobs'} removed` +
          (keptJobs ? `, ${keptJobs} you marked or noted kept in the feed.` : '.'),
      )
      return refresh()
    },
    // A 404 means another tab deleted it: refresh so the row goes away
    onError: refresh,
  })
  // Only the latest action's error is shown: an old 409 from Sync must not
  // linger under the buttons after a pause that worked
  const [last, setLast] = useState<'pause' | 'sync' | 'remove' | null>(null)

  const error = last ? { pause, sync, remove }[last].error : null

  return (
    <>
      <TableRow>
        <TableCell className="font-medium">{name}</TableCell>
        <TableCell className="text-muted-foreground">{PROVIDER_NAME[source.provider]}</TableCell>
        <TableCell className="font-mono text-xs text-muted-foreground">{source.boardId}</TableCell>
        <TableCell className="text-right tabular-nums">{source.openJobs}</TableCell>
        <TableCell className="whitespace-normal">
          {source.paused ? (
            <>
              <Badge variant="secondary">Paused</Badge>
              <div className="text-xs text-faint">
                {source.lastRun ? `last synced ${when.format(new Date(source.lastRun.startedAt))}` : 'never synced'}
              </div>
            </>
          ) : (
            <LastRun run={source.lastRun} syncing={sync.isPending} />
          )}
        </TableCell>
        <TableCell>
          <label className="flex items-center gap-2 text-sm">
            <Switch
              checked={!source.paused}
              disabled={pause.isPending}
              onCheckedChange={(on) => {
                setLast('pause')
                pause.mutate(!on)
              }}
              aria-label={`Watch ${name}`}
            />
            {source.paused ? 'Paused' : 'On'}
          </label>
        </TableCell>
        <TableCell>
          <div className="flex gap-1.5">
            <Button
              size="sm"
              variant="outline"
              disabled={source.paused || sync.isPending || source.lastRun?.status === 'running'}
              onClick={() => {
                setLast('sync')
                sync.mutate()
              }}
              aria-label={`Sync ${name} now`}
            >
              {sync.isPending ? 'Syncing…' : 'Sync'}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirming(true)} aria-label={`Delete ${name}`}>
              Delete
            </Button>
          </div>
          {error && (
            <div role="alert" className="mt-1 max-w-[220px] text-xs whitespace-normal text-bad">
              {errorText(error)}
            </div>
          )}
        </TableCell>
      </TableRow>
      {confirming && (
        <TableRow className="bg-bad-bg hover:bg-bad-bg">
          <TableCell colSpan={7} className="whitespace-normal">
            <div className="flex items-center justify-between gap-4">
              <span className="text-sm">
                <b>Delete {name}?</b> The radar stops checking it and its jobs leave the feed, except the ones you
                marked or wrote notes on. This can’t be undone; to stop checking without losing jobs, pause it instead.
              </span>
              <span className="flex shrink-0 gap-1.5">
                {/* Focus lands on the safe choice, so a keyboard user hears the question */}
                <Button
                  size="sm"
                  variant="outline"
                  autoFocus
                  onClick={() => setConfirming(false)}
                  disabled={remove.isPending}
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  className="bg-bad text-white hover:bg-bad/85"
                  onClick={() => {
                    setLast('remove')
                    remove.mutate()
                  }}
                  disabled={remove.isPending}
                >
                  {remove.isPending && <Loader2 className="animate-spin" aria-hidden />}
                  Delete source
                </Button>
              </span>
            </div>
          </TableCell>
        </TableRow>
      )}
    </>
  )
}

export function SourcesTable({ sources, onDeleted }: { sources: Source[]; onDeleted: (message: string) => void }) {
  return (
    <div className="rounded-xl border bg-card">
      {/* Fits the content area at the app's 1024px viewport with the sidebar open */}
      <Table className="min-w-[680px]">
        <TableHeader>
          <TableRow>
            <TableHead>Source</TableHead>
            <TableHead>System</TableHead>
            <TableHead>Board ID</TableHead>
            <TableHead className="text-right">Open jobs</TableHead>
            <TableHead>Last sync</TableHead>
            <TableHead title="Paused: the radar skips the source, and its jobs stay in the feed as they were">
              Watching
            </TableHead>
            <TableHead>
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {sources.map((source) => (
            <SourceRow key={source.id} source={source} onDeleted={onDeleted} />
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
