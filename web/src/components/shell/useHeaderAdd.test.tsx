// @vitest-environment jsdom
import { render } from '@testing-library/react'
import { Flag } from 'lucide-react'
import { expect, it, vi } from 'vitest'

import { type AddAction, HeaderAddContext, useHeaderAdd } from './useHeaderAdd'

function Page({ onSelect }: { onSelect: () => void }) {
  useHeaderAdd([{ label: 'Goal', icon: Flag, onSelect }])
  return null
}

it("offers what the page creates while it is open, running the page's newest handler", () => {
  const set = vi.fn<(id: string, actions: AddAction[] | null) => void>()
  const first = vi.fn()
  const second = vi.fn()
  const page = (onSelect: () => void) => (
    <HeaderAddContext.Provider value={set}>
      <Page onSelect={onSelect} />
    </HeaderAddContext.Provider>
  )
  const { rerender, unmount } = render(page(first))
  rerender(page(second))
  expect(set).toHaveBeenCalledTimes(1)

  const [action] = set.mock.calls[0][1] ?? []
  action.onSelect()
  expect(first).not.toHaveBeenCalled()
  expect(second).toHaveBeenCalledOnce()

  unmount()
  expect(set).toHaveBeenLastCalledWith(set.mock.calls[0][0], null)
})
