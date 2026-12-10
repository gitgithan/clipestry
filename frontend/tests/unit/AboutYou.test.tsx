import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import AboutYou from '../../src/components/AboutYou'

describe('AboutYou while text requests are paused', () => {
  it('turns off the box and what it drives, and says why', () => {
    render(<AboutYou value="I run Kafka" onChange={() => {}} onSubmit={() => {}} submitLabel="Find talks for me" pausedMsg="Matching your description is paused for about 2 minutes." />)
    expect(screen.getByLabelText('About you')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Find talks for me' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '+ backend engineer' })).toBeDisabled()
    expect(screen.getByTestId('text-paused').textContent).toContain('paused for about 2 minutes')
  })
  it('is normal without a pause', () => {
    render(<AboutYou value="I run Kafka" onChange={() => {}} onSubmit={() => {}} submitLabel="Find talks for me" />)
    expect(screen.getByLabelText('About you')).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Find talks for me' })).toBeEnabled()
    expect(screen.queryByTestId('text-paused')).toBeNull()
  })
})
