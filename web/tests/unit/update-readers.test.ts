import { describe, expect, test } from 'vitest'
import { parsePage } from '../../update/page.ts'
import { shape } from '../../update/readers/cdc.ts'
import type { HseMilestones } from '../../update/readers/hse.ts'
import { readPage } from '../../update/readers/index.ts'
import { blocks, BREAK, fingerprint, sections, steps } from '../../update/readers/sections.ts'
import { ReadError, type CodePick } from '../../update/readers/types.ts'
import {
  bullets, CDC_PAGE, CDC_TIPS, CDC_TITLE, cdcChecklist, DO, DONT, hseActivities, hseMilestones, hsePage, MEDICAL,
  medline, MEDLINE_PAGE, milestonesPage, nhs, NHS_URL, nhsPage, picks,
} from './update-pages.ts'

const article = (body: string) => parsePage(`<div>${body}</div>`).find(({ tag }) => tag === 'div')!

/** The ReadError that `read` ends with. */
function failure(read: () => unknown): ReadError {
  try {
    read()
  } catch (error) {
    if (error instanceof ReadError) return error
    throw error
  }
  throw new Error('It was read.')
}

describe('sections', () => {
  /** The path of each section and the text of its pieces; "/" marks where an expander was. */
  const named = (body: string) =>
    sections(article(body)).map(({ path, pieces }) => [
      path.join(' > '),
      pieces.map((piece) => (piece === BREAK ? '/' : typeof piece === 'string' ? piece : piece.text())).join(' '),
    ])

  test('paths follow the headings through boxes and expanders', () => {
    expect(
      named(
        '<p>intro</p><section><div><h2>A</h2></div></section><div><p>a</p></div>' +
          '<details><summary> S </summary><div><p>s</p><h2>In</h2><p>in</p></div></details>' +
          '<p>again</p><h4>B</h4><p>b</p><h2>C</h2><p>c</p>',
      ),
    ).toEqual([['', 'intro'], ['A', 'a / / again'], ['A > S', 's'], ['A > S > In', 'in'], ['A > B', 'b'], ['C', 'c']])
  })

  test('page furniture is left out', () => {
    expect(
      named(
        '<h2>A</h2><nav>x</nav><aside><h2>x</h2></aside><figure>x</figure><script>x</script><!-- x -->' +
          "<div class='hse-care-card--urgent'><h3>x</h3></div><div class='hse-video'>x</div><p>&nbsp;</p><p>a</p>",
      ),
    ).toEqual([['', ''], ['A', 'a']])
  })

  test('a heading is found inside an unclosed paragraph or another element', () => {
    for (const body of ['<h2>A</h2><p>a<h2>B</h2><p>b</p>', '<h2>A</h2><p>a</p><article><h2>B</h2><p>b</p></article>']) {
      expect(named(body)).toEqual([['', ''], ['A', 'a'], ['B', 'b']])
    }
  })
})

