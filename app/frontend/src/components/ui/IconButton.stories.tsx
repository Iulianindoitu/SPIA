import { RefreshCw, Trash2 } from 'lucide-react'

import { IconButton } from './IconButton'

export default { title: 'ui/IconButton' }

export const Sizes = () => (
  <div className="flex items-center gap-3">
    <IconButton icon={RefreshCw} label="Reîncarcă" size="sm" />
    <IconButton icon={RefreshCw} label="Reîncarcă" />
    <IconButton icon={RefreshCw} label="Reîncarcă" size="lg" />
    <IconButton icon={Trash2} label="Șterge" variant="danger" />
    <IconButton icon={RefreshCw} label="Reîncarcă" loading />
  </div>
)
