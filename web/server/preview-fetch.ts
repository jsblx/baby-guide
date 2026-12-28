import path from 'node:path'
import type { FetchStatus } from '../shared/content.ts'
import { update, type UpdateOptions } from '../update/run.ts'
import { contentDir, loadContent } from './content.ts'
import { addMilestoneExamples } from './examples.ts'
import type { Screen, ServerContext } from './screens.ts'

/** The preview fetches the official sources by itself at every start, while the app already answers. */

export const FETCHING =
  'Fetching milestones and ideas from official health sources. This takes about two minutes. ' +
  'They appear here by themselves.'
export const TRY_AGAIN = 'Restart the preview to try again.'

/** Where the content comes from; tests put stand-ins here. */
export type Sources = Pick<UpdateOptions, 'sites' | 'fetcher' | 'say'>

export const newStatus = (): FetchStatus => ({ text: FETCHING, running: true })

const failure = (names: string[]) =>
  names.length ? `Could not fetch from: ${names.join('; ')}.` : 'Fetching from the official health sources failed.'

/** Shows each source as soon as it is fetched, and says in `status` how it is going. Never throws. */
export async function fetchSources(context: ServerContext, screens: Screen[], status: FetchStatus, sources: Sources = {}) {
  const { content, dataDir, today } = context
  const failed: string[] = []
  let complete = false
  try {
    complete = await update(dataDir, {
      ...sources,
      day: today(),
      report(site, ok) {
        if (ok) {
          Object.assign(content, loadContent(contentDir, path.join(dataDir, 'content')))
          addMilestoneExamples(context, screens)
        } else {
          failed.push(site.name)
          status.text = `${FETCHING} ${failure(failed)}`
        }
      },
    })
  } catch (error) {
    // Whatever it is, the app goes on and says so.
    console.error('Fetching the official sources stopped:', error)
  }
  Object.assign(status, { text: complete ? '' : `${failure(failed)} ${TRY_AGAIN}`, running: false })
}
