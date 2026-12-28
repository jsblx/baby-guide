import { APP_NAME } from '../../shared/config.ts'
import type { Link, Note } from '../../shared/content.ts'
import { ageText } from './ages.ts'
import { ItemSource, OutsideLink, shortAddress } from './Sources.tsx'

/**
 * How notes, link-only sources and missing content look on every screen. The words here are about the
 * app and where its text comes from. They never give advice about a child: that comes only from the
 * content, with its source.
 */

// The updater is part of the Python app and writes to that app's data folder unless it is told another.
export const NOTHING_FETCHED =
  'Nothing has been fetched from a health source yet. ' +
  "Run python3 -m app.update with --data-dir and this app's data folder, then restart the app."
export const NO_VIDEO =
  'The sources used link no video for what is shown here. This app only links to videos and copies none.'
export const TOO_OLD = 'This app is meant for birth to 3 years: content for older children is incomplete.'

export function Notice({ children }: { children: string }) {
  return <p className="card gap">{children}</p>
}

/** A text from a source, to unfold and read. */
export function NoteCard({ note }: { note: Note }) {
  return (
    <details className="card note">
      <summary>
        <h2>{note.title}</h2> <span className="muted">{ageText(note)}</span>
      </summary>
      {note.body.map((part, index) =>
        typeof part === 'string' ? (
          <p key={index}>{part}</p>
        ) : (
          <ul key={index}>
            {part.map((entry, place) => (
              <li key={place}>{entry}</li>
            ))}
          </ul>
        ),
      )}
      <ItemSource source={note.source} />
    </details>
  )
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
