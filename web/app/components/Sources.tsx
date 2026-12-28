import type { Source } from '../../shared/content.ts'
import { dayText } from '../../shared/dates.ts'

/** Opens outside the app. */
export function OutsideLink({ url, children }: { url: string; children: string }) {
  return (
    <a href={url} rel="noopener noreferrer" target="_blank">
      {children}
    </a>
  )
}

/** Like "example.org/page". */
export const shortAddress = (url: string) => url.replace(/^https?:\/\/(www\.)?/i, '').replace(/[?#].*$/, '')

/** The day a source was read, and what its terms ask to be said. */
function Fetched({ source }: { source: Source }) {
  return (
    <>
      , fetched <time dateTime={source.fetched}>{dayText(source.fetched)}</time>
      {source.attribution && (
        <>
          {' · '}
          <OutsideLink url={source.url}>{source.attribution}</OutsideLink>
        </>
      )}
      {source.note && ` · ${source.note}`}
    </>
  )
}

/** One source with its name, address and fetched date, and what its terms ask to be said. */
export function SourceLine({ source }: { source: Source }) {
  return (
    <>
      <OutsideLink url={source.url}>{source.name}</OutsideLink> ({shortAddress(source.url)})<Fetched source={source} />
    </>
  )
}

/** Goes with each item from a source. The page lists the same source at its end, with the address. */
export function ItemSource({ source }: { source: Source }) {
  return (
    <p className="muted">
      Source: <OutsideLink url={source.url}>{source.name}</OutsideLink>
      <Fetched source={source} />
    </p>
  )
}

/** The list, at the end of a page, of the sources of everything on it. */
export function Sources({ cited }: { cited: Source[] }) {
  const sources = [...new Map(cited.map((source) => [JSON.stringify(source), source]))]
  const licences = new Map(cited.flatMap(({ licence, licenceUrl }) =>
    licence ? [[JSON.stringify([licence, licenceUrl]), { licence, licenceUrl }] as const] : [],
  ))
  return (
    <section className="sources">
      <h2>Sources on this page</h2>
      {!sources.length && <p className="muted">Nothing on this page comes from a health source.</p>}
      {sources.length > 0 && (
        <ul>
          {sources.map(([key, source]) => (
            <li key={key} className="muted">
              <SourceLine source={source} />
            </li>
          ))}
        </ul>
      )}
      {[...licences].map(([key, { licence, licenceUrl }]) => (
        <p key={key} className="muted">
          {licence}. {licenceUrl && <OutsideLink url={licenceUrl}>Read the licence</OutsideLink>}
        </p>
      ))}
    </section>
  )
}
