import { useState } from 'react'
import { api } from '../api'

export default function PlaytestNote({ getState, getTime }: { getState: () => unknown; getTime: () => number }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [msg, setMsg] = useState('')
  const send = async () => {
    if (!text.trim()) return
    const r = await api('/api/playtest/note', { text, state: getState(), t: getTime() })
    setMsg(r.ok ? 'Saved ✓' : 'Not saved (backend unavailable)')
    if (r.ok) { setText(''); setTimeout(() => { setOpen(false); setMsg('') }, 900) }
  }
  return (
    <div className="fixed right-4 bottom-4 z-50">
      {open && (
        <div className="panel p-3 w-72 mb-2 pop shadow-2xl">
          <div className="label mb-1.5">Playtest note · t={getTime().toFixed(0)}s</div>
          <textarea className="input h-20 resize-none" autoFocus value={text} onChange={e => setText(e.target.value)} placeholder="What felt off or great?" />
          <div className="flex items-center justify-between mt-2">
            <span className="text-[10px] text-slate-400">{msg}</span>
            <button className="btn btn-primary" onClick={send}>Save note</button>
          </div>
        </div>
      )}
      <button className="btn btn-primary shadow-glow rounded-full !px-4" onClick={() => setOpen(o => !o)}>✎ Playtest note</button>
    </div>
  )
}
