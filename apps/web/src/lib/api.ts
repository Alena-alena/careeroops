// An answer from the API that is not 2xx, in the API's error shape
// { code, message, requestId } (apps/api/src/common/api-exception.filter.ts).
// `message` is the API's own text, so pages can show it as is; `code` is for
// branching; `requestId` is what to quote when reporting a failure.
export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly requestId: string | undefined

  constructor(status: number, body: { code?: unknown; message?: unknown; requestId?: unknown } | null) {
    super(typeof body?.message === 'string' ? body.message : `API answered ${status}`)
    this.status = status
    this.code = typeof body?.code === 'string' ? body.code : `http_${status}`
    this.requestId = typeof body?.requestId === 'string' ? body.requestId : undefined
  }
}

// fetch for the API: JSON in (or FormData, for a file), JSON out, errors as
// ApiError
export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const form = init.body instanceof FormData
  const res = await fetch(`/api${path}`, {
    method: init.method ?? 'GET',
    // FormData sets its own multipart type, with the boundary
    headers: init.body === undefined || form ? undefined : { 'Content-Type': 'application/json' },
    body: init.body === undefined ? undefined : form ? (init.body as FormData) : JSON.stringify(init.body),
  })
  // 204 and a proxy error page have no JSON: then the body is null and the
  // status speaks
  const body: unknown = await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(res.status, body as ConstructorParameters<typeof ApiError>[1])
  return body as T
}
