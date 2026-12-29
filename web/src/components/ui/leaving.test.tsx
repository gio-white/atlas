// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Leaving } from '@/components/ui/leaving'
import { StatusToast } from '@/components/ui/status-toast'

/** jsdom has no stylesheet, so the exit animation is given by hand; it ends when a test says so. */
beforeEach(() => {
  vi.stubGlobal('CSS', { escape: (name: string) => name })
  const real = window.getComputedStyle.bind(window)
  vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
    const style = real(element, pseudo)
    return new Proxy(style, {
      get(target, key) {
        if (key === 'animationName')
          return element.getAttribute('data-state') === 'closed' ? 'window-out' : 'window-in'
        const value = Reflect.get(target, key)
        return typeof value === 'function' ? value.bind(target) : value
      },
    })
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function endAnimations() {
  for (const element of document.querySelectorAll('[data-state="closed"]')) {
    const event = new Event('animationend', { bubbles: true })
    Object.assign(event, { animationName: 'window-out' })
    act(() => void element.dispatchEvent(event))
  }
}

function Window({ name }: { name: string }) {
  return (
    <Dialog open>
      <DialogContent>
        <DialogTitle>{name}</DialogTitle>
        <DialogDescription>About it</DialogDescription>
      </DialogContent>
    </Dialog>
  )
}

const page = (name: string | null) => <Leaving>{name !== null && <Window name={name} />}</Leaving>

test('a window that is no longer rendered stays until it has faded away', () => {
  const { rerender } = render(page('Reading'))
  rerender(page(null))
  expect(screen.getByText('Reading').closest('[role="dialog"]')).toHaveAttribute(
    'data-state',
    'closed',
  )
  endAnimations()
  expect(screen.queryByText('Reading')).toBeNull()
})

test('opening another one while the last fades shows the new one', () => {
  const { rerender } = render(page('Reading'))
  rerender(page(null))
  rerender(page('Running'))
  expect(screen.queryByText('Reading')).toBeNull()
  expect(screen.getByText('Running').closest('[role="dialog"]')).toHaveAttribute(
    'data-state',
    'open',
  )
})

test('a closing window keeps what it showed', () => {
  const dialog = (thing: string | null) => (
    <Dialog open={thing !== null}>
      <DialogContent>
        <DialogTitle>{thing}</DialogTitle>
        <DialogDescription>About it</DialogDescription>
      </DialogContent>
    </Dialog>
  )
  const { rerender } = render(dialog('Reading'))
  rerender(dialog(null))
  expect(screen.getByText('Reading')).toBeInTheDocument()
  endAnimations()
  expect(screen.queryByRole('dialog', { hidden: true })).toBeNull()
})

test('a toast taken away early fades out with its words', () => {
  const { rerender } = render(<StatusToast message="Session cancelled." />)
  rerender(<StatusToast message={null} />)
  expect(screen.getByText('Session cancelled.')).toHaveClass('opacity-0')
})
