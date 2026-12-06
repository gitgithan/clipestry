export interface ApiResult<T> { ok: boolean; status: number; data: T | null }

/** Never throws. Callers check ok/status (404/501 => feature unavailable). */
/** A random id this browser makes for itself once (never derived from the user, the address or the device). The server only keeps a salted hash of it. */
function clientId(): string {
  try {
    let id = localStorage.getItem('clipestry-client')
    if (!id) { id = crypto.randomUUID(); localStorage.setItem('clipestry-client', id) }
    return id
  } catch { return '' }
}

/** Headers every call carries: the browser's own id, and the developer token when this browser was opened once with /#dev=<token>. */
export function identityHeaders(): Record<string, string> {
  const h: Record<string, string> = {}
  const id = clientId(); if (id) h['X-Client-Id'] = id
  try { const t = localStorage.getItem('clipestry-dev'); if (t) h['X-Dev-Token'] = t } catch { /* storage blocked */ }
  return h
}

/** Opened with /#dev=<token>: keep the token in this browser and take it out of the address bar. */
export function captureDeveloperToken(): void {
  const m = /[#&]dev=([^&]+)/.exec(location.hash)
  if (!m) return
  try { localStorage.setItem('clipestry-dev', decodeURIComponent(m[1])) } catch { /* storage blocked */ }
  history.replaceState(null, '', location.pathname + location.search)
}
export const isDeveloper = () => { try { return !!localStorage.getItem('clipestry-dev') } catch { return false } }

export async function api<T = unknown>(path: string, body?: unknown, method?: string): Promise<ApiResult<T>> {
  try {
    const res = await fetch(path, {
      method: method ?? (body === undefined ? 'GET' : 'POST'),
      headers: { ...identityHeaders(), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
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
