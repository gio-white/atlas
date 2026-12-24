import { DataSourcesSettings } from '@/components/settings/DataSourcesSettings'
import { PhoneSettings } from '@/components/settings/PhoneSettings'
import { SettingsPage } from '@/components/settings/SettingsList'

/** Settings → Devices: connecting your iPhone, and the names of the devices screen time comes
 * from. */
export function DevicesPage() {
  return (
    <SettingsPage title="Devices" description="The phones and computers your data comes from.">
      <PhoneSettings />
      <DataSourcesSettings />
    </SettingsPage>
  )
}
