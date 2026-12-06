export interface ApiResult<T> { ok: boolean; status: number; data: T | null }

/** Never throws. Callers check ok/status (404/501 => feature unavailable). */
export async function api<T = unknown>(path: string, body?: unknown, method?: string): Promise<ApiResult<T>> {
  try {
    const res = await fetch(path, {
      method: method ?? (body === undefined ? 'GET' : 'POST'),
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    let data: T | null = null
    try { data = await res.json() } catch { /* empty body */ }
    return { ok: res.ok, status: res.status, data }
  } catch {
    return { ok: false, status: 0, data: null }
  }
}
export const unavailable = (r: ApiResult<unknown>) => r.status === 404 || r.status === 501 || r.status === 405
