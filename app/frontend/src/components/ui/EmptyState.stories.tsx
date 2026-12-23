import { ShieldCheck } from 'lucide-react'

import { Button } from './Button'
import { EmptyState } from './EmptyState'

export default { title: 'ui/EmptyState' }

export const WithAction = () => (
  <EmptyState icon={ShieldCheck} title="Nimic de aprobat" message="Apelurile noi apar aici." action={<Button>Deschide</Button>} />
)