describe('blocks', () => {
  const WARNING = 'Contact a doctor if your child:'
  const stepsOf = (body: string) => steps(blocks(sections(article(body))[0]!.pieces, 'Chatting'))
  const signs = bullets('is quiet', 'falls over')
  const both = 'is quiet; falls over'

  test.each([
    ['a warning', `<p>${WARNING}</p>${signs}`, `${WARNING} ${both}`],
    ['other wording', `<p>Ring the nurse if</p>${signs}`, `Ring the nurse if ${both}`],
    ['as a link', `<p><a href='/x'>${WARNING}</a></p>${signs}`, `${WARNING} ${both}`],
    ['in separate boxes', `<div><p>${WARNING}</p></div><section><div>${signs}</div></section>`, `${WARNING} ${both}`],
    ['two lists', `<p>${WARNING}</p>${signs}<ol><li>cries</li></ol>`, `${WARNING} ${both}; cries`],
    ['two introductions', `<p>${WARNING}</p><p>is under 2 and:</p>${signs}`, `${WARNING} is under 2 and: ${both}`],
    ['an empty paragraph between', `<p>${WARNING}</p><p>&nbsp;</p>${signs}`, `${WARNING} ${both}`],
    // A browser ends the paragraph where the list starts.
    ['an unclosed paragraph', `<p>Ring the nurse if${signs}`, `Ring the nurse if ${both}`],
    ['full sentences', `<p>Try this:</p>${bullets('Sit.', 'Sing.')}`, 'Try this: Sit. Sing.'],
    [
      'a list inside an entry',
      `<p>${WARNING}</p><ul><li>is quiet<ul><li>at night</li></ul></li><li>cries</li></ul>`,
      `${WARNING} is quiet at night; cries`,
    ],
  ])('an introduction and its list are one step: %s', (_, body, step) => {
    expect(stepsOf(`<p>Hum.</p>${body}<p>Sing.</p>`)).toEqual(['Hum.', step, 'Sing.'])
  })

  test('only a link without a list is left out', () => {
    expect(stepsOf("<p>Hum.</p><p><a href='/x'>Read more</a></p>")).toEqual(['Hum.'])
    expect(stepsOf("<p>Read this:</p><p><a href='/x'>More</a></p>")).toEqual(['Read this: More'])
  })

  const expander = '<details><p>Hum.</p></details>'
  test.each([
    ['label, then text', `${DONT}<p>rush</p>`, 'no list right after it'],
    ['label, then an expander', DONT + expander + bullets('rush'), 'no list right after it'],
    ['label, then an empty list', `${DONT}<ul></ul>${bullets('rush')}`, 'no list right after it'],
    ['unknown label', DO.replace('Do<', 'Avoid<') + bullets('rush'), "neither Do nor Don't"],
    ['nothing after a colon', '<p>Contact your GP if:</p>', 'nothing follows'],
    ['a label after a colon', `<p>Try:</p>${DO}${bullets('hum')}`, 'nothing follows'],
    ['an expander after a colon', `<p>Try:</p>${expander}${bullets('hum')}`, 'nothing follows'],
    ['a list after an expander', `<p>Contact your GP if</p>${expander}${bullets('hum')}`, 'nothing before it'],
    ['loose text', `<div>Contact your GP if</div>${bullets('is quiet')}`, 'not in a paragraph'],
    ['blocks inside a paragraph', `<p>Contact your GP if<button><div><p>is quiet</p></div></button></p>`, 'not in a paragraph'],
    ['loose text in a list', '<ul>Never<li>rush</li></ul>', 'not in an entry'],
    ['a table', '<table><tr><td>rush</td></tr></table>', '<table>'],
    ['a quotation', '<blockquote>rush</blockquote>', '<blockquote>'],
  ])('what does not fit is an error naming the section: %s', (_, body, reason) => {
    const { message } = failure(() => stepsOf(body))
    expect(message).toContain('"Chatting"')
    expect(message).toContain(reason)
  })
})

