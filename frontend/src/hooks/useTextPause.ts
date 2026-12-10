import { useCallback, useEffect, useRef, useState } from 'react'

/** The server's per-address limit on the text features (Find talks, Suggest marks) was hit: where the 429 came from, how long to wait. */
export function retryAfter(r: { status: number; data: unknown }): number | null {
  const d = (r.data as { detail?: { code?: string; retry_after_s?: number } } | null)?.detail
  return r.status === 429 && d?.code === 'rate' && typeof d.retry_after_s === 'number' ? d.retry_after_s : null
}

/**
 * Pauses the text input (the "about you" box and what it drives) for a while. Search, filters and picking talks do not use it and keep working.
 * `message` is null while text matching is available.
 */
export function useTextPause() {
  const [message, setMessage] = useState<string | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const pause = useCallback((seconds: number) => {
    const mins = Math.max(1, Math.round(seconds / 60))
    setMessage(seconds < 90 ? `Matching your description is paused for about ${Math.max(1, Math.round(seconds))} seconds because of too many requests. Search, filters and picking talks still work.`
      : `Matching your description is paused for about ${mins} minutes because of too many requests. Search, filters and picking talks still work.`)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setMessage(null), Math.max(1, seconds) * 1000)
  }, [])
  useEffect(() => () => window.clearTimeout(timer.current), [])
  return { message, pause }
}
