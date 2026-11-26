import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { ApiError } from '@/lib/api'
import { addSource, BATCH_MAX, checkLinks, PROVIDER_NAME, sourcesKey, type BatchItem } from '@/lib/sources'

type Tone = 'ok' | 'warn' | 'bad' | 'secondary'

// Badge and explanation for one checked line
function describe(item: BatchItem): [label: string, tone: Tone, detail: string] {
  switch (item.status) {
    case 'found':
      return ['Ready to add', 'ok', `${item.companyName} · ${item.jobCount} open jobs`]
    case 'duplicate':
      return ['Already on the radar', 'secondary', 'This board is already a source']
    case 'repeat':
      return ['Repeated in the list', 'secondary', `Same board as line ${item.sameAs + 1}; checked once`]
    case 'not_found':
      return [
        'Not found',
        'bad',
        `${PROVIDER_NAME[item.provider]} answered 404 for “${item.boardId}”. Check the spelling; the company may have moved to another system`,
      ]
    case 'unavailable':
      return ['No answer', 'warn', 'The job board did not answer. Check again in a minute']
    case 'unsupported':
      return [
        'Not supported',
        'warn',
        item.provider
          ? `${PROVIDER_NAME[item.provider]} boards are not supported yet`
          : 'Not a Greenhouse board link. Open any job on the company’s careers page: the job board link it leads to usually works',
      ]
  }
}

const SUMMARY: [BatchItem['status'], string][] = [
  ['found', 'ready to add'],
  ['duplicate', 'already on the radar'],
  ['repeat', 'repeated in the list'],
  ['unsupported', 'not supported'],
  ['not_found', 'not found'],
  ['unavailable', 'no answer'],
]

const toLines = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)

// The API checks 5 links at a time, about a second each
function estimate(n: number): string {
  if (n === 0) return 'Paste at least one link.'
  if (n > BATCH_MAX) return `${n} links: the limit is ${BATCH_MAX} at a time. Split the list and check the rest after.`
  return `${n} ${n === 1 ? 'link' : 'links'} · about ${Math.max(2, Math.ceil(n / 5))} s to check`
}

// What happened to a ticked row when Add ran: added, or the API's reason
type Outcome = { ok: true } | { ok: false; message: string }

