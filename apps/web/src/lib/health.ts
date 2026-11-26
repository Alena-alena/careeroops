// Same shape as HealthStatus in apps/api/src/health/health.controller.ts
export type Health = {
  status: 'ok' | 'error'
  api: 'ok'
  db: 'ok' | 'down'
}

export async function fetchHealth({ signal }: { signal: AbortSignal }): Promise<Health> {
  const res = await fetch('/api/health', { signal })
  // 503 is still an answer from the API: it is up, the database is not, and the body says so
  if (!res.ok && res.status !== 503) throw new Error(`API answered ${res.status}`)
  return res.json()
}
