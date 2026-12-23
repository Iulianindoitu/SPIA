import type { ToastTone } from '../../lib/toast'
import { Toast } from './Toast'

export default { title: 'ui/Toast' }

const TONES: ToastTone[] = ['ok', 'info', 'warn', 'danger']

export const Tones = () => (
  <div className="flex w-80 flex-col gap-2">
    {TONES.map((tone, id) => (
      <Toast
        key={tone}
        message={{ id, tone, text: `Notificare „${tone}”`, ms: 8000, sticky: tone === 'danger', action: { label: 'Deschide', href: '#/' } }}
        onClose={() => {}}
      />
    ))}
  </div>
)
