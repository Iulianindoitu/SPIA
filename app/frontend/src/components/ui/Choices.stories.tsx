import { useState } from 'react'

import { Choices } from './Choices'

export default { title: 'ui/Choices' }

export const Zoom = () => {
  const [value, setValue] = useState('100')
  const options = ['90', '100', '110', '125'].map((id) => ({ id, label: `${id} %` }))
  return <Choices label="Mărimea interfeței" name="zoom" options={options} value={value} onChange={setValue} />
}
