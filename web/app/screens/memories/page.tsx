import { Page, titleMeta } from '../../components/Page.tsx'
import screen from './screen.tsx'

export const meta = () => titleMeta(screen.title)

export default function Memories() {
  return (
    <Page title={screen.title} cited={[]}>
      <p className="card gap">The memory bank is not in this version yet. Memories written in the Python app are kept.</p>
    </Page>
  )
}
