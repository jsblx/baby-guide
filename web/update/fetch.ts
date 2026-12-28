import { Robots } from './robots.ts'

/**
 * Downloads pages politely: one request at a time with a pause between them, a generic client name,
 * no retries, and robots.txt is obeyed. A site that refuses is not asked again in the same run.
 */

export const CLIENT_NAME = 'content-updater/1.0'
const PAUSE_SECONDS = 5
const TIMEOUT_SECONDS = 30
const MAX_BYTES = 5 * 1024 * 1024
const MAX_REDIRECTS = 3
const REFUSALS = [401, 403, 429]
const REDIRECTS = [301, 302, 303, 307, 308]
const LONGEST_TIMER = 2 ** 31 - 1 // milliseconds; a longer one would end at once

export class FetchError extends Error {}
export class SiteRefused extends FetchError {}

export interface Answer {
  status: number
  headers: Headers
  body: Uint8Array
}

/** One request; redirects are not followed. */
export async function send(url: string): Promise<Answer> {
  const response = await fetch(url, {
    headers: { 'User-Agent': CLIENT_NAME },
    redirect: 'manual',
    signal: AbortSignal.timeout(TIMEOUT_SECONDS * 1000),
  })
  const { status, headers } = response
  if (!response.ok) {
    await response.body?.cancel()
    return { status, headers, body: new Uint8Array() }
  }
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of response.body ?? []) {
    chunks.push(chunk)
    size += chunk.length
    if (size > MAX_BYTES) break // enough to know that it is too large
  }
  return { status, headers, body: Buffer.concat(chunks) }
}

const wait = (seconds: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, Math.min(seconds * 1000, LONGEST_TIMER)))

/** What went wrong; fetch() itself only says "fetch failed", with the reason as its cause. */
function reason(error: unknown): string {
  if (!(error instanceof Error)) return String(error)
  return error.cause instanceof Error && error.cause.message ? error.cause.message : error.message
}

const decode = (body: Uint8Array) => new TextDecoder().decode(body)

interface Options {
  send?: (url: string) => Promise<Answer>
  sleep?: (seconds: number) => Promise<void>
}

export class Fetcher {
  readonly #send: (url: string) => Promise<Answer>
  readonly #sleep: (seconds: number) => Promise<void>
  #asked = false
  readonly #robots = new Map<string, Robots>()
  readonly #refused = new Map<string, string>()

  constructor(options: Options = {}) {
    this.#send = options.send ?? send
    this.#sleep = options.sleep ?? wait
  }

  /** The text of one HTML page. */
  async page(address: string): Promise<string> {
    let url = address
    for (let tries = 0; tries <= MAX_REDIRECTS; tries++) {
      await this.#checkAllowed(url)
      const { status, headers, body } = await this.#request(url)
      if (REDIRECTS.includes(status)) {
        url = this.#redirect(url, headers)
        continue
      }
      if (status !== 200) throw new FetchError(`HTTP ${status} for ${url}`)
      const kind = headers.get('Content-Type') ?? ''
      if (!kind.toLowerCase().includes('html')) {
        throw new FetchError(`${url} is not a web page (${kind || 'no type given'})`)
      }
      const text = decode(body)
      if (!text.slice(-2000).toLowerCase().includes('</html>')) throw new FetchError(`${url} arrived incomplete`)
      return text
    }
    throw new FetchError(`too many redirects for ${address}`)
  }

  #redirect(url: string, headers: Headers): string {
    const location = headers.get('Location') ?? ''
    const target = URL.parse(location, url)
    if (!target) throw new FetchError(`${url} redirects to a malformed address: ${location}`)
    if (target.origin !== new URL(url).origin || target.href === url) {
      throw new FetchError(`${url} redirects to ${target.href}, which was not followed`)
    }
    return target.href
  }

  async #request(url: string): Promise<Answer> {
    const { host } = new URL(url)
    const refused = this.#refused.get(host)
    if (refused) throw new SiteRefused(refused)
    if (this.#asked) await this.#sleep(Math.max(PAUSE_SECONDS, this.#robots.get(host)?.delay ?? 0))
    this.#asked = true
    let answer
    try {
      answer = await this.#send(url)
    } catch (error) {
      throw new FetchError(`could not fetch ${url}: ${reason(error)}`, { cause: error })
    }
    if (REFUSALS.includes(answer.status)) {
      const why = `${host} refuses automated access (HTTP ${answer.status} for ${url})`
      this.#refused.set(host, why)
      throw new SiteRefused(why)
    }
    if (answer.body.length > MAX_BYTES) throw new FetchError(`${url} is too large`)
    return answer
  }

  async #checkAllowed(url: string) {
    const { host, origin } = new URL(url)
    let robots = this.#robots.get(host)
    if (!robots) {
      const address = `${origin}/robots.txt`
      let answer = await this.#request(address)
      if (REDIRECTS.includes(answer.status)) answer = await this.#request(this.#redirect(address, answer.headers))
      const { status, body } = answer
      if (status !== 200 && status !== 404 && status !== 410) {
        throw new FetchError(`HTTP ${status} for ${address}, so its rules are unknown`)
      }
      robots = new Robots(status === 200 ? decode(body) : '', CLIENT_NAME)
      this.#robots.set(host, robots)
    }
    if (!robots.allows(url)) throw new SiteRefused(`${host} refuses automated access (robots.txt disallows ${url})`)
  }
}
