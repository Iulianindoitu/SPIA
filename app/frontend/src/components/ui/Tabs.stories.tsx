import { useState } from 'react'

import { TabPanel, Tabs } from './Tabs'

export default { title: 'ui/Tabs' }

const ITEMS = [
  { id: 'one', label: 'În așteptare' },
  { id: 'two', label: 'Decizii recente' },
  { id: 'three', label: 'Altele' },
]

function Demo({ vertical }: { vertical?: boolean }) {
  const [value, setValue] = useState('one')
  return (
    <div className={`@container ${vertical ? 'grid grid-cols-[11rem_1fr] gap-6' : ''}`}>
      <Tabs id="demo" label="Demo" items={ITEMS} value={value} onChange={setValue} vertical={vertical} />
      <TabPanel id="demo" tab={value}>
        {value}
      </TabPanel>
    </div>
  )
}
export const Horizontal = () => <Demo />
export const Vertical = () => <Demo vertical />
