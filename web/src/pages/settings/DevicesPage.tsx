import { DataSourcesSettings } from '@/components/settings/DataSourcesSettings'
import { SettingsPage } from '@/components/settings/SettingsList'

/** Settings → Devices: the names of the phones and computers screen time comes from. */
export function DevicesPage() {
  return (
    <SettingsPage title="Devices" description="The phones and computers your data comes from.">
      <DataSourcesSettings />
    </SettingsPage>
  )
}