describe('HSE activities', () => {
  const read = (body: string, ...take: string[]) =>
    readPage(hseActivities(picks(...take)), hsePage(body)).activities.map(({ title, steps }) => [title, steps])

  const dont = DONT + bullets('rush', 'shout')
  const marked = ["Don't: rush", "Don't: shout"]
  test.each<[string, string, string[]]>([
    ["Do after Don't", dont + DO + bullets('hum'), [...marked, 'hum']],
    ["plain list after Don't", dont + bullets('clap'), [...marked, 'clap']],
    ["text and a list after Don't", `${dont}<p>Try:</p>${bullets('clap')}`, [...marked, 'Try: clap']],
    ["Do and a plain list after Don't", dont + DO + bullets('hum') + bullets('clap'), [...marked, 'hum', 'clap']],
    ['two pairs', DO + bullets('hum') + dont + DO + bullets('sing') + DONT + bullets('push'), ['hum', ...marked, 'sing', "Don't: push"]],
    ['each list in its own box', `<div><div>${DONT}</div><div>${bullets('rush')}</div></div><div>${DO}${bullets('hum')}</div>`, ["Don't: rush", 'hum']],
    ["a list inside the Don't list", `${DONT}<ul><li>rush</li><ul><li>shout</li></ul></ul>`, marked],
    ['Do not', DONT.replace("Don't", 'Do not') + bullets('rush'), ["Don't: rush"]],
    ['curly Don’t', DONT.replace("Don't", 'Don’t') + bullets('rush'), ["Don't: rush"]],
  ])("only the list of a Don't label is marked: %s", (_, body, expected) => {
    expect(read(`<h2>Chatting</h2>${body}`, 'Chatting')).toEqual([['Chatting', expected]])
    const expander = `<details><summary>Chatting</summary>${body}</details>`
    expect(read(`<h2>Ideas</h2>${expander}`, 'Ideas > Chatting')).toEqual([['Chatting', expected]])
  })

  test.each<[string, string, string[]]>([
    ['text instead of a list', `${DONT}<p>rush</p>`, []],
    ['nothing', `${DONT}<h2>Next</h2><p>Hum.</p>`, []],
    ['nothing at the end of the page', `<p>Hum.</p>${DONT}`, []],
    ['nothing in an expander', `<details><summary>One</summary><p>Hum.</p>${DONT}</details>`, ['Chatting > One']],
    ['both labels before both lists', DO + DONT + bullets('hum') + bullets('rush'), []],
    ['unknown label', DO.replace('Do<', 'Avoid<') + bullets('rush'), []],
  ])('a label without a clear list is an error: %s', (_, body, more) => {
    expect(() => read(`<h2>Chatting</h2><p>Sing.</p>${body}`, 'Chatting', ...more)).toThrow('label')
  })

  describe.each(['Worries', 'If something seems wrong', 'Going backwards', 'A quiet child'])('nothing under "%s" is an activity', (title) => {
    const signs = `<p>Is very quiet.</p>${bullets('never looks up')}`
    const subheading = `<h3>Signs to look for</h3>${signs}`
    const expander = `<details><summary>Signs to look for</summary>${signs}</details>`
    const innerH2 = `<details><summary>More</summary><h2>Signs to look for</h2>${signs}</details>`
    test.each([
      ['subheading', `<h2>${title}</h2>${subheading}`],
      ['expander', `<h2>${title}</h2>${expander}`],
      ['both, and text after', `<h2>${title}</h2><p>Hello.</p>${subheading}${expander}${signs}`],
      ['h2 inside an expander', `<h2>${title}</h2>${innerH2}${signs}`],
      ['expander under an h3', `<h2>Help</h2><h3>${title}</h3>${expander}${signs}`],
      ['expander with the title', `<h2>Help</h2><details><summary>${title}</summary><h2>Signs to look for</h2>${signs}${subheading}</details>`],
      ['labels without a list', `<h2>${title}</h2>${subheading}${DONT}<p>wait</p>`],
    ])('%s', (_, body) => {
      const text = hsePage(`<h2>Before</h2><p>Hum.</p>${body}<h2>After</h2><h3>Clapping</h3><p>Clap.</p>`)
      const take = picks('Before', 'After > Clapping')
      const found = readPage(hseActivities(take), text)
      expect(found.activities.map(({ title, steps }) => [title, steps])).toEqual([['Before', ['Hum.']], ['Clapping', ['Clap.']]])
      expect(found.unlisted.length).toBeGreaterThan(0)
      for (const { name } of found.unlisted) expect(name).toContain(title)
      const left = picks(body.startsWith('<h2>Help') ? 'Help' : title)
      expect(readPage(hseActivities(take, left), text).unlisted).toEqual([])
    })
  })

  test('a warning in a chosen section keeps its introduction', () => {
    const warning = `<p>Contact a doctor if your child:</p>${bullets('never hums back', 'is quiet')}`
    expect(read(`<h2>Chatting</h2><p>Hum.</p>${warning}`, 'Chatting')).toEqual([
      ['Chatting', ['Hum.', 'Contact a doctor if your child: never hums back; is quiet']],
    ])
  })

  test('an odd layout in a section that is not chosen is no error', () => {
    for (const odd of ['<table><tr><td>x</td></tr></table>', DONT, '<p>Try:</p>', 'loose', '<ul>x</ul>']) {
      expect(read(`${odd}<h2>Chatting</h2><p>Hum.</p><h2>Other</h2>${odd}`, 'Chatting')).toEqual([['Chatting', ['Hum.']]])
    }
  })

  test('leaving a section does not hide new ones beside a chosen one', () => {
    const games = '<h2>Games</h2><p>Some games.</p><h3>Box</h3><p>Hide.</p>'
    const page = hseActivities(picks('Games > Box'), picks('Games'))
    expect(readPage(page, hsePage(games)).unlisted).toEqual([])
    expect(readPage(page, hsePage(`${games}<h3>Bag</h3><p>Guess.</p>`)).unlisted).toEqual([
      { name: 'Games > Bag', entry: `"${fingerprint('Games > Bag')}"` },
    ])
  })
})

