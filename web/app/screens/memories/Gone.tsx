import { Link } from 'react-router'
import { Page } from '../../components/Page.tsx'
import screen from './screen.tsx'

export function Gone() {
  return (
    <Page title={screen.title}>
      <section className="card">
        <p>That memory no longer exists.</p>
        <p>
          <Link to="/memories">Back to {screen.title}</Link>
        </p>
      </section>
    </Page>
  )
}
