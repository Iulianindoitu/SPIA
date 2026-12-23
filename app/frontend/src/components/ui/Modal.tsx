import { Overlay, type OverlayProps } from './Overlay'

/** Put `data-autofocus` on the control that should get the focus first (else: the first one). */
export function Modal(props: OverlayProps) {
  return (
    <Overlay
      {...props}
      place="items-center justify-center p-4"
      panel="ui-modal max-h-full w-full max-w-lg rounded-lg border"
    />
  )
}