describe('HSE milestones', () => {
  const LIST = '<p>Your baby may:</p><ul><li>wave 2 months Wiggl</li></ul>'
  /** The page for 2 months with its first milestone list replaced. */
  const read = (list: string, options?: Partial<HseMilestones>) =>
    readPage(hseMilestones([2], options), milestonesPage(['2 months']).replace(LIST, list))
  const movement = (list: string, options?: Partial<HseMilestones>) =>
    read(list, options).milestones.filter(({ area }) => area === 'movement')
  const titles = (list: string, options?: Partial<HseMilestones>) => movement(list, options).map(({ title }) => title)
  const openings = [fingerprint('watch how')]

  test('known introductions are accepted', () => {
    for (const intro of ['Your baby:', 'They may also:', 'They might be able to:', 'Watch how your child:']) {
      expect(movement(`<p>${intro}</p>${bullets('roll')}`, { openings })).toMatchObject([
        { title: 'Roll', description: `Up to 2 months. ${intro}`, age_label: 'Up to 2 months', by: 2 },
      ])
    }
    expect(titles(bullets('roll'))).toEqual(['Roll'])
    for (const sentence of ['Your baby will roll.', 'They’ll roll.', 'Watch how your baby can roll.']) {
      expect(titles(`<p>${sentence}</p>`, { openings })).toEqual([sentence])
    }
  })

  test('unknown wording is named with the code that would accept it', () => {
    for (const text of [`<p>Watch them:</p>${bullets('roll')}`, '<p>Some babies roll.</p>']) {
      const [, code] = /add "([0-9a-f]+)" to intros/.exec(failure(() => read(text)).message)!
      expect(titles(text, { intros: [code!] })).toHaveLength(1)
    }
  })

  test('words before an introduction are accepted only when listed', () => {
    const more = { openings: [...openings, fingerprint('watch how closely'), fingerprint('from week # on')] }
    expect(titles(`<p>Watch how closely your baby:</p>${bullets('roll')}`, more)).toEqual(['Roll'])
    expect(titles('<p>From week 6 on they can roll.</p>', more)).toEqual(['From week 6 on they can roll.'])
    for (const text of [`<p>Watch how your baby:</p>${bullets('roll')}`, '<p>From week 6 on they can roll.</p>']) {
      expect(() => read(text)).toThrow('not known to be about')
    }
  })

  test('a page’s own wording is accepted only when its code is listed', () => {
    const intro = `<p>Your toddler may be able to wave a:</p>${bullets('spoon')}`
    const sentence = 'Your child’s humming will get louder.'
    const options = {
      intros: [fingerprint('your baby may be able to wave a:')],
      subjects: [fingerprint("your baby's humming")],
    }
    expect(titles(intro, options)).toEqual(['Spoon'])
    expect(titles(`<p>${sentence}</p>`, options)).toEqual([sentence])
    for (const text of [intro, `<p>${sentence}</p>`]) expect(() => read(text)).toThrow('not known to be about')
  })

  test('an age is only a heading of a listed form', () => {
    const text = milestonesPage(['2 months']).replace('Up to 2 months', 'Worried at 2 months')
    expect(() => readPage(hseMilestones([2]), text)).toThrow('at 2 months')
    const { milestones } = readPage(hseMilestones([12]), milestonesPage(['1 years']))
    expect(new Set(milestones.map(({ by }) => by))).toEqual(new Set([12]))
  })

  test.each([
    ['unknown introduction', `<p>Ring the nurse if your baby:</p>${bullets('is floppy')}`],
    ['negative introduction', `<p>Your baby may not:</p>${bullets('roll')}`],
    ['introduction without a colon', `<p>Ring the nurse if</p>${bullets('is floppy')}`],
    ['introduction in a link', `<p><a>Read on to find if your baby:</a></p>${bullets('is floppy')}`],
    ['unknown sentence', '<p>Some babies are floppy.</p>'],
    ['negative sentence', '<p>Your baby can’t roll.</p>'],
    ['warning sign', `<p>Your baby:</p>${bullets('doesn’t roll')}`],
    ['advice in a list', `<p>Your baby may:</p>${bullets('contact your GP')}`],
    ['label', DONT + bullets('rush')],
    ['table', '<table><tr><td>roll</td></tr></table>'],
  ])('anything else is an error: %s', (_, text) => {
    expect(() => read(LIST + text)).toThrow('Up to 2 months > Wiggling')
  })

  test('advice ends the age', () => {
    const advice = `<p>Contact your GP if your baby:</p>${bullets('is floppy')}`
    expect(() => read(LIST + advice)).toThrow('language at 2 months')
    const text = milestonesPage(['2 months']).replace('<p>Read on', `${advice}${LIST}<p>Read on`)
    expect(readPage(hseMilestones([2]), text).milestones).toHaveLength(4)
  })

  test('an area heading below medical advice is not read', () => {
    const text = milestonesPage(['2 months']).replace('<p>Contact your GP', `<h3>Wiggling</h3>${bullets('is floppy')}<p>Contact your GP`)
    const { milestones, unlisted } = readPage(hseMilestones([2]), text)
    expect([milestones.length, unlisted]).toEqual([4, []])
    expect(milestones.map(({ title }) => title)).not.toContain('Is floppy')
  })

  test('a new section is named', () => {
    expect(read(LIST).unlisted).toEqual([])
    const more = `${LIST}<h3>Naps</h3><p>Dozing.</p>`
    const { milestones, unlisted } = read(more)
    expect([milestones.length, unlisted]).toEqual([4, [{ name: 'Up to 2 months > Naps', entry: `"${fingerprint('Naps')}"` }]])
    expect(read(more, { leave: picks(MEDICAL, 'Naps') }).unlisted).toEqual([])
  })
})

