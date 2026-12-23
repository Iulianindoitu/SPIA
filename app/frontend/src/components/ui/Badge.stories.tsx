import { Ban, CircleCheck, CircleHelp, CircleX, TriangleAlert } from 'lucide-react'

import { Badge } from './Badge'

export default { title: 'ui/Badge' }

export const Verdicts = () => (
  <div className="flex flex-wrap gap-3">
    <Badge variant="allow" icon={CircleCheck}>ALLOW</Badge>
    <Badge variant="warn" icon={TriangleAlert}>WARN</Badge>
    <Badge variant="review" icon={CircleHelp}>REVIEW</Badge>
    <Badge variant="block" icon={Ban}>BLOCK</Badge>
    <Badge variant="error" icon={CircleX}>ERROR</Badge>
  </div>
)
