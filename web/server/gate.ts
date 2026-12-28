import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { Context } from 'hono'
import { getCookie, setCookie } from 'hono/cookie'
import { html, raw } from 'hono/html'
import { APP_NAME } from '../shared/config.ts'

const digest = (text: string) => createHash('sha256').update(text).digest()
const same = (given: string, expected: string) => timingSafeEqual(digest(given), digest(expected))

/** For a Content-Security-Policy: lets the browser use exactly this inline text. */
export const cspHash = (text: string) => `'sha256-${digest(text).toString('base64')}'`

/** The preview's door: asks for the code once, then knows the browser by a session cookie. */
export interface Gate {
  isSignedIn: (c: Context) => boolean
  /** Answers the posted code form. */
  signIn: (c: Context) => Promise<Response>
  form: (c: Context, error?: string) => Response | Promise<Response>
}

export function createGate(code: string, port: number): Gate {
  if (!code) throw new Error('The preview needs a code.')
  // New at every start, so a restart asks for the code again.
  const session = randomBytes(32).toString('base64url')
  // Cookies are shared between ports, so two previews must not use one name.
  const cookie = `preview_session_${port}`
  // The style sheet itself is behind the code, so the form carries a copy.
  const styles = readFileSync(path.resolve(import.meta.dirname, '../app/styles/global.css'), 'utf8')

  const form: Gate['form'] = (c, error = '') => {
    c.header(
      'Content-Security-Policy',
      `default-src 'none'; style-src ${cspHash(styles)}; img-src data:; ` +
        "base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    )
    return c.html(
      html`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="color-scheme" content="light dark">
  <title>Preview · ${APP_NAME}</title>
  <link rel="icon" href="data:,">
  <style>${raw(styles)}</style>
</head>
<body>
  <div class="shell">
    <main>
      <h1>${APP_NAME} preview</h1>
      <form class="card" method="post" action="/">
        <p role="alert">${error}</p>
        <label>Sign-in code
          <input type="text" name="code" required autofocus autocomplete="one-time-code" autocapitalize="off" autocorrect="off" spellcheck="false">
        </label>
        <button type="submit">Open the preview</button>
      </form>
      <p class="muted">Everything in this preview is made-up example data.</p>
    </main>
  </div>
</body>
</html>`,
      401,
    )
  }

  return {
    form,
    isSignedIn: (c) => same(getCookie(c, cookie) ?? '', session),
    async signIn(c) {
      const given = new URLSearchParams(await c.req.text()).get('code')?.trim() ?? ''
      if (!same(given, code)) return form(c, 'That code is not right. Please try again.')
      setCookie(c, cookie, session, {
        path: '/',
        httpOnly: true,
        sameSite: 'Lax',
        // Tailscale adds this header when the phone came in over https.
        secure: c.req.header('X-Forwarded-Proto') === 'https',
      })
      return c.redirect('/', 303)
    },
  }
}
