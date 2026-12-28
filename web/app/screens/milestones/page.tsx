import { Page, titleMeta } from '../../components/Page.tsx'
import screen from './screen.tsx'

export const meta = () => titleMeta(screen.title)

export default function Milestones() {
  return (
    <Page title={screen.title} cited={[]}>
      <p className="card gap">The checklist is not in this version yet. Ticks made in the Python app are kept.</p>
    </Page>
  )
}
