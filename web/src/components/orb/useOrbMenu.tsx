import {
  AudioLines,
  AudioWaveform,
  BedDouble,
  BookOpen,
  Cable,
  CalendarCheck,
  CalendarDays,
  ChartColumn,
  CircleCheck,
  CloudRain,
  Flag,
  HeartPulse,
  Hexagon,
  Inbox,
  LayoutDashboard,
  LayoutGrid,
  Library,
  Lightbulb,
  Music,
  PenLine,
  Play,
  Plus,
  Podcast,
  Repeat,
  Smartphone,
  Sparkles,
  SquareStack,
  Trophy,
  Tv,
  Waves,
  Wind,
  X,
} from 'lucide-react'
import { useReducedMotion } from 'motion/react'
import { type ReactNode, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

import { MODE_ICONS } from '@/components/focus/modeIcons'
import type { Choice } from '@/components/orb/OrbWheel'
import { useWaiting } from '@/components/orb/useWaiting'
import { DOCK_ICONS } from '@/components/shell/DockIcons'
import { enterFocusFullscreen } from '@/components/shell/useFullscreen'
import type { AddAction } from '@/components/shell/useHeaderAdd'
import { currentSession } from '@/lib/dayDial'
import {
  FOCUS_MODES,
  FOCUS_PATH,
  type FocusEntryState,
  type FocusModeId,
  sessionTimerLink,
} from '@/lib/focus'
import { AMBIENT_SOUNDS, type AmbientSound } from '@/lib/focusAudio'
import { DESTINATIONS, INBOX_PATH, SECTIONS, SETTINGS, type SectionId } from '@/lib/nav'
import { followSource, playSound, stopSound, useOrbPlayer } from '@/lib/orbPlayer'

/** This week's heading on Home, where sessions are answered. */
const WEEK_ANCHOR = 'home-this-week'
/** A session starting within this long is offered first under Timer. */
const SOON_MS = 60 * 60_000

/** Each area's colour in the menu, which the orb takes while you are inside it. */
const TONES = {
  quests: '#f5a26b',
  habits: '#6fd6a4',
  prism: '#a99bff',
  library: '#f28fb0',
  tools: '#f2cd6a',
  sound: '#5fd0c5',
  add: '#7fb8ff',
  settings: '#b6b9cc',
} as const

/** Every colour the light can take. */
export const MENU_TONES: readonly string[] = Object.values(TONES)

/** A section's tabs and the pages opened from them, by their address in `lib/nav.ts`. */
const TAB_ICONS: Record<string, ReactNode> = {
  '/quests': <Flag />,
  '/quests/side-quests': <Sparkles />,
  '/quests/inbox': <Inbox />,
  '/quests/plan': <CalendarDays />,
  '/habits': <Repeat />,
  '/habits/challenges': <Trophy />,
  '/library': <Library />,
  '/library/videos': <Tv />,
  '/library/books': <BookOpen />,
  '/library/podcasts': <Podcast />,
  '/library/music': <Music />,
  '/library/insights': <Lightbulb />,
  '/prism': <LayoutDashboard />,
  '/prism/balance': <Hexagon />,
  '/prism/season': <Sparkles />,
  '/prism/week': <ChartColumn />,
  '/prism/sleep': <BedDouble />,
  '/prism/screen-time': <Smartphone />,
  '/prism/health': <HeartPulse />,
}

const SOUND_ICONS: Record<AmbientSound, ReactNode> = {
  rain: <CloudRain />,
  waves: <Waves />,
  brown: <AudioWaveform />,
  white: <Wind />,
}

/** What the menu can create, from the shell. */
export type OrbAdds = {
  pageActions: readonly AddAction[]
  onTask: () => void
  onEntry: () => void
}

/**
 * The orb's menu, level by level (docs/domain/home.md): the app's areas with their tabs from
 * `lib/nav.ts`, the focus tools, the sounds, what you can add, and Settings.
 */
export function useOrbMenu({
  open,
  search,
  inboxCount,
  answers,
  adds,
}: {
  open: boolean
  /** The query string to carry to another page (the "As of" date), without the leading `?`. */
  search: string
  inboxCount: number
  /** Sessions that ended without an answer. */
  answers: number
  adds: OrbAdds
}) {
  const navigate = useNavigate()
  const location = useLocation()
  const reduced = useReducedMotion() === true
  const waiting = useWaiting(open)
  const { playing, sound, sourceName, problem } = useOrbPlayer()
  const [choosingInput, setChoosingInput] = useState(false)

  function openFocus(address: string) {
    enterFocusFullscreen()
    navigate(address, {
      state: { from: `${location.pathname}${location.search}` } satisfies FocusEntryState,
    })
  }

  function showWeek() {
    if (location.pathname === '/')
      document
        .getElementById(WEEK_ANCHOR)
        ?.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' })
    else navigate({ pathname: '/', search, hash: WEEK_ANCHOR })
  }

  const label = (id: string) => DESTINATIONS.find((page) => page.id === id)?.label ?? ''
  const icon = (id: keyof typeof DOCK_ICONS) => {
    const Icon = DOCK_ICONS[id]
    return <Icon />
  }

  const tabs = (section: SectionId, tone: string, counts: Record<string, number> = {}): Choice[] =>
    SECTIONS[section].tabs
      .flatMap((tab) => [tab, ...(tab.pages ?? [])])
      .map((tab) => ({
        id: tab.to,
        label: tab.label,
        icon: TAB_ICONS[tab.to],
        tone,
        count: counts[tab.to],
        run: () => navigate({ pathname: tab.to, search }),
      }))

  function timer(): Choice[] {
    const tone = TONES.tools
    const next = currentSession(waiting.sessions, new Date())
    const soon =
      next !== null && (next.running || Date.parse(next.item.block.start_at) - Date.now() < SOON_MS)
    const minutes = next === null ? 0 : Math.round(next.item.block.minutes)
    return [
      ...(soon
        ? [
            {
              id: 'session',
              label: `${next.item.task.title}, ${minutes} min`,
              short: next.running ? 'This session' : 'Next session',
              icon: <Play />,
              tone,
              run: () =>
                openFocus(sessionTimerLink(next.item.block.id, next.item.task.title, minutes)),
            },
          ]
        : []),
      ...[25, 45, 60].map((length) => ({
        id: `timer-${length}`,
        label: `${length} minutes`,
        short: 'minutes',
        icon: <Minutes>{length}</Minutes>,
        tone,
        run: () => openFocus(`${FOCUS_PATH}?mode=timer&minutes=${length}`),
      })),
    ]
  }

  function tools(): Choice[] {
    const tone = TONES.tools
    const mode = (id: FocusModeId, name: string): Choice => {
      const Icon = MODE_ICONS[id]
      return {
        id,
        label: name,
        icon: <Icon />,
        tone,
        ...(id === 'timer'
          ? { items: timer() }
          : { run: () => openFocus(`${FOCUS_PATH}?mode=${id}`) }),
      }
    }
    return [
      ...FOCUS_MODES.map(({ id, label: name }) => mode(id, name)),
      {
        id: 'all-tools',
        label: 'All tools',
        icon: <LayoutGrid />,
        tone,
        run: () => navigate({ pathname: '/tools', search }),
      },
    ]
  }

  function sounds(): Choice[] {
    const tone = TONES.sound
    const stays = true
    return [
      ...AMBIENT_SOUNDS.map((option) => {
        const on = playing && sourceName === null && sound === option.id
        return {
          id: option.id,
          label: on ? `Stop ${option.label}` : `Play ${option.label}`,
          short: option.label,
          icon: SOUND_ICONS[option.id],
          tone,
          lit: on,
          stays,
          run: () => (on ? stopSound() : playSound(option.id)),
        }
      }),
      ...(sourceName === null
        ? [
            {
              id: 'input',
              label: 'Follow an input',
              short: 'Input',
              icon: <Cable />,
              tone,
              run: () => setChoosingInput(true),
            },
            {
              id: 'tab',
              label: 'Follow a tab',
              short: 'Tab',
              icon: <SquareStack />,
              tone,
              stays,
              run: () => void followSource('share'),
            },
          ]
        : [
            {
              id: 'unfollow',
              label: `Stop following ${sourceName}`,
              short: 'Stop',
              icon: <X />,
              tone,
              lit: true,
              stays,
              run: stopSound,
            },
          ]),
    ]
  }

  const tone = TONES.add
  const add: Choice[] = [
    ...adds.pageActions.map(({ label: name, icon: Icon, onSelect }) => ({
      id: `page-${name}`,
      label: name,
      icon: <Icon />,
      tone,
      run: onSelect,
    })),
    { id: 'task', label: 'Task', icon: <CircleCheck />, tone, run: adds.onTask },
    { id: 'entry', label: 'Entry', icon: <PenLine />, tone, run: adds.onEntry },
  ]

  const choices: Choice[] = [
    {
      id: 'quests',
      label: label('quests'),
      icon: icon('quests'),
      tone: TONES.quests,
      count: inboxCount + answers,
      items: [
        ...tabs('quests', TONES.quests, { [INBOX_PATH]: inboxCount }),
        ...(answers > 0
          ? [
              {
                id: 'answer',
                label: 'Sessions to answer',
                short: 'To answer',
                icon: <CalendarCheck />,
                tone: TONES.quests,
                count: answers,
                run: showWeek,
              },
            ]
          : []),
      ],
    },
    {
      id: 'habits',
      label: label('habits'),
      icon: icon('habits'),
      tone: TONES.habits,
      count: waiting.habits,
      items: tabs('habits', TONES.habits, { '/habits': waiting.habits }),
    },
    {
      id: 'prism',
      label: label('prism'),
      icon: icon('prism'),
      tone: TONES.prism,
      items: tabs('prism', TONES.prism),
    },
    {
      id: 'library',
      label: label('library'),
      icon: icon('library'),
      tone: TONES.library,
      items: tabs('library', TONES.library),
    },
    {
      id: 'tools',
      label: label('tools'),
      icon: icon('tools'),
      tone: TONES.tools,
      items: tools(),
    },
    {
      id: 'sound',
      label: playing ? 'Sound, playing' : 'Sound',
      short: 'Sound',
      icon: <AudioLines />,
      tone: TONES.sound,
      lit: playing,
      items: sounds(),
    },
    { id: 'add', label: 'Add', icon: <Plus />, tone, items: add },
    {
      id: 'settings',
      label: SETTINGS.label,
      icon: icon('settings'),
      tone: TONES.settings,
      run: () => navigate({ pathname: SETTINGS.to, search }),
    },
  ]
  return { choices, problem, choosingInput, setChoosingInput }
}

/** Minutes as an icon. */
function Minutes({ children }: { children: ReactNode }) {
  return (
    <span className="flex size-full items-center justify-center font-display text-xl leading-none font-semibold tabular-nums md:text-2xl">
      {children}
    </span>
  )
}
