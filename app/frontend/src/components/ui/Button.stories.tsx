import { Check, Play } from 'lucide-react'

import { Button, type ButtonVariant } from './Button'

export default { title: 'ui/Button' }

const VARIANTS: ButtonVariant[] = ['primary', 'secondary', 'ghost', 'danger', 'success']

export const Variants = () => (
  <div className="flex flex-wrap gap-3">
    {VARIANTS.map((v) => (
      <Button key={v} variant={v}>
        <Check aria-hidden size={14} />
        {v}
      </Button>
    ))}
  </div>
)
export const Sizes = () => (
  <div className="flex items-center gap-3">
    <Button size="sm">sm</Button>
    <Button size="md">md</Button>
    <Button size="lg">lg</Button>
  </div>
)
export const LoadingAndDisabled = () => (
  <div className="flex gap-3">
    <Button variant="primary" loading>
      Se rulează
    </Button>
    <Button variant="primary" disabled>
      <Play aria-hidden size={14} />
      Rulează
    </Button>
  </div>
)
