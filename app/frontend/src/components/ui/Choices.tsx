import type { ReactNode } from 'react'

/** One choice out of a few, as a row of buttons (real radio buttons: arrows move between them). */
export function Choices<T extends string>({
  label,
  name,
  options,
  value,
  onChange,
}: {
  label: string
  name: string
  options: readonly { id: T; label: ReactNode }[]
  value: T
  onChange: (id: T) => void
}) {
  return (
    <fieldset className="flex flex-wrap items-center gap-2 text-sm">
      <legend className="float-left mr-4 min-w-40 font-medium">{label}</legend>
      {options.map((o) => (
        <label
          key={o.id}
          className="ui-interactive flex cursor-pointer items-center gap-2 rounded-md border border-border px-2.5 py-1.5 has-checked:border-accent has-checked:bg-accent/10 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent"
        >
          <input type="radio" name={name} checked={value === o.id} onChange={() => onChange(o.id)} className="sr-only" />
          {o.label}
        </label>
      ))}
    </fieldset>
  )
}
