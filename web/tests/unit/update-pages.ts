import { Fetcher, type Answer } from '../../update/fetch.ts'
import { fingerprint } from '../../update/readers/sections.ts'
import { shape, type CdcChecklist } from '../../update/readers/cdc.ts'
import type { HseActivities, HseMilestones } from '../../update/readers/hse.ts'
import type { MedlineSummary } from '../../update/readers/medlineplus.ts'
import type { NhsPage } from '../../update/readers/nhs.ts'
import type { CodePick, Months } from '../../update/readers/types.ts'
import { MEDLINEPLUS, NHS, type Site } from '../../update/sources.ts'
import type { Area } from '../../shared/content.ts'

/** Made-up pages in the layouts of the sources, and a stand-in for the network. */

export const MILESTONES_URL = 'https://health.example/milestones/'
export const ACTIVITIES_URL = 'https://health.example/activities/'
export const CDC_URL = 'https://first.example/6-months.html'
export const NHS_URL = 'https://nhs.example/play/'
export const MEDLINE_URL = 'https://mlp.example/development.html'

/** A pick for each name, labelled "part 1" and on. */
export const picks = (...entries: (string | [string, Months])[]): CodePick[] =>
  entries.map((entry, index) => {
    const label = `part ${index + 1}`
    return typeof entry === 'string'
      ? { label, code: fingerprint(entry) }
      : { label, code: fingerprint(entry[0]), ages: entry[1] }
  })

export const bullets = (...entries: string[]) => `<ul>${entries.map((entry) => `<li><p>${entry}</p></li>`).join('')}</ul>`
export const DO = '<h3 class="hse-do-dont-list__label">Do</h3>'
export const DONT = `<h3 class="hse-do-dont-list__label">Don't</h3>`

// HSE ----------------------------------------------------------------------------------------------

const AREA_HEADINGS: [string, Area][] = [
  ['Wiggling', 'movement'], ['Chatter', 'language'], ['Friendliness', 'social'], ['Puzzling', 'cognitive'],
]
export const MEDICAL = 'If something seems wrong'

export const hsePage = (article: string) => `<!doctype html><html><head><script>var x = "<li>no</li>";</script></head><body>
<nav><ul><li>Menu</li></ul></nav>
<main><div class="hse-page-content">${article}</div>
<aside><h2>More in</h2><ul><li>Another page</li></ul></aside></main></body></html>`

export function ageSection(age: string, { mark = '', areas = 4 } = {}) {
  const lists = AREA_HEADINGS.slice(0, areas)
    .map(([area]) => `<h3>${area}</h3><p>Your baby may:</p><ul><li>wave ${age} ${area.slice(0, 5)}${mark}</li></ul>`)
    .join('')
  return `<details><summary><span> Up to ${age} </span></summary><div>
<p>Made-up words about this age.</p>${lists}
<p>Read on to find <a href="/x">more</a></p>
<h2>${MEDICAL}</h2><p>Contact your GP if your baby:</p><ul><li>does not wave</li></ul>
</div></details>`
}

export const milestonesPage = (ages: string[], mark = '') =>
  hsePage(
    "<div class='hse-care-card'><h3>Social advice</h3><ul><li>care card text</li></ul></div>" +
      ages.map((age) => ageSection(age, { mark })).join(''),
  )

export const ACTIVITIES_PAGE = hsePage(`<p>Introduction.</p>
<h2>Humming time</h2>${DO}<ul><li><svg><title>tick</title></svg><p>hum a tune</p></li></ul>
${DONT}<ul><li><p>rush</p></li></ul>
<h2>Spoon games</h2><p>Some ideas.</p>
<details><summary>Spoon in a tin</summary><div><p>Put a spoon in a tin.</p>
<p><a href="https://example.org/v">The tin game (video)</a></p></div></details>
<h2>For bigger ones</h2><h3>Sock pairs</h3><p>Match the socks.</p>
<h2>Worries</h2><p>Ring someone.</p>`)

export const hseMilestones = (expect: number[], options: Partial<HseMilestones> = {}): HseMilestones => ({
  kind: 'hse-milestones',
  url: MILESTONES_URL,
  expect,
  ageHeadings: { [fingerprint('Up to # months')]: 1, [fingerprint('Up to # years')]: 12 },
  areas: Object.fromEntries(AREA_HEADINGS.map(([heading, area]) => [fingerprint(heading), area])),
  leave: picks(MEDICAL),
  pointers: [fingerprint('read on to find')],
  ...options,
})

export const hseActivities = (take: CodePick[], leave: CodePick[] = []): HseActivities => ({
  kind: 'hse-activities',
  url: ACTIVITIES_URL,
  ages: [0, 12],
  area: 'language',
  take,
  leave,
})

export const HSE_SITE: Site = {
  key: 'hse',
  name: 'Second source',
  pages: [
    hseMilestones([2, 4]),
    hseActivities(
      picks('Humming time', 'Spoon games > Spoon in a tin', ['For bigger ones > Sock pairs', [36, 60]]),
      picks('Spoon games', 'Worries'),
    ),
  ],
}

// CDC ----------------------------------------------------------------------------------------------

