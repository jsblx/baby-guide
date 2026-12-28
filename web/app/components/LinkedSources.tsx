import { APP_NAME } from '../../shared/config.ts'
import type { Link } from '../../shared/content.ts'
import { OutsideLink, shortAddress } from './Sources.tsx'

/** The sources that are only linked to, each with the reason. */
export function LinkedSources({ links }: { links: Link[] }) {
  if (!links.length) return null
  return (
    <section className="card links">
      <h2>Other sources, as links only</h2>
      <p className="muted">{APP_NAME} copies nothing from these. They open outside the app.</p>
      <ul>
        {links.map(({ id, name, title, url, reason }) => (
          <li key={id}>
            <OutsideLink url={url}>{`${name}: ${title}`}</OutsideLink>{' '}
            <span className="muted">({shortAddress(url)})</span>
            <br />
            <span className="muted">{reason} Nothing is fetched from it.</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
