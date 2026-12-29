import { describe, expect, it } from 'vitest'

import APP from '../App.tsx?raw'
import { categoryFromPath } from './library'
import {
  activeDestination,
  DESTINATIONS,
  INBOX_PATH,
  pageTitle,
  SECTIONS,
  SETTINGS,
  sectionFor,
} from './nav'

describe('destinations', () => {
  it('lists the six destinations in dock order, with Settings apart', () => {
    expect(DESTINATIONS.map((destination) => destination.label)).toEqual([
      'Home',
      'Quests',
      'Habits',
      'Prism',
      'Library',
      'Tools',
    ])
    expect(SETTINGS.label).toBe('Settings')
  })

  it('names the tabs inside each section', () => {
    expect(SECTIONS.quests.tabs.map((tab) => tab.label)).toEqual([
      'Main quests',
      'Side quests',
      'Inbox',
      'Plan',
    ])
    expect(SECTIONS.prism.tabs.map((tab) => tab.label)).toEqual([
      'Overview',
      'This week',
      'Sleep',
      'Screen time',
      'Health',
    ])
    expect(SECTIONS.settings.tabs.map((tab) => tab.label)).toEqual([
      'Appearance',
      'Screen time setup',
      'Devices',
      'Claude',
      'Metrics',
      'All entries',
    ])
  })

  it('gives every tab its own address, and the Inbox tab the badge path', () => {
    const paths = Object.values(SECTIONS).flatMap((section) => section.tabs.map((tab) => tab.to))
    expect(new Set(paths).size).toBe(paths.length)
    expect(paths).toContain(INBOX_PATH)
  })

  it('points every destination and tab at a route in App.tsx', () => {
    const targets = [
      ...DESTINATIONS.map((destination) => destination.to),
      SETTINGS.to,
      ...Object.values(SECTIONS).flatMap((section) => section.tabs.map((tab) => tab.to)),
    ]
      .filter((path) => path !== '/')
      // Library's kinds are one route: /library/:category.
      .map((path) =>
        categoryFromPath(path.replace('/library/', '')) ? '/library/:category' : path,
      )
    for (const path of targets) {
      expect(APP, `no route for ${path}`).toContain(`path="${path}"`)
    }
  })
})

describe('activeDestination', () => {
  it('marks Home only for Home and the pages reached from it', () => {
    expect(activeDestination('/')).toBe('home')
    expect(activeDestination('/journal')).toBe('home')
    expect(activeDestination('/nowhere')).toBe('home')
  })

  it('matches a destination by its address and everything under it', () => {
    expect(activeDestination('/quests')).toBe('quests')
    expect(activeDestination('/quests/goals/4')).toBe('quests')
    expect(activeDestination('/quests/side-quests/2/')).toBe('quests')
    expect(activeDestination('/habit/meditate')).toBe('habits')
    expect(activeDestination('/prism/screen-time')).toBe('prism')
    expect(activeDestination('/library/books')).toBe('library')
  })

  it('does not match a path that only starts with the same letters', () => {
    expect(activeDestination('/habits-old')).toBe('home')
  })

  it('marks Settings for every Settings tab', () => {
    expect(activeDestination('/settings/entries')).toBe('settings')
    expect(activeDestination('/settings/metrics')).toBe('settings')
  })
})

describe('sectionFor', () => {
  it('finds the section of a tab or a page opened from it, and none for detail pages', () => {
    expect(sectionFor('/quests')).toBe('quests')
    expect(sectionFor('/quests/plan/')).toBe('quests')
    expect(sectionFor('/prism/sleep')).toBe('prism')
    expect(sectionFor('/prism/balance')).toBe('prism')
    expect(sectionFor('/prism/season/')).toBe('prism')
    expect(sectionFor('/settings/devices')).toBe('settings')
    expect(sectionFor('/quests/goals/4')).toBeNull()
    expect(sectionFor('/habits/challenges')).toBe('habits')
    expect(sectionFor('/habit/run')).toBeNull()
  })
})

describe('pageTitle', () => {
  it('names section tabs and destinations by themselves', () => {
    expect(pageTitle('/quests/plan')).toEqual({ title: 'Quests', parent: null })
    expect(pageTitle('/habits/challenges')).toEqual({ title: 'Habits', parent: null })
    expect(pageTitle('/library')).toEqual({ title: 'Library', parent: null })
  })

  it('puts the page above before a detail page', () => {
    expect(pageTitle('/quests/side-quests/4')).toEqual({
      title: 'Side quests',
      parent: { label: 'Quests', to: '/quests' },
      to: '/quests/side-quests',
    })
    expect(pageTitle('/habit/run').parent?.label).toBe('Habits')
    expect(pageTitle('/library/all')).toEqual({
      title: 'Everything',
      parent: { label: 'Library', to: '/library' },
    })
    expect(pageTitle('/prism/balance')).toEqual({
      title: 'Balance',
      parent: { label: 'Prism', to: '/prism' },
    })
    expect(pageTitle('/journal').parent?.label).toBe('Home')
  })
})