export function AddSources() {
  const queryClient = useQueryClient()
  const [text, setText] = useState('')
  // The lines the results belong to: changing a link hides stale results
  // (blank lines and spaces around links don't count as a change)
  const [checked, setChecked] = useState<{ key: string; items: BatchItem[] } | null>(null)
  // Ticked rows by line index; found rows start ticked
  const [selected, setSelected] = useState<Record<number, boolean>>({})
  const [outcomes, setOutcomes] = useState<Record<number, Outcome>>({})

  const lines = toLines(text)
  const results = checked?.key === lines.join('\n') ? checked.items : null

  const check = useMutation({
    mutationFn: checkLinks,
    onSuccess: (items, links) => {
      setChecked({ key: links.join('\n'), items })
      setSelected(Object.fromEntries(items.flatMap((item, i) => (item.status === 'found' ? [[i, true]] : []))))
      setOutcomes({})
    },
  })

  const chosen = results ? results.flatMap((_, i) => (selected[i] && !outcomes[i]?.ok ? [i] : [])) : []

  // One request per source, one after another: at most 50, and each add
  // checks its board again on the server, so a burst would hit the board
  // as hard as the check did
  const add = useMutation({
    mutationFn: async (indices: number[]) => {
      for (const i of indices) {
        try {
          await addSource(results![i].link)
          setOutcomes((prev) => ({ ...prev, [i]: { ok: true } }))
        } catch (err) {
          const message = err instanceof ApiError ? err.message : 'Could not reach the API'
          setOutcomes((prev) => ({ ...prev, [i]: { ok: false, message } }))
        }
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: sourcesKey }),
  })

  const busy = check.isPending || add.isPending
  const added = Object.values(outcomes).filter((o) => o.ok).length
  const count = (status: BatchItem['status']) => results?.filter((r) => r.status === status).length ?? 0

  return (
    <section className="space-y-3 rounded-xl border bg-card p-4">
      <h2 className="text-lg font-semibold">Add sources</h2>
      <label htmlFor="links" className="block text-sm font-medium">
        Paste one link or a whole list, one per line
      </label>
      <Textarea
        id="links"
        rows={6}
        value={text}
        onChange={(e) => setText(e.target.value)}
        disabled={busy}
        aria-describedby="links-estimate"
        placeholder={'https://job-boards.greenhouse.io/netlify\nhttps://boards.greenhouse.io/stripe'}
        className="font-mono text-[13px]"
      />
      <div className="flex items-center justify-between gap-4">
        <span
          id="links-estimate"
          aria-live="polite"
          className={lines.length > BATCH_MAX ? 'text-sm text-bad' : 'text-sm text-muted-foreground'}
        >
          {estimate(lines.length)}
        </span>
        <Button
          variant={results ? 'outline' : 'default'}
          disabled={busy || lines.length === 0 || lines.length > BATCH_MAX}
          onClick={() => check.mutate(lines)}
        >
          {check.isPending && <Loader2 className="animate-spin" aria-hidden />}
          {check.isPending ? 'Checking…' : results ? 'Check again' : 'Check'}
        </Button>
      </div>
      <p className="text-xs text-faint">
        Greenhouse links for now; Lever and Ashby come later. Nothing is saved until you tick rows and press Add.
      </p>
      {check.isError && (
        <p role="alert" className="text-sm text-bad">
          {check.error instanceof ApiError ? check.error.message : 'Could not reach the API'}
        </p>
      )}

      {results && (
        <>
          <Table className="min-w-[720px]">
            <TableHeader>
              <TableRow>
                <TableHead className="w-8">
                  <span className="sr-only">Add</span>
                </TableHead>
                <TableHead>Link</TableHead>
                <TableHead>Result</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {results.map((item, i) => {
                const [label, tone, detail] = describe(item)
                const outcome = outcomes[i]
                return (
                  <TableRow key={i}>
                    <TableCell>
                      {item.status === 'found' && (
                        <Checkbox
                          checked={!!selected[i]}
                          disabled={busy || outcome?.ok}
                          onCheckedChange={(on) => setSelected((prev) => ({ ...prev, [i]: on === true }))}
                          aria-label={`Add ${item.companyName}`}
                        />
                      )}
                    </TableCell>
                    <TableCell className="max-w-[340px] font-mono text-xs break-all whitespace-normal">
                      {item.link}
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      {outcome ? (
                        <>
                          <Badge variant={outcome.ok ? 'ok' : 'bad'}>{outcome.ok ? 'Added' : 'Not added'}</Badge>
                          {!outcome.ok && <div className="text-xs text-faint">{outcome.message}</div>}
                        </>
                      ) : (
                        <>
                          <Badge variant={tone}>{label}</Badge>
                          <div className="text-xs text-faint">{detail}</div>
                        </>
                      )}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
          <div className="flex items-center justify-between gap-4">
            <span className="text-sm text-muted-foreground">
              {SUMMARY.filter(([status]) => count(status) > 0)
                .map(([status, words]) => `${count(status)} ${words}`)
                .join(' · ')}
              {added > 0 && `. Added ${added}.`}
            </span>
            <Button disabled={busy || chosen.length === 0} onClick={() => add.mutate(chosen)}>
              {add.isPending && <Loader2 className="animate-spin" aria-hidden />}
              {chosen.length === 0 && added > 0
                ? 'Added'
                : `Add ${chosen.length} ${chosen.length === 1 ? 'source' : 'sources'}`}
            </Button>
          </div>
        </>
      )}
    </section>
  )
}
