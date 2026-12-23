import { useState } from 'react'

import { Button } from './Button'
import { Drawer } from './Drawer'
import { Modal } from './Modal'

export default { title: 'ui/Overlay' }

export const AsModal = () => {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button onClick={() => setOpen(true)}>Deschide fereastra</Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Ștergi conversația?"
        footer={
          <>
            <Button data-autofocus onClick={() => setOpen(false)}>Anulează</Button>
            <Button variant="danger" onClick={() => setOpen(false)}>Șterge</Button>
          </>
        }
      >
        Focusul rămâne înăuntru; Esc închide.
      </Modal>
    </>
  )
}
export const AsDrawer = () => {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button onClick={() => setOpen(true)}>Deschide panoul</Button>
      <Drawer open={open} onClose={() => setOpen(false)} title="Detalii">
        Intră din dreapta.
      </Drawer>
    </>
  )
}
