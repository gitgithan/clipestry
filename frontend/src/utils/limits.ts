/** The plain-words message of a limit the server reported ({detail: {code, message}}), or null when the response is not a limit. */
export function limitMessage(data: unknown): string | null {
  const d = (data as { detail?: unknown } | null)?.detail
  if (d && typeof d === 'object' && typeof (d as { message?: unknown }).message === 'string') return (d as { message: string }).message
  return null
}
