import { APP_NAME } from '../../shared/config.ts'
import type { ContentAnswer, Link } from '../../shared/content.ts'
import { Gap, nothingFetched } from './Gaps.tsx'
import { OutsideLink, shortAddress } from './Sources.tsx'

/** Says so when there is no content from a health source at all. */
export function NothingFetched({ content }: { content: ContentAnswer }) {
  if (content.milestones.length || content.activities.length || content.notes.length) return null
  return <Gap text={nothingFetched(content)} />
}

/** The sources that are only linked to. */
export function OtherSources({ links }: { links: Link[] }) {
  if (!links.length) return null
  return (
    <section className="card links">
      <h2>Other sources, as links only</h2>
      <p className="muted">{APP_NAME} copies nothing from these. They open outside the app.</p>
      <ul>
        {links.map(({ id, name, title, url, reason }) => (
          <li key={id}>
            <OutsideLink url={url}>{`${name}: ${title}`}</OutsideLink> <span className="muted">({shortAddress(url)})</span>
            <br />
            <span className="muted">{reason} Nothing is fetched from it.</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
