import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { IntegrityPanel } from '../components/audit/Integrity'
import { AuditPanel } from '../components/AuditPanel'
import { AboutTab } from '../components/settings/AboutTab'
import { GeneralTab } from '../components/settings/GeneralTab'
import { PoliciesTab } from '../components/settings/PoliciesTab'
import { ProvidersTab } from '../components/settings/ProvidersTab'
import { ShortcutsTab } from '../components/settings/ShortcutsTab'
import { TabPanel, Tabs } from '../components/ui/Tabs'
import { useHashParam } from '../hooks/useHashParam'
import { settingsLink } from './registry'

const TABS = {
  general: GeneralTab,
  providers: ProvidersTab,
  policies: PoliciesTab,
  audit: AuditPanel,
  integrity: IntegrityPanel,
  shortcuts: ShortcutsTab,
  about: AboutTab,
}
type Tab = keyof typeof TABS
const IDS = Object.keys(TABS) as Tab[]

/** Settings by section; the address keeps the section (`#/settings/audit`). */
export function SettingsScreen() {
  const { t } = useTranslation()
  const param = useHashParam()
  const tab = IDS.find((id) => id === param) ?? 'general'
  const items = useMemo(() => IDS.map((id) => ({ id, label: t(`settings.tab_${id}`) })), [t])
  const Section = TABS[tab]
  return (
    <section className="@container mx-auto max-w-(--content-width) p-(--space-6)">
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 @3xl:grid-cols-[11rem_minmax(0,1fr)]">
      <div className="@3xl:sticky @3xl:top-(--space-6)">
        <Tabs
          id="settings"
          label={t('settings.sections')}
          items={items}
          value={tab}
          onChange={(id) => {
            window.location.hash = settingsLink(id)
          }}
          vertical
        />
      </div>
      <TabPanel key={tab} id="settings" tab={tab}>
        <div className="space-y-6">
          <Section />
        </div>
      </TabPanel>
    </div>
    </section>
  )
}
