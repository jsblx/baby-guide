import type { ContentAnswer } from '../../shared/content.ts'

/** What a screen says when the sources have nothing for it. Words about the app, never advice about a child. */

export const NO_VIDEO =
  'The sources used link no video for what is shown here. This app only links to videos and copies none.'
const NOTHING_FETCHED =
  'Nothing has been fetched from a health source yet. Run node web/scripts/update.ts, then restart the app.'
// In the preview, which fetches by itself and says at the top how that is going.
const NOTHING_HERE_YET = 'There is nothing from a health source to show here yet.'

export const nothingFetched = ({ fetching }: ContentAnswer) => (fetching ? NOTHING_HERE_YET : NOTHING_FETCHED)

export const Gap = ({ text }: { text: string }) => <p className="card gap">{text}</p>
