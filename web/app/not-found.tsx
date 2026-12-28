import { Link } from 'react-router'
import { Page, titleMeta } from './components/Page.tsx'
import { APP_NAME } from '../shared/config.ts'

export const meta = () => titleMeta('Page not found')

export default function NotFound() {
  return (
    <Page title="Page not found">
      <section className="card">
        <p>There is no page at this address.</p>
        <p>
          <Link to="/">Back to {APP_NAME}</Link>
        </p>
      </section>
    </Page>
  )
}
