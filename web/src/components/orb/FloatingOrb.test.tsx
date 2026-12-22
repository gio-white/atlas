// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { HeroOrb } from '@/components/home/HeroOrb'
import { SPHERE_STORAGE_KEY } from '@/lib/homeSphere'
import { ORB_PLACE_KEY } from '@/lib/orbPlace'
import { setVoicePhase, VOICE_TOGGLE_EVENT } from '@/lib/voiceSignal'

import { FloatingOrb } from './FloatingOrb'

function Where() {
  const { pathname, search } = useLocation()
  return <output>{pathname + search}</output>
}

function renderOrb() {
  return render(
    <MemoryRouter initialEntries={['/habits']}>
      <FloatingOrb />
      <Where />
    </MemoryRouter>,
  )
}

const orb = () => screen.getByRole('button', { name: 'Atlas orb' })
const press = (element: HTMLElement) => {
  fireEvent.pointerDown(element, { pointerId: 1, button: 0, clientX: 10, clientY: 10 })
  fireEvent.pointerUp(element, { pointerId: 1, clientX: 10, clientY: 10 })
  fireEvent.click(element, { detail: 1 })
}

beforeEach(() => window.localStorage.clear())
afterEach(() => {
  act(() => setVoicePhase('idle'))
  cleanup()
})

describe('FloatingOrb', () => {
  it('opens a menu to talk, focus and play a sound', () => {
    renderOrb()
    press(orb())
    for (const name of [/Talk to Atlas/, /Start a focus timer/, /Open Focus/, 'Play Rain'])
      expect(screen.getByRole('menuitem', { name })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('menuitem', { name: /Start a focus timer/ }))
    expect(screen.getByText('/focus?mode=timer&minutes=25')).toBeInTheDocument()
  })

  it('starts Speak from the menu, and sends with a press while it listens', () => {
    const toggled = vi.fn()
    window.addEventListener(VOICE_TOGGLE_EVENT, toggled)
    renderOrb()
    press(orb())
    fireEvent.click(screen.getByRole('menuitem', { name: /Talk to Atlas/ }))
    expect(toggled).toHaveBeenCalledTimes(1)
    act(() => setVoicePhase('listening'))
    press(screen.getByRole('button', { name: 'Send what you said' }))
    expect(toggled).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('menu')).toBeNull()
    window.removeEventListener(VOICE_TOGGLE_EVENT, toggled)
  })

  it('moves with a drag or Shift and an arrow, without opening the menu, and keeps its place', () => {
    renderOrb()
    fireEvent.keyDown(orb(), { key: 'ArrowUp', shiftKey: true })
    const first = window.localStorage.getItem(ORB_PLACE_KEY)
    expect(first).not.toBeNull()
    fireEvent.pointerDown(orb(), { pointerId: 1, button: 0, clientX: 10, clientY: 10 })
    fireEvent.pointerMove(orb(), { pointerId: 1, clientX: 10, clientY: -190 })
    fireEvent.pointerUp(orb(), { pointerId: 1, clientX: 10, clientY: -190 })
    fireEvent.click(orb(), { detail: 1 })
    expect(window.localStorage.getItem(ORB_PLACE_KEY)).not.toBe(first)
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('shows on Home too, beside the large orb', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <HeroOrb />
        <FloatingOrb />
      </MemoryRouter>,
    )
    expect(screen.getByRole('button', { name: 'Talk to Atlas' })).toBeInTheDocument()
    expect(orb()).toBeInTheDocument()
  })

  it('shows only when set to every page', () => {
    window.localStorage.setItem(SPHERE_STORAGE_KEY, JSON.stringify({ show: 'home' }))
    renderOrb()
    expect(screen.queryByRole('button', { name: 'Atlas orb' })).toBeNull()
  })
})
