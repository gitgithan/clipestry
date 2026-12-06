import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import LangWarps from '../../src/components/LangWarps'
import cmp from '../fixtures/compare.json'
import type { CompareResult } from '../../src/types'

const res = cmp.result as unknown as CompareResult
const colors = { shared: '#4cc777', a: '#8aa9e6', b: '#f0a43a' }
const idea = (side: 'a' | 'b', id: string) => document.querySelector(`[data-id="${side}:${id}"]`) as HTMLElement

describe('LangWarps', () => {
  it('lists each talk in its own talk order, names the language and glosses the other-language ideas', () => {
    render(<LangWarps res={res} colors={colors} onSeek={vi.fn()} />)
    const tops = (side: 'a' | 'b') => [...document.querySelectorAll<HTMLElement>(`[data-id^="${side}:"]`)]
      .sort((x, y) => parseFloat(x.style.top) - parseFloat(y.style.top)).map(e => e.dataset.id)
    expect(tops('a').slice(0, 4)).toEqual(['a:a1', 'a:a2', 'a:a3', 'a:a4'])
    expect(tops('b').slice(0, 3)).toEqual(['b:b1', 'b:b2', 'b:b3'])
    expect(screen.getByText(/中文 · IN TALK ORDER/)).toBeInTheDocument()
    expect(screen.getByText('ENGLISH · IN TALK ORDER')).toBeInTheDocument()
    expect(screen.getByText('Local customer story')).toBeInTheDocument()   // gloss under 本地客户案例
    expect(screen.getByRole('img', { name: /中文 ideas on the right/ })).toBeInTheDocument()
  })

  it('draws one curved line per shared idea with its similarity', () => {
    render(<LangWarps res={res} colors={colors} onSeek={vi.fn()} />)
    for (const s of ['0.91', '0.87', '0.74', '0.66']) expect(screen.getByText(s)).toBeInTheDocument()
    const curves = [...document.querySelectorAll('svg path')].filter(p => p.getAttribute('stroke') === colors.shared)
    expect(curves).toHaveLength(4)
    expect(curves[0].getAttribute('d')).toMatch(/^M0 [\d.]+ C /)
  })

  it('a shared idea seeks both videos to their own times; a one-language idea only its own', async () => {
    const onSeek = vi.fn()
    render(<LangWarps res={res} colors={colors} onSeek={onSeek} />)
    await userEvent.click(idea('a', 'a2'))
    expect(onSeek).toHaveBeenLastCalledWith(150, 300)
    await userEvent.click(idea('b', 'b3'))
    expect(onSeek).toHaveBeenLastCalledWith(260, 500)
    await userEvent.click(idea('a', 'a4'))
    expect(onSeek).toHaveBeenLastCalledWith(380, undefined)
    await userEvent.click(idea('b', 'b4'))
    expect(onSeek).toHaveBeenLastCalledWith(undefined, 700)
  })

  it('uses 日本語 for Japanese', () => {
    render(<LangWarps res={{ ...res, b: { ...res.b, lang: 'ja' } }} colors={colors} onSeek={vi.fn()} />)
    expect(screen.getByText(/日本語 · IN TALK ORDER/)).toBeInTheDocument()
  })
})
