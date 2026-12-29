import { ClaudeSettings } from '@/components/settings/ClaudeSettings'
import { SettingsPage } from '@/components/settings/SettingsList'

/** Settings → Claude: connecting Claude Code, and what it changed. */
export function ClaudePage() {
  return (
    <SettingsPage
      title="Claude"
      description="Let Claude Code on your computer read and update Atlas."
    >
      <ClaudeSettings />
    </SettingsPage>
  )
}
