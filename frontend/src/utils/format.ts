/** A moment in the talk as m:ss (seconds are floored, minutes are not wrapped into hours). */
export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/** How long a video is, in words: "1h 5m", "12 min", or seconds under 90 s; a dash when unknown. */
export const duration = (s: number | null | undefined) =>
  s ? (s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.round((s % 3600) / 60)}m` : s < 90 ? `${Math.round(s)} s` : `${Math.round(s / 60)} min`) : '—'
