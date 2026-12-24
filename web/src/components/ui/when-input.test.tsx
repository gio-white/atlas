// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { WhenInput } from './when-input'

afterEach(cleanup)

function field() {
  const onCommit = vi.fn()
  render(<WhenInput type="date" aria-label="Date" value="2026-12-24" onCommit={onCommit} />)
  return { input: screen.getByLabelText('Date'), onCommit }
}

function type(input: HTMLElement, value: string) {
  fireEvent.keyDown(input, { key: value.at(-1) })
  fireEvent.change(input, { target: { value } })
}

it('waits until a typed year is finished', () => {
  const { input, onCommit } = field()
  for (const year of ['0002', '0020', '0202', '2027']) type(input, `${year}-12-24`)
  expect(onCommit).not.toHaveBeenCalled()
  fireEvent.blur(input)
  expect(onCommit.mock.calls).toEqual([['2027-12-24']])
})

it('uses a typed day on Enter', () => {
  const { input, onCommit } = field()
  type(input, '2026-12-25')
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(onCommit.mock.calls).toEqual([['2026-12-25']])
})

it('uses a day picked from the calendar at once, and nothing when it did not change', () => {
  const { input, onCommit } = field()
  fireEvent.blur(input)
  expect(onCommit).not.toHaveBeenCalled()
  fireEvent.pointerDown(input)
  fireEvent.change(input, { target: { value: '2026-12-26' } })
  expect(onCommit.mock.calls).toEqual([['2026-12-26']])
})
