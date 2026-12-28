import { SITES } from '../../update/sources.ts'

// Loaded before the app in every preview that these tests start (running-app.ts), so that it never
// asks the real sources. Each of them then fails like one that cannot be reached.
const hosts = new Set(SITES.flatMap(({ pages }) => pages.map(({ url }) => new URL(url).host)))
const realFetch = globalThis.fetch

globalThis.fetch = (what, options) =>
  hosts.has(new URL(what instanceof Request ? what.url : what).host)
    ? Promise.reject(new Error('A test never asks the real sources.'))
    : realFetch(what, options)
