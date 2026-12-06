import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import TopicChip, { MarkLegend } from '../../src/components/TopicChip'

describe('TopicChip', () => {
  it('a suggested mark gets a dashed outline, no word; the reason is on hover', () => {
    render(<TopicChip label="Amazon Bedrock" state="want" onSet={vi.fn()} why="you said you build agents" />)
    const chip = screen.getByText('Amazon Bedrock').closest('span.inline-flex') as HTMLElement
    expect(chip.className).toContain('border-dashed')
    expect(chip.getAttribute('title')).toContain('Suggested: you said you build agents')
    expect(screen.queryByText('suggested')).not.toBeInTheDocument()
  })
  it('a mark you set yourself has a solid outline', () => {
    render(<TopicChip label="Amazon Bedrock" state="want" onSet={vi.fn()} />)
    expect((screen.getByText('Amazon Bedrock').closest('span.inline-flex') as HTMLElement).className).not.toContain('border-dashed')
  })
  it('the legend explains the dashed outline only when there are suggested marks', () => {
    const { rerender } = render(<MarkLegend />)
    expect(screen.queryByText(/suggested from what you said/)).not.toBeInTheDocument()
    rerender(<MarkLegend suggested />)
    expect(screen.getByText(/suggested from what you said/)).toBeInTheDocument()
  })
})