describe('CDC', () => {
  const SOCIAL = '<ul><li>Made-up social</li></ul>'
  const SECTION = `${CDC_TITLE} > Made-up social milestones`
  const read = (text: string, leave: CodePick[] = []) => readPage(cdcChecklist({ leave }), text)
  /** The social milestones, and what is said to be left out, with `more` after their first list. */
  const underSocial = (more: string) => {
    const { milestones, leftOut } = read(CDC_PAGE.replace(SOCIAL, SOCIAL + more))
    return [
      milestones.filter(({ area }) => area === 'social').map(({ title }) => title),
      leftOut.filter(({ section }) => section === SECTION).map(({ text }) => text),
    ]
  }

  test('four areas and the tips', () => {
    const { milestones, activities, unlisted } = read(CDC_PAGE)
    expect(unlisted.map(({ name }) => name)).toEqual([`${CDC_TITLE} > Elsewhere`])
    expect(read(CDC_PAGE, picks('elsewhere')).unlisted).toEqual([])
    expect(milestones.map(({ area, by }) => [area, by])).toEqual([['social', 6], ['language', 6], ['cognitive', 6], ['movement', 6]])
    expect(activities).toEqual([{ title: CDC_TIPS, age_months: { from: 6, to: 8 }, steps: ['Made-up tip one.', 'Made-up tip two.'] }])
  })

  test('one entry names the tips of every age', () => {
    expect(read(CDC_PAGE.replace(CDC_TIPS, 'Fun for a 18-Month-Old')).activities[0]!.title).toBe('Fun for a 18-Month-Old')
  })

  test('every block under a milestone heading is read', () => {
    const more =
      '<p>Your baby may also:</p><ul><li>clap</li></ul><p>Your baby will hum.</p>' +
      '<div><p>They can:</p></div><ol><li>point</li></ol>'
    expect(underSocial(more)).toEqual([['Made-up social', 'Clap', 'Your baby will hum.', 'Point'], []])
  })

  test.each<[string, string, string[]]>([
    ['unknown introduction', '<p>Ask a helper if your baby:</p><ul><li>is quiet</li></ul>', ['Ask a helper if your baby: is quiet']],
    ['unknown sentence', '<p>Some babies hum.</p>', ['Some babies hum.']],
    ['only a link', '<p><a href="/x">A film</a></p>', ['A film']],
    ['a link worded like a milestone', '<p><a href="/x">They will sing</a></p>', ['They will sing']],
    ["a Don't list and a plain list after it", DONT + bullets('rush') + bullets('shout'), ["Don't: rush", 'shout']],
  ])('what cannot be read is left out and said: %s', (_, more, left) => {
    expect(underSocial(`${more}<p>Your baby may:</p><ul><li>clap</li></ul>`)).toEqual([['Made-up social', 'Clap'], left])
  })

  test('nothing from medical advice on is read', () => {
    expect(
      underSocial('<p>Contact a doctor if your baby:</p><ul><li>is floppy</li></ul><p>Your baby may:</p><ul><li>clap</li></ul>'),
    ).toEqual([['Made-up social'], ['Contact a doctor if your baby: is floppy', 'Your baby may: clap']])
  })

  test('a warning sign or an odd layout in a later block is an error', () => {
    for (const more of ['<p>Your baby may:</p><ul><li>Doesn’t smile</li></ul>', '<table><tr><td>clap</td></tr></table>']) {
      expect(() => underSocial(more)).toThrow('Made-up social milestones')
    }
  })

  const PICTURE = '<figure><img src="x" alt="Made-up picture"></figure>'
  const SEEN = '(picture: Made-up picture)'
  const CAPTIONED = '<figure><figcaption>Made-up caption</figcaption></figure>'
  const HUM = 'Your baby will hum.'
  test.each<[string, string, string[], string[]]>([
    ['aside', '<aside><h2>Boxed</h2><p>Made-up aside.</p></aside>', [], ['Boxed Made-up aside.']],
    ['nav', '<nav><ul><li>Made-up way on</li></ul></nav>', [], ['Made-up way on']],
    [
      'figure and caption',
      '<figure><img src="x" alt="Made-up picture"><figcaption>Made-up caption</figcaption></figure>',
      [],
      ['Made-up caption (picture: Made-up picture)'],
    ],
    ['figure without words', '<figure><img src="x"></figure>', [], ['(a <figure> with no text)']],
    ['in a box', '<div><aside>Made-up aside.</aside></div>', [], ['Made-up aside.']],
    ['inside a list', `<ul><li>clap</li>${CAPTIONED}</ul>`, ['Clap'], ['Made-up caption']],
    ['in a link', `<a href='/x'>${PICTURE}</a>`, [], [SEEN]],
    ['in a paragraph without text', '<p><figure><img></figure></p>', [], ['(a <figure> with no text)']],
    ['caption in a paragraph', `<p>${CAPTIONED}</p>`, [], ['Made-up caption']],
    ['in a paragraph with text', `<p>${HUM}${PICTURE}</p>`, [HUM], [SEEN]],
    ['in a list entry', `<ul><li>clap${PICTURE}</li></ul>`, ['Clap'], [SEEN]],
    ['caption in a list entry', `<ul><li>clap${CAPTIONED}</li></ul>`, ['Clap'], ['Made-up caption']],
    ['deep in a list entry', '<ul><li><div><span>clap</span><aside>Made-up aside.</aside></div></li></ul>', ['Clap'], ['Made-up aside.']],
    ['a whole list entry', `<ul><li>${PICTURE}</li><li>clap</li></ul>`, ['Clap'], [SEEN]],
    ['scripts, which say nothing', '<script>var x;</script><style>p {}</style>', [], []],
  ])('what is skipped under a milestone heading is said: %s', (_, more, titles, left) => {
    expect(underSocial(more)).toEqual([['Made-up social', ...titles], left])
  })

  const ASIDE = '<aside>Made-up aside.</aside>'
  test.each<[string, string, string, string, boolean]>([
    ['smaller heading', `<h3>Extra</h3>${ASIDE}`, 'Extra', 'Made-up aside.', false],
    ['expander', `<details><summary>More</summary>${PICTURE}</details>`, 'More', SEEN, false],
    ['two levels down', `<h3>Extra</h3><h4>Deeper</h4>${ASIDE}`, 'Extra > Deeper', 'Made-up aside.', false],
    ['beside ordinary text', `<h3>Extra</h3><p>Made-up words.</p>${ASIDE}`, 'Extra', 'Made-up aside.', true],
    ['nested below', '<h3>Extra</h3><p><figure><img></figure></p>', 'Extra', '(a <figure> with no text)', false],
  ])('what is skipped below a milestone heading is said, unless set aside: %s', (_, more, below, text, isNew) => {
    const page = CDC_PAGE.replace(SOCIAL, SOCIAL + more)
    const section = `${SECTION} > ${below}`
    const found = read(page)
    expect(found.leftOut).toContainEqual({ section, text })
    expect(found.unlisted.some(({ name }) => name === section)).toBe(isNew)
    const name = ['Made-up social milestones', ...below.split(' > ')].map(shape).join(' > ')
    const again = read(page, picks(name))
    expect([...again.leftOut.map(({ section }) => section), ...again.unlisted.map(({ name }) => name)]).not.toContain(section)
  })

  test('what is skipped elsewhere is not said', () => {
    const { leftOut } = read(CDC_PAGE.replace('<h2>Elsewhere</h2>', `<h2>Elsewhere</h2>${ASIDE}`))
    expect(leftOut.map(({ text }) => text)).not.toContain('Made-up aside.')
  })

  test('a missing part is an error that names what is new', () => {
    for (const gone of ['cognitive milestones', CDC_TIPS]) {
      const { unlisted } = failure(() => read(CDC_PAGE.replace(gone, 'Other')))
      expect(unlisted.map(({ name }) => name).join(' ')).toContain('Other')
    }
  })

  test('tips with an introduced list stay whole', () => {
    const more = '<p>Ask the doctor if your baby:</p><ul><li>is quiet</li><li>is floppy</li></ul>'
    expect(read(CDC_PAGE.replace('<h2>Elsewhere', `${more}<h2>Elsewhere`)).activities[0]!.steps).toEqual([
      'Made-up tip one.', 'Made-up tip two.', 'Ask the doctor if your baby: is quiet; is floppy',
    ])
  })

  test('tips below another heading or with another title are not used', () => {
    expect(() => read(CDC_PAGE.replace(`<h2>${CDC_TIPS}`, `<h2>Worries</h2><h3>${CDC_TIPS}`))).toThrow('sections of tips')
    expect(() => read(CDC_PAGE.replace(CDC_TIPS, 'Fun things if worried'))).toThrow('sections of tips')
  })

  test('only a list that is about milestones is read', () => {
    expect(read(CDC_PAGE.replace(SOCIAL, `<p>Your baby may:</p>${SOCIAL}`)).milestones[0]!.title).toBe('Made-up social')
    for (const list of [`<p>Ask the doctor if your baby:</p>${SOCIAL}`, '<ul><li>Doesn’t smile</li></ul>', '']) {
      expect(() => read(CDC_PAGE.replace(SOCIAL, list))).toThrow('Made-up social milestones')
    }
    const twice = `<h2>Further social milestones</h2>${SOCIAL}<h2>Elsewhere`
    expect(() => read(CDC_PAGE.replace('<h2>Elsewhere', twice))).toThrow('more than one section of social')
  })
})