export const CDC_TITLE = 'A made-up page for 6 months'
export const CDC_TIPS = 'Fun for a 6-month-old'
export const CDC_PAGE = `<html><body><main><h1>${CDC_TITLE}</h1>
<h2>Made-up social milestones</h2><ul><li>Made-up social</li></ul>
<h2>Made-up language milestones</h2><ul><li>Made-up language</li></ul>
<h2>Made-up cognitive milestones</h2><ul><li>Made-up thinking</li></ul>
<h2>Made-up movement milestones</h2><ul><li>Made-up movement</li></ul>
<p>Ask a helper:</p><ul><li>Not a milestone</li></ul>
<h2>${CDC_TIPS}</h2><ul><li>Made-up tip one.</li><li>Made-up tip two.</li></ul>
<h2>Elsewhere</h2><ul><li>A link</li></ul></main></body></html>`

export const cdcChecklist = (options: Partial<CdcChecklist> = {}): CdcChecklist => ({
  kind: 'cdc',
  url: CDC_URL,
  age: 6,
  until: 8,
  tips: [{ label: 'tips', code: fingerprint(shape(CDC_TIPS)) }],
  ...options,
})
export const CDC_SITE: Site = { key: 'cdc', name: 'First source', pages: [cdcChecklist()] }

// NHS and MedlinePlus, with their real attribution and licence -------------------------------------

export const nhsPage = (more = '') => `<html><body><main><div><h1>Made-up play</h1></div><article><div>
<section><h2><b>Humming from 4 months</b></h2><p>Hum along:</p><ul><li>quietly</li><li>loudly</li></ul>
<p><a href="/elsewhere">Only a link</a></p></section>
<section><h2>Tummy games</h2><p>Lie down together.</p></section>
<section><h2>Toy warnings</h2><p>A made-up warning.</p></section>${more}
<section><div class="app-brightcove-video"><div><h2>Video: clapping (6 to 30 months)</h2>
<p>A made-up helper claps.</p></div><div><video></video></div>
<div class="app-brightcove-video--date"><p>Media last reviewed: never</p></div></div></section>
</div></article><aside><h2>More in</h2><ul><li>Another page</li></ul></aside></main></body></html>`

export const nhs = (options: Partial<NhsPage> = {}): NhsPage => ({
  kind: 'nhs',
  url: NHS_URL,
  take: [
    { heading: 'Humming from 4 months', ages: [4, 36], says: 0 },
    { heading: 'Tummy games', ages: [0, 12] },
    { heading: 'Video: clapping (6 to 30 months)', ages: [6, 30], says: 0, video: true },
  ],
  leave: [{ heading: 'Toy warnings' }],
  ...options,
})
export const NHS_SITE: Site = { ...NHS, pages: [nhs({ area: 'movement' })] }

export const MEDLINE_PAGE = `<html><body><main><h1>Made-up development</h1>
<div id="topic-summary"><p>Made-up areas:</p><ul><li>Wiggling - a little</li><li>Chatter - a lot</li></ul>
<p>Made-up: babies differ.</p></div>
<div id="encyclopedia"><p>Copyrighted words.</p></div></main></body></html>`
export const medline: MedlineSummary = { kind: 'medlineplus', url: MEDLINE_URL, ages: [0, 12] }
export const MEDLINE_SITE: Site = { ...MEDLINEPLUS, pages: [medline] }

// The preview: ages around its made-up baby's -----------------------------------------------------

export const PREVIEW_SITES: Site[] = [NHS_SITE, { ...HSE_SITE, pages: [hseMilestones([6, 8]), HSE_SITE.pages[1]!] }]
export const PREVIEW_PAGES = { [MILESTONES_URL]: milestonesPage(['6 months', '8 months']) }

// The network --------------------------------------------------------------------------------------

export const PAGES: Record<string, string> = {
  [MILESTONES_URL]: milestonesPage(['2 months', '4 months']),
  [ACTIVITIES_URL]: ACTIVITIES_PAGE,
  [CDC_URL]: CDC_PAGE,
  [NHS_URL]: nhsPage(),
  [MEDLINE_URL]: MEDLINE_PAGE,
}

export const answer = (status: number, headers: Record<string, string> = {}, body = ''): Answer => ({
  status,
  headers: new Headers(headers),
  body: new TextEncoder().encode(body),
})

/** Answers with these pages: a page's text, a status, a whole answer or an error. Anything else is a 404. */
export function fakeWeb(pages: Record<string, string | number | Answer | Error> = {}) {
  const all: typeof pages = { ...PAGES, ...pages }
  const asked: string[] = []
  const pauses: number[] = []
  const send = (url: string): Promise<Answer> => {
    asked.push(url)
    const page = all[url] ?? 404
    if (page instanceof Error) return Promise.reject(page)
    if (typeof page === 'string') return Promise.resolve(answer(200, { 'Content-Type': 'text/html; charset=utf-8' }, page))
    return Promise.resolve(typeof page === 'number' ? answer(page) : page)
  }
  const sleep = (seconds: number) => {
    pauses.push(seconds)
    return Promise.resolve()
  }
  return { asked, pauses, send, fetcher: new Fetcher({ send, sleep }) }
}
