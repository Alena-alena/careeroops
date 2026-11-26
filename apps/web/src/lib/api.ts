// An answer from the API that is not 2xx. `message` is the API's own text
// when it sent one (Nest puts it in the body), so the page can show it as is.
export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

// fetch for the API: JSON in, JSON out, errors as ApiError
export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: init.method ?? 'GET',
    headers: init.body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })
  const body: unknown = await res.json().catch(() => null)
  if (!res.ok) {
    // Nest's errors: { statusCode, message, error }; message is a string or,
    // for validation errors, a list
    const message = (body as { message?: unknown } | null)?.message
    const text = Array.isArray(message) ? message.join('; ') : typeof message === 'string' ? message : null
    throw new ApiError(res.status, text ?? `API answered ${res.status}`)
  }
  return body as T
}