describe('NHS', () => {
  test('text is kept as it is, with the age the page gives', () => {
    const { activities, unlisted } = readPage(nhs(), nhsPage())
    expect(unlisted).toEqual([])
    expect(activities).toEqual([
      {
        title: 'Humming from 4 months', age_months: { from: 4, to: 36 }, age_label: 'Humming from 4 months',
        steps: ['Hum along:', 'quietly', 'loudly'], description: 'Made-up play',
      },
      {
        title: 'Tummy games', age_months: { from: 0, to: 12 }, age_label: 'For babies (the page gives no age in months)',
        steps: ['Lie down together.'], description: 'Made-up play',
      },
      {
        // Only a link to the page it is on.
        title: 'Video: clapping (6 to 30 months)', age_months: { from: 6, to: 30 }, age_label: '6 to 30 months',
        steps: ['A made-up helper claps.'], description: 'Made-up play', video_url: NHS_URL,
      },
    ])
    const titled = readPage(nhs({ titled: true, area: 'movement' }), nhsPage()).activities[1]!
    expect([titled.title, titled.description, titled.area]).toEqual(['Made-up play: Tummy games', undefined, 'movement'])
  })

  test('a video gives only a link', () => {
    const page = nhsPage().replace('<video></video>', '<video src="/v.mp4" poster="/p.jpg"></video>')
    expect(JSON.stringify(readPage(nhs(), page))).not.toMatch(/\.mp4|\.jpg|Media last reviewed/)
  })

  test('a new section or video is named as it can be listed, and not used', () => {
    const more =
      '<section><h2>Baby’s spoons</h2><p>Tap.</p></section>' +
      '<section><div class="app-brightcove-video"><h2>Video: taps</h2><p>Taps.</p></div></section>'
    const { activities, unlisted } = readPage(nhs(), nhsPage(more))
    expect(JSON.stringify(activities)).not.toContain('Tap')
    expect(unlisted).toEqual([
      { name: 'Baby’s spoons', entry: `{ heading: "Baby's spoons" }` },
      { name: 'Video: taps', entry: '{ heading: "Video: taps", video: true }' },
    ])
    const leave = [{ heading: 'Toy warnings' }, { heading: "Baby's spoons" }, { heading: 'Video: taps', video: true }]
    expect(readPage(nhs({ leave }), nhsPage(more)).unlisted).toEqual([])
  })

  const twice = '<section><h2>Tummy games</h2><p>Again.</p></section>'
  const asVideo = '<section><div class="app-brightcove-video"><h2>Tummy games</h2><p>x</p></div></section>'
  test.each([
    ['section gone', nhsPage().replace('Tummy games', 'Other games'), 'section "Tummy games" is missing'],
    ['there twice', nhsPage(twice), 'section "Tummy games" is there more than once'],
    ['only as a video', nhsPage(asVideo).replace('<h2>Tummy games</h2><p>Lie', '<h2>Other</h2><p>Lie'), 'section "Tummy games" is missing'],
    ['video renamed', nhsPage().replace('Video: clapping', 'Video: tapping'), 'video "Video: clapping (6 to 30 months)" is missing'],
    ['video box gone', nhsPage().replace('app-brightcove-video', 'other'), 'is missing'],
    ['odd layout', nhsPage().replace('<p>Lie down together.</p>', '<table><tr><td>x</td></tr></table>'), '<table>'],
    ['no article', '<html><body><h1>New</h1></body></html>', 'article text was not found'],
  ])('a missing or unreadable part is an error: %s', (_, page, reason) => {
    expect(failure(() => readPage(nhs(), page)).message).toContain(reason)
  })

  test('case, spaces, quotes and dashes do not matter, but words do', () => {
    const reader = nhs({ take: [{ heading: `Baby's "peek-a-boo" - a game`, ages: [0, 12] }], leave: [] })
    const heading = 'BABY\u2019S  \u201cpeek\u2011a\u2011boo\u201d\u00a0\u2013\n a game'
    const page = `<h1>P</h1><article><h2>${heading}</h2><p>Hide.</p></article>`
    expect(readPage(reader, page).activities[0]!.steps).toEqual(['Hide.'])
    expect(() => readPage(reader, page.replace('a game', 'one game'))).toThrow('is missing')
  })
})

describe('MedlinePlus', () => {
  test('only the summary is kept, whole', () => {
    expect(readPage(medline, MEDLINE_PAGE).notes).toEqual([
      {
        title: 'Made-up development',
        age_months: { from: 0, to: 12 },
        body: ['Made-up areas:', ['Wiggling - a little', 'Chatter - a lot'], 'Made-up: babies differ.'],
      },
    ])
  })

  test('a page without its summary, or with an odd one, is an error', () => {
    expect(() => readPage(medline, MEDLINE_PAGE.replace('topic-summary', 'other'))).toThrow('summary was not found')
    expect(() => readPage(medline, MEDLINE_PAGE.replace('<p>Made-up areas:</p>', 'Loose'))).toThrow('not in a paragraph')
    expect(() => readPage(medline, MEDLINE_PAGE.replace('<p>Made-up areas:</p>', '<table></table>'))).toThrow('<table>')
  })
})
