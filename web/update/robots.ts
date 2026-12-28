/** What a site's robots.txt asks of programs (RFC 9309, and the older Crawl-delay). */

interface Rule {
  allow: boolean
  path: string
}

interface Group {
  agents: string[]
  rules: Rule[]
  delay: number | null
}

/** One spelling for each path: "%7e" and "~" are the same. */
const plainPath = (path: string) =>
  path
    .replace(/[^\u0021-\u007e]+/g, encodeURIComponent)
    .replace(/%[0-9a-f]{2}/gi, (code) => {
      const character = String.fromCharCode(parseInt(code.slice(1), 16))
      return /[\w.~-]/.test(character) ? character : code.toUpperCase()
    })

/** Whether a rule's path is the start of `path`. "*" stands for anything, "$" at the end for the end. */
function covers(rule: string, path: string): boolean {
  const toEnd = rule.endsWith('$')
  const pattern = (toEnd ? rule.slice(0, -1) : rule)
    .split(/\*+/)
    .map((part) => part.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&'))
    .join('.*')
  return new RegExp(`^${pattern}${toEnd ? '$' : ''}`).test(path)
}

function readGroups(text: string): Group[] {
  const groups: Group[] = []
  let open = false // a "User-agent" line right after another one belongs to the same group
  for (const line of text.split(/\r\n|\r|\n/)) {
    const [, name, value] = /^\s*([\w-]+)\s*:\s*(.*?)\s*$/.exec(line.replace(/#.*/, '')) ?? []
    if (name === undefined || value === undefined) continue
    const field = name.toLowerCase()
    if (field === 'user-agent') {
      if (!open) groups.push({ agents: [], rules: [], delay: null })
      groups.at(-1)!.agents.push(value.toLowerCase())
      open = true
      continue
    }
    const group = groups.at(-1)
    if (!group || !['allow', 'disallow', 'crawl-delay'].includes(field)) continue
    open = false
    if (field === 'crawl-delay') {
      if (/^\d+(\.\d+)?$/.test(value)) group.delay = Number(value)
    } else if (value) {
      group.rules.push({ allow: field === 'allow', path: plainPath(value) })
    }
  }
  return groups
}

export class Robots {
  readonly #rules: Rule[]
  /** Seconds to wait between requests, if the site asks for that. */
  readonly delay: number | null

  /** `client` is the name sent, such as "some-client/1.0". */
  constructor(text: string, client: string) {
    const groups = readGroups(text)
    const name = client.split('/')[0]!.toLowerCase()
    const named = groups.filter(({ agents }) => agents.some((agent) => agent.split('/')[0]!.trim() === name))
    const ours = named.length ? named : groups.filter(({ agents }) => agents.includes('*'))
    this.#rules = ours.flatMap(({ rules }) => rules)
    this.delay = ours.reduce<number | null>((most, { delay }) => (delay === null ? most : Math.max(most ?? 0, delay)), null)
  }

  /** The longest rule that fits decides, and of two as long, the one that allows. */
  allows(url: string): boolean {
    const { pathname, search } = new URL(url)
    const path = plainPath(pathname + search)
    let best: Rule | undefined
    for (const rule of this.#rules) {
      if (!covers(rule.path, path)) continue
      const longer = rule.path.length - (best?.path.length ?? -1)
      if (longer > 0 || (longer === 0 && rule.allow)) best = rule
    }
    return best?.allow ?? true
  }
}
