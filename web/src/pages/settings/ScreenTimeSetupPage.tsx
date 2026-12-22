import { ScreenTimeSettings } from '@/components/settings/ScreenTimeSettings'
import { SettingsPage } from '@/components/settings/SettingsList'

/** Settings → Screen time setup: configuration only. The data itself is on Stats → Screen time. */
export function ScreenTimeSetupPage() {
  return (
    <SettingsPage
      title="Screen time setup"
      description="Which categories count as Good or Bad, the category of each app, and daily caps."
    >
      <ScreenTimeSettings />
    </SettingsPage>
  )
}
