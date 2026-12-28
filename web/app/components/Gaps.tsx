/** What a screen says when the sources have nothing for it. Words about the app, never advice about a child. */

export const NO_VIDEO =
  'The sources used link no video for what is shown here. This app only links to videos and copies none.'
export const NOTHING_FETCHED =
  'Nothing has been fetched from a health source yet. Run node web/scripts/update.ts, then restart the app.'

export const Gap = ({ text }: { text: string }) => <p className="card gap">{text}</p>
