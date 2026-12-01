import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, RotateCw, Trash2 } from 'lucide-react'
import { Link } from 'react-router'
import { IconTip } from '@/components/icon-tip'
import { InfoTip } from '@/components/info-tip'
import { Badge } from '@/components/ui/badge'
import { ApiError } from '@/lib/api'
import { addSource, deleteMiss, fetchMisses, missesKey, PROVIDER_NAME, sourcesKey, type SourceMiss } from '@/lib/sources'
import { CARD, ICON_BTN, SEG, SEG_ITEM, SEG_ON } from '@/lib/styles'
import { cn } from '@/lib/utils'

const when = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' })

// Why a line couldn't be added, in a few words
function reason(m: SourceMiss): [label: string, tone: 'bad' | 'warn', detail: string] {
  switch (m.status) {
    case 'not_found':
      return ['Not found', 'bad', `${m.provider ? PROVIDER_NAME[m.provider] : 'The system'} has no board “${m.boardId}”`]
    case 'unavailable':
      return ['No answer', 'warn', 'The board didn’t answer when it was checked']
    case 'aggregator':
      return ['Job site not supported', 'warn', `${m.detail ?? 'This job site'} is on your wishlist`]
    case 'unsupported':
      return m.provider
        ? ['Not supported', 'warn', `${PROVIDER_NAME[m.provider]} boards are not supported yet`]
        : ['No board found', 'warn', 'No board link, and none found under this name or on its site']
  }
}

type Show = 'all' | 'covered'

// Lines a check couldn't add, kept across checks: why, how often, and the
// open jobs of that company a job-site search already brings in, so I can
// tell what I'd miss from what I get anyway
export function MissesCard() {
  const queryClient = useQueryClient()
  const misses = useQuery({ queryKey: missesKey, queryFn: fetchMisses })
  const [show, setShow] = useState<Show>('all')
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: missesKey })
    void queryClient.invalidateQueries({ queryKey: sourcesKey })
  }
  // Try again adds it when its board is found now; otherwise the row stays
  // with the new reason
  const retry = useMutation({ mutationFn: (m: SourceMiss) => addSource(m.input), onSettled: refresh })
  const remove = useMutation({ mutationFn: (m: SourceMiss) => deleteMiss(m.id), onSettled: refresh })

  const list = misses.data ?? []
  if (!list.length) return null
  const covered = list.filter((m) => m.viaSearches > 0)
  const shown = show === 'covered' ? covered : list

  return (
    <section className={cn(CARD, 'gap-3')} aria-labelledby="misses-title">
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <h2 id="misses-title" className="text-[17px]">
            Couldn’t add
          </h2>
          <InfoTip label="About lines that couldn’t be added">
            Every line a check couldn’t turn into a source, kept here: a link with no board behind it, a name whose board
            wasn’t found, a board that didn’t answer, or a job site CareerOops can’t read yet. “Via job-site searches”
            counts the open jobs of a company by that name your Himalayas searches already bring in. Try again checks
            the line again and adds it if its board is found now.
          </InfoTip>
        </div>
        <p className="text-sm text-muted-foreground">
          {list.length} {list.length === 1 ? 'line' : 'lines'} from your checks
          {covered.length > 0 && `, ${covered.length} of them already in your feed through a job-site search`}.
        </p>
      </div>

      {covered.length > 0 && (
        <div className={cn(SEG, 'self-start')} role="group" aria-label="Show lines">
          {(
            [
              ['all', 'All', list.length],
              ['covered', 'Via job-site searches', covered.length],
            ] as const
          ).map(([key, label, n]) => (
            <button
              key={key}
              type="button"
              aria-pressed={show === key}
              className={cn(SEG_ITEM, show === key && SEG_ON)}
              onClick={() => setShow(key)}
            >
              {label} <span className="text-faint tabular-nums">{n}</span>
            </button>
          ))}
        </div>
      )}

      <ul className="relative flex max-h-[360px] flex-col divide-y overflow-y-auto overscroll-contain rounded-lg border">
        {shown.map((m) => {
          const [label, tone, detail] = reason(m)
          const busy = (retry.isPending && retry.variables?.id === m.id) || (remove.isPending && remove.variables?.id === m.id)
          const failed = retry.isError && retry.variables?.id === m.id ? retry.error : null
          return (
            <li key={m.id} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-3">
              <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-0.5">
                <span className="truncate font-mono text-[13px]" title={m.input}>
                  {m.input}
                </span>
                <span className="text-[12.5px] text-faint">
                  {detail} · checked {m.times === 1 ? 'once' : `${m.times} times`}, last {when.format(new Date(m.lastCheckedAt))}
                </span>
                {failed && (
                  <span role="alert" className="text-[12.5px] text-bad">
                    {failed instanceof ApiError ? failed.message : 'Could not reach the API'}
                  </span>
                )}
              </div>
              <Badge variant={tone}>{label}</Badge>
              {m.viaSearches > 0 && (
                <Link
                  to={`/feed?q=${encodeURIComponent(m.viaName ?? m.input)}`}
                  className="text-[12.5px] whitespace-nowrap text-ok"
                >
                  {m.viaSearches} {m.viaSearches === 1 ? 'job' : 'jobs'} via job-site searches →
                </Link>
              )}
              <div className="ml-auto flex shrink-0 gap-1">
                <IconTip label="Try again: add it if its board is found now">
                  <button
                    type="button"
                    className={cn(ICON_BTN, 'disabled:opacity-40')}
                    disabled={busy}
                    onClick={() => retry.mutate(m)}
                    aria-label={`Try ${m.input} again`}
                  >
                    {busy && retry.isPending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <RotateCw className="size-4" aria-hidden />}
                  </button>
                </IconTip>
                <IconTip label="Remove from this list">
                  <button
                    type="button"
                    className={cn(ICON_BTN, 'hover:text-bad')}
                    disabled={busy}
                    onClick={() => remove.mutate(m)}
                    aria-label={`Remove ${m.input} from the list`}
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </button>
                </IconTip>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
