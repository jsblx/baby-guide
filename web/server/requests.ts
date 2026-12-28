import type { Context } from 'hono'

/** Which requests are refused, so that other websites can neither read nor change the data. */

const LOOPBACK = ['127.0.0.1', 'localhost', '[::1]']

/** The host in a Host header, without its port; null if it is none. */
function hostName(header: string): string | null {
  if (!/^[a-z0-9.\-:[\]]+$/i.test(header) || !URL.canParse(`http://${header}`)) return null
  return new URL(`http://${header}`).hostname
}

/** Whether this is a private Tailscale address: a *.ts.net name, or one that Tailscale gives to devices. */
export function isTailscaleHost(name: string): boolean {
  if (/^(?:[a-z0-9-]+\.)+ts\.net$/.test(name)) return true
  const [, second] = /^100\.(\d+)\.\d+\.\d+$/.exec(name) ?? []
  if (second) return Number(second) >= 64 && Number(second) <= 127 // 100.64.0.0/10
  return name.startsWith('[fd7a:115c:a1e0:') // fd7a:115c:a1e0::/48
}

/**
 * Why the request is refused, or null. There is no login, so the browser has to be kept honest.
 * With `anyHost` the app was opened to the network on purpose, where it has names we cannot know.
 */
export function refusal(c: Context, isPreview: boolean, anyHost = false): string | null {
  const host = c.req.header('Host') ?? ''
  const name = hostName(host)
  // Another site can point its own name at 127.0.0.1; its name then shows here.
  if (name === null || !(anyHost || LOOPBACK.includes(name) || (isPreview && isTailscaleHost(name)))) {
    return isPreview ? 'Open the preview at its private Tailscale address' : 'Open the app as localhost or 127.0.0.1'
  }

  const reads = c.req.method === 'GET' || c.req.method === 'HEAD'
  const origin = c.req.header('Origin')
  if (!reads && origin !== undefined) {
    const from = URL.canParse(origin) ? new URL(origin) : null
    if (!from?.host || from.host !== new URL(`${from.protocol}//${host}`).host) return 'That request came from another site'
  }
  // Following a link from elsewhere to a page is fine; anything else from another site is not.
  const site = c.req.header('Sec-Fetch-Site')
  const followsLink = reads && c.req.header('Sec-Fetch-Mode') === 'navigate'
  if ((site === 'cross-site' || site === 'same-site') && !followsLink) return 'That request came from another site'
  return null
}
