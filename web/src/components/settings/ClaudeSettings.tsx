import { useEffect, useState } from 'react'

import { PageError, PageLoading } from '@/components/PageState'
import { CopyRow } from '@/components/settings/CopyRow'
import { SettingsGroup, SettingsRow } from '@/components/settings/SettingsList'
import { ApiError, type ClaudeChange, getClaudeChanges } from '@/lib/api'
import { connectCommand } from '@/lib/claude'
import { momentLabel } from '@/lib/freshness'
import { isOnlyLocal } from '@/lib/phone'

/** Settings → Claude: how to connect Claude Code to Atlas, and what Claude has changed. */
export function ClaudeSettings() {
  const local = isOnlyLocal(window.location.hostname)
  return (
    <>
      <SettingsGroup title="Connect">
        <CopyRow
          label="Command"
          hint={
            local
              ? 'Run it once in a terminal on this computer, with Atlas open. Claude Code can then use Atlas in every project.'
              : 'Run it once in a terminal on the computer Atlas runs on. If Atlas uses another port there, change 8000.'
          }
          value={connectCommand(window.location)}
        />
        <SettingsRow
          label="What Claude can do"
          hint="Read your quests, habits, days, sleep, and screen time. Add and change tasks, sessions, habit answers, logged values, and notes. It can't delete anything. What it reads is sent to Anthropic, as with anything you show Claude."
        />
      </SettingsGroup>
      <Changes />
    </>
  )
}

function Changes() {
  const [changes, setChanges] = useState<ClaudeChange[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    getClaudeChanges()
      .then(setChanges)
      .catch((caught: unknown) =>
        setError(
          caught instanceof ApiError && caught.status === 0
            ? caught.message
            : "Couldn't load what Claude changed.",
        ),
      )
  }, [])

  if (error !== null) return <PageError message={error} />
  if (changes === null) return <PageLoading />
  return (
    <SettingsGroup title="What Claude changed">
      {changes.length === 0 && (
        <p className="px-5 py-4 text-sm text-muted">
          Nothing yet. Each change Claude makes will be listed here, so you can check it.
        </p>
      )}
      {changes.map((change) => (
        <SettingsRow
          key={change.id}
          label={<span className="break-words">{change.words}</span>}
          hint={momentLabel(change.made_at) ?? undefined}
        />
      ))}
    </SettingsGroup>
  )
}
