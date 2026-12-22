import { Overlay, type OverlayProps } from './Overlay'

/** Details of an item, sliding in from the right. */
export function Drawer(props: OverlayProps) {
  return (
    <Overlay
      {...props}
      place="justify-end overflow-hidden"
      panel="ui-drawer h-full w-full max-w-md border-l"
    />
  )
}
