import { Spinner } from './Spinner'

export default { title: 'ui/Spinner' }

export const Sizes = () => (
  <div className="flex items-center gap-4">
    <Spinner />
    <Spinner size={32} />
  </div>
)
