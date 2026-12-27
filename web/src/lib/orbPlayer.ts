/**
 * The one sound the orb follows, wherever you start it: the orb in the dock and
 * Focus → Music both start, stop and show the same player, so a sound carries on as you move
 * between pages.
 */

import { useSyncExternalStore } from 'react'

import { readFocusPref, writeFocusPref } from '@/lib/focus'
import { AMBIENT_SOUNDS, type AmbientSound } from '@/lib/focusAudio'
import { loudness } from '@/lib/glassOrb'
import {
  inputAudio,
  readSphereSettings,
  SphereListener,
  type SphereSource,
  shareAudio,
  writeSphereSettings,
} from '@/lib/homeSphere'

export type OrbPlayer = {
  playing: boolean
  /** Atlas's own sound: the one playing, or the one Play starts. */
  sound: AmbientSound
  /** The name of the input or tab it follows, while it does. */
  sourceName: string | null
  /** Why the last source did not start, in words. */
  problem: string | null
}

function storedSound(): AmbientSound {
  const value = readFocusPref('sound')
  return AMBIENT_SOUNDS.find((sound) => sound.id === value)?.id ?? 'white'
}

export function storedVolume(): number {
  const value = Number(readFocusPref('volume'))
  return Number.isFinite(value) && value > 0 && value <= 1 ? value : 0.5
}

const listener = new SphereListener()
const watchers = new Set<() => void>()
let player: OrbPlayer = { playing: false, sound: 'white', sourceName: null, problem: null }
let loaded = false

function change(next: Partial<OrbPlayer>): void {
  player = { ...player, ...next }
  for (const watcher of watchers) watcher()
}

listener.onEnded = () => change({ playing: false, sourceName: null })

function read(): OrbPlayer {
  if (!loaded) {
    loaded = true
    player = { ...player, sound: storedSound() }
  }
  return player
}

function subscribe(watcher: () => void): () => void {
  watchers.add(watcher)
  return () => watchers.delete(watcher)
}

export function useOrbPlayer(): OrbPlayer {
  return useSyncExternalStore(subscribe, read, read)
}

export function soundLabel(sound: AmbientSound): string {
  return AMBIENT_SOUNDS.find((option) => option.id === sound)?.label ?? 'White noise'
}

/** Plays one of Atlas's own sounds, at the volume last set in Focus → Music. */
export function playSound(sound: AmbientSound): void {
  listener.playAtlas(sound, storedVolume())
  writeFocusPref('sound', sound)
  writeSphereSettings({ source: 'atlas' })
  change({ playing: true, sound, sourceName: null, problem: null })
}

export function stopSound(): void {
  listener.stop()
  change({ playing: false, sourceName: null })
}

export function setSoundVolume(volume: number): void {
  writeFocusPref('volume', String(volume))
  listener.setVolume(volume)
}

/** Follows an input, or a shared tab or screen: measured only, never played back. */
export async function followSource(
  source: Exclude<SphereSource, 'atlas'>,
  deviceId: string | null = readSphereSettings().deviceId,
): Promise<void> {
  change({ problem: null })
  try {
    const stream = source === 'share' ? await shareAudio() : await inputAudio(deviceId)
    listener.listen(stream)
    const name = stream.getAudioTracks()[0]?.label
    writeSphereSettings(source === 'input' ? { source, deviceId } : { source })
    change({
      playing: true,
      sourceName: name || (source === 'share' ? 'Shared audio' : 'Input'),
    })
  } catch (caught) {
    // Nothing was started, so what was playing still plays.
    change({
      problem:
        caught instanceof Error && caught.message === 'no-audio'
          ? 'Nothing to hear: turn on “Share audio” when you pick.'
          : 'Couldn’t get that sound. Check the browser’s permission.',
    })
  }
}

/** Leaving a page that has the player's controls: without the orb in the dock nothing could stop the
 * sound, so it stops here. */
export function stopWithoutOrb(): void {
  if (player.playing && readSphereSettings().show !== 'everywhere') stopSound()
}

/** Fills `into` with the sound's low, mid and high parts and returns how loud it is, 0 … 1. */
export function readSound(into: Float32Array): number {
  listener.bands(into)
  return loudness(listener.level())
}
