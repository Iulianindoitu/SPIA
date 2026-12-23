import { Card } from './Card'

export default { title: 'ui/Card' }

export const Plain = () => <Card>Conținut</Card>
export const HeaderAndFooter = () => (
  <Card header="Titlu" footer="Subsol">
    Conținut
  </Card>
)
export const Interactive = () => <Card interactive>Se ridică la hover: numai pentru carduri care se pot apăsa.</Card>
