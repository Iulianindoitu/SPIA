import { Button } from './Button'
import { Tooltip } from './Tooltip'

export default { title: 'ui/Tooltip' }

export const OnHoverAndFocus = () => (
  <div className="p-12">
    <Tooltip text="Explicație scurtă, la hover sau la focus.">
      <Button>Treci cu mouse-ul</Button>
    </Tooltip>
  </div>
)
