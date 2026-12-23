import type { ComponentProps } from 'react'

import { Spinner } from './Spinner'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success'
export type ButtonSize = 'sm' | 'md' | 'lg'

const VARIANT: Record<ButtonVariant, string> = {
  primary: 'btn-shine bg-accent text-accent-text border-transparent',
  secondary: 'border-border bg-surface text-text hover:bg-surface-2',
  ghost: 'border-transparent text-muted hover:bg-surface-2 hover:text-text',
  danger: 'border-block-border bg-block-bg text-block-fg hover:border-block-fg',
  success: 'border-allow-border bg-allow-bg text-allow-fg hover:border-allow-fg',
}
const SIZE: Record<ButtonSize, string> = {
  sm: 'gap-1.5 px-2.5 py-1 text-xs',
  md: 'gap-2 px-3.5 py-2 text-sm',
  lg: 'gap-2 px-5 py-2.5 text-base',
}

export interface ButtonProps extends ComponentProps<'button'> {
  variant?: ButtonVariant
  size?: ButtonSize
  /** Shows a spinner and refuses clicks until the action ends. */
  loading?: boolean
}

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  disabled,
  type = 'button',
  className = '',
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={`ui-interactive inline-flex items-center justify-center rounded-md border font-medium disabled:cursor-not-allowed disabled:opacity-60 ${VARIANT[variant]} ${SIZE[size]} ${className}`}
    >
      {loading && <Spinner decorative size={size === 'lg' ? 18 : 14} />}
      {children}
    </button>
  )
}
