import type { ReactNode } from 'react'
import { APP_NAME } from '../../shared/config.ts'
import type { FetchStatus, Source } from '../../shared/content.ts'
import { Sources } from './Sources.tsx'

/** For a page's `meta`: its title in the browser, with the app's name. */
export const titleMeta = (title: string) => [{ title: `${title} · ${APP_NAME}` }]

interface Props {
  title: string
  /** The source of everything on the page that comes from one. They are listed at its end. */
  cited?: Source[]
  /** Said at the top of the main screens: how the preview's fetching is going. */
  fetching?: FetchStatus
  children: ReactNode
}

export function Page({ title, cited, fetching, children }: Props) {
  return (
    <>
      <h1>{title}</h1>
      {fetching?.text && <p className="card gap" role="status">{fetching.text}</p>}
      {children}
      {cited && <Sources cited={cited} />}
    </>
  )
}

/** Shown when something could not be read or saved. */
export function Problem({ error }: { error: Error | null }) {
  return error && (
    <p className="card error" role="alert">
      {error.message}
    </p>
  )
}
