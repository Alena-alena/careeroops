// Same shape as HealthStatus in apps/api/src/health/health.controller.ts
export type Health = {
  status: 'ok' | 'error'
  api: 'ok'
  db: 'ok' | 'down'
}

// The API bounds its own DB check at 2 s, so a longer wait means the API itself hangs
const TIMEOUT_MS = 5_000

export async function fetchHealth({ signal }: { signal: AbortSignal }): Promise<Health> {
  const res = await fetch('/api/health', {
    signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
  })
  // 503 is still an answer from the API: it is up, the database is not, and the body says so
  if (!res.ok && res.status !== 503) throw new Error(`API answered ${res.status}`)

  const body: Partial<Health> = await res.json()
  // A proxy or gateway can answer 503 too; only the API's own body counts
  if (body.db !== 'ok' && body.db !== 'down') throw new Error('Not a health answer')
  return body as Health
}
