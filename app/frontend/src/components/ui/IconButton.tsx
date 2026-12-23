import type { LucideIcon } from 'lucide-react'

import { Button, type ButtonProps, type ButtonSize } from './Button'

const SIZE: Record<ButtonSize, { icon: number; box: string }> = {
  sm: { icon: 14, box: 'size-7' },
  md: { icon: 16, box: 'size-9' },
  lg: { icon: 20, box: 'size-11' },
}

interface Props extends Omit<ButtonProps, 'children' | 'aria-label'> {
  icon: LucideIcon
  /** Required: the button has no visible text. */
  label: string
}

export function IconButton({ icon: Icon, label, size = 'md', variant = 'ghost', loading, className = '', ...rest }: Props) {
  const { icon, box } = SIZE[size]
  return (
    <Button
      {...rest}
      aria-label={label}
      size={size}
      variant={variant}
      loading={loading}
      className={`shrink-0 p-0! ${box} ${className}`}
    >
      {!loading && <Icon aria-hidden size={icon} />}
    </Button>
  )
}
