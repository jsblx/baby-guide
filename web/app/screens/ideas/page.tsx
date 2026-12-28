import { Page, titleMeta } from '../../components/Page.tsx'
import screen from './screen.tsx'

export const meta = () => titleMeta(screen.title)

export default function Ideas() {
  return (
    <Page title={screen.title} cited={[]}>
      <p className="card gap">The ideas are not in this version yet.</p>
    </Page>
  )
}
