import path from 'node:path'

/**
 * What the phone preview needs from the environment. It is on only with PREVIEW=1, and then needs:
 *
 * - PORT: the port to listen on, on 127.0.0.1 only.
 * - HOME: an empty folder; the database goes in preview-data/ under it.
 * - PREVIEW_CODE: the code to type before anything is shown.
 *
 * At every start the database there is made anew, with a made-up baby and dates counted from that day,
 * and the official sources are fetched into that folder in the background (server/preview-fetch.ts).
 *
 * A private Tailscale address forwards to that port. This file imports no package, because
 * scripts/start.ts reads it before any is installed.
 */

type Environment = Record<string, string | undefined>

export interface PreviewSettings {
  port: number
  dataDir: string
  code: string
}

/** Something the person who starts the app has to put right. */
export class CannotStart extends Error {}

export const isPreview = (env: Environment) => env.PREVIEW === '1'

export function readPort(text: string | undefined): number | null {
  const port = /^\d{1,5}$/.test(text ?? '') ? Number(text) : 0
  return port > 0 && port < 65536 ? port : null
}

export function readPreviewSettings(env: Environment): PreviewSettings {
  const code = env.PREVIEW_CODE?.trim()
  if (!code) throw new CannotStart('Preview not started: PREVIEW_CODE is empty.')
  const port = readPort(env.PORT)
  if (!port) throw new CannotStart('Preview not started: PORT must be a port number.')
  const home = env.HOME ?? ''
  if (!path.isAbsolute(home)) throw new CannotStart('Preview not started: HOME must be the full path of a folder.')
  return { port, dataDir: path.join(home, 'preview-data'), code }
}
