import { start } from '../../server/start.ts'
import { Fetcher } from '../../update/fetch.ts'
import { fakeWeb, MEDLINE_SITE, MEDLINE_URL, MILESTONES_URL, PREVIEW_PAGES, PREVIEW_SITES } from '../unit/update-pages.ts'

// The real preview, with made-up pages instead of the official sources: one source fails, and the
// milestones are slow enough to see the page before they are there.
const { send } = fakeWeb({ ...PREVIEW_PAGES, [MEDLINE_URL]: 500 })
const fetcher = new Fetcher({
  send: async (url) => {
    if (url === MILESTONES_URL) await new Promise((resolve) => setTimeout(resolve, 4000))
    return send(url)
  },
  sleep: () => Promise.resolve(),
})

await start([], process.env, { sources: { sites: [MEDLINE_SITE, ...PREVIEW_SITES], fetcher } })
