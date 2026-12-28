import type { Area } from '../shared/content.ts'
import type { HseMilestones } from './readers/hse.ts'
import type { SourcePage } from './readers/index.ts'
import type { CodePick } from './readers/types.ts'

/**
 * Where the information comes from. This is the one list to add to or change.
 *
 * Every site in SITES is used, in that order. One that cannot be fetched or read keeps what it gave
 * the last time. A site is listed only if a program can fetch it and its terms do not forbid reuse;
 * the others are links only, in web/content/links.json.
 *
 * A site's `key` starts the id of every item from it, so never change or reuse it. A page with a
 * layout that update/readers/ does not know needs a new reader.
 *
 * This file is public. Sections of NHS pages are listed by their headings, because the NHS licence
 * allows that. No other source's wording may be here: its sections are listed by a code, the
 * fingerprint of the words, with a short label of ours.
 *
 * Only chosen sections are used. When the updater says a page has a new one, read it on the page,
 * then list it as the updater prints it: in `take` if it tells a parent what to do, in `leave` if
 * not (warning signs, for example). A code goes in { label: '<label>', code: '<code>' }, labelled
 * like the others and never with the page's words. An NHS heading in `take` also needs its ages, in
 * months, and `says` if the page gives them (update/readers/types.ts).
 *
 * No dates are kept here: the updater notes the day it fetches each page.
 */

export interface Site {
  key: string
  name: string
  pages: SourcePage[]
  /** What the terms require beside each item; "{DDMMYY}" is the day it was fetched. */
  attribution?: string
  licence?: string
  licenceUrl?: string
  note?: string
}

const NHS_PLAY = 'https://www.nhs.uk/baby/babys-development/play-and-learning/'

// Headings below: Information from the NHS website, licensed under the Open Government
// Licence v3.0, https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/
//
// Terms: https://www.nhs.uk/our-policies/terms-and-conditions/
// - Section 3.3: the website's content is under that licence, except where stated.
// - Section 3.5: not logos, nor pictures and videos of people. None are copied: a video is only a
//   link to the NHS page it is on.
// - Section 3.6 (a): the words in `attribution` and `licence`, the date form "DDMMYY", and the
//   links to the page and to the licence.
// - Section 1.4: the website is for people who live in England. `note` says so.
// Exceptions: the page "content-not-licensed-for-re-use/" below the terms. It lists
// /best-start-in-life/, which is only linked, and none of the pages used here.
export const NHS: Site = {
  key: 'nhs',
  name: 'NHS website',
  pages: [
    {
      kind: 'nhs',
      url: `${NHS_PLAY}help-your-baby-learn-to-talk/`,
      area: 'language',
      titled: true,
      take: [
        { heading: '0 to 6 months', ages: [0, 6], says: 0 },
        { heading: '6 to 12 months', ages: [6, 12], says: 0 },
        { heading: '12 to 18 months', ages: [12, 18], says: 0 },
        { heading: '18 to 24 months', ages: [18, 24], says: 0 },
        { heading: '2 to 3 years', ages: [24, 36], says: 0 },
        {
          heading: 'Video: when will my child start talking? (1 to 2-and-a-half years)',
          ages: [12, 30],
          says: 0,
          video: true,
        },
      ],
      leave: [
        { heading: 'Think your child may have a speech or language problem?' },
        { heading: 'How to help your bilingual child' },
      ],
    },
    {
      kind: 'nhs',
      url: `${NHS_PLAY}baby-and-toddler-play-ideas/`,
      take: [
        { heading: 'Play ideas at any age > Playing with water', ages: [0, 36], says: 1 },
        { heading: 'Play ideas at any age > Reading to your baby', ages: [0, 36], says: 1 },
        { heading: 'Play ideas from 4 months', ages: [4, 36], says: 0 },
        { heading: 'Play ideas from 18 months > Drawing and painting', ages: [18, 36], says: 1 },
        { heading: 'Play ideas from 18 months > Sock puppets', ages: [18, 36], says: 1 },
        { heading: 'Play ideas from 18 months > Walking', ages: [18, 36], says: 1 },
        { heading: 'Play ideas from 24 months > Dressing up', ages: [24, 36], says: 1 },
        { heading: 'Play ideas from 30 months > Junk modelling', ages: [30, 36], says: 1 },
        { heading: 'Video: How can I help my baby learn and develop?', ages: [0, 12], video: true },
      ],
      leave: [
        { heading: 'Ideas to help your child play and learn' },
        { heading: 'Play ideas from 24 months > TV and screen time' },
        { heading: 'Toy safety' },
        { heading: 'Toys for children with special needs' },
      ],
    },
    {
      kind: 'nhs',
      url: `${NHS_PLAY}keep-baby-or-toddler-active/`,
      area: 'movement',
      take: [
        { heading: 'Ways to get your baby moving', ages: [0, 12] },
        { heading: 'Why tummy time is important', ages: [0, 12] },
        { heading: 'Physical activity for toddlers', ages: [12, 36] },
        {
          heading: 'Video: how active should my child be? (6 to 30 months)',
          ages: [6, 30],
          says: 0,
          video: true,
        },
      ],
      leave: [
        { heading: 'Baby bouncers, walkers and seats' },
        { heading: 'Enjoy being active together' },
        { heading: 'Activity for young children with a disability' },
        { heading: 'Coping with a very active toddler' },
        { heading: 'Does my child have attention deficit hyperactivity disorder (ADHD)?' },
      ],
    },
  ],
  attribution: 'Information from the NHS website, as at {DDMMYY}',
  licence:
    'Information from the NHS website is licensed under the Open Government Licence v3.0',
  licenceUrl: 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/',
  note: 'Written for people who live in England.',
}

const MEDLINE = 'https://medlineplus.gov/'

// Terms: https://medlineplus.gov/about/using/usingcontent/
// - "Content that is not copyrighted" lists the summaries on health topic pages, and gives the
//   words in `attribution`.
// - "Copyrighted content" lists the encyclopedia. Nothing but the summaries is read: no
//   encyclopedia text, pictures or videos.
export const MEDLINEPLUS: Site = {
  key: 'medlineplus',
  name: 'MedlinePlus, National Library of Medicine',
  pages: [
    { kind: 'medlineplus', url: `${MEDLINE}infantandnewborndevelopment.html`, ages: [0, 12] },
    { kind: 'medlineplus', url: `${MEDLINE}toddlerdevelopment.html`, ages: [12, 36] },
  ],
  attribution: 'Source: MedlinePlus, National Library of Medicine',
}

const HSE_CHECKS = 'https://www2.hse.ie/babies-children/checks-milestones/'
const HSE_TALK = `${HSE_CHECKS}communication-development/`
const HSE_SOCIAL = `${HSE_CHECKS}social-emotional-behavioural/`

// CDC (United States) is not listed: www.cdc.gov answers programs with HTTP 403, so its terms could
// not be read. It is only linked, in web/content/links.json. update/readers/cdc.ts was written
// without sight of its pages: check it against them before listing CDC here.

// How codes are made. A code is `fingerprint(words)` from update/readers/sections.ts, with the
// words as they are on the page. "Simplified" means that `plain` in update/readers/milestones.ts
// was used on them first: small letters, straight apostrophes, and one spelling for "your baby",
// "your child" and "your toddler". Each can be checked by making the code again from the page.
// tests/fixtures/hse-codes.json records them all, and a test names any that is lost here.

// The heading that starts an age on the milestone pages, and the months in one of its units: month,
// months, year, years.
// Code: the heading, with its number written as "#".
const HSE_AGE_HEADINGS: Record<string, number> = {
  f2599e993a08: 1,
  '10cfcbc3196c': 1,
  '33694503f071': 12,
  '2e80577e04b5': 12,
}

// The headings of the milestone lists, and the area each belongs to.
// Code: the heading.
const HSE_AREAS: Record<string, Area> = {
  '524e96a6805b': 'movement',
  f41fe68a6490: 'movement',
  '84f4116faaee': 'language',
  '836307481051': 'social',
  f874444a9321: 'cognitive',
}

// The section of each age that lists warning signs: looked at and never used.
// Code: the heading below the age, as the page has it.
const HSE_WARNING_SIGNS: CodePick[] = [{ label: 'warning signs', code: '8ddec10b6807' }]

// Whole introductions to a list of milestones.
// Code: the introduction, simplified.
const HSE_INTROS = ['aec248ab75c4']

// What a sentence about a milestone may be about, besides the child.
// Code: the words before "may", "can" or "will", simplified.
const HSE_SUBJECTS = ['d772f69562d9', '60271354a551', '9743134d9ac6', 'bb2a008b0322']

// Words that may come before an introduction or a sentence about a milestone.
// Code: those words, simplified, with each number written as "#".
// The last two are an age range in years and one in months.
const HSE_OPENINGS = [
  '97bdf9f33c7d',
  '91524d72b3f1',
  '4b281639f16f',
  '70c9133f2a21',
  '65b569c755bc',
  '09d6ac12c081',
]

// How a paragraph starts that only points to another page.
// Code: its first four words, simplified.
const HSE_POINTERS = ['1676c58e4e70', '132ec35b5ce9']

/** `expect`: the ages (months) the page must have, or it counts as partial. */
const hseMilestones = (page: string, expect: number[]): HseMilestones => ({
  kind: 'hse-milestones',
  url: `${HSE_CHECKS}developmental-milestones/${page}/`,
  expect,
  ageHeadings: HSE_AGE_HEADINGS,
  areas: HSE_AREAS,
  leave: HSE_WARNING_SIGNS,
  intros: HSE_INTROS,
  subjects: HSE_SUBJECTS,
  openings: HSE_OPENINGS,
  pointers: HSE_POINTERS,
})

// Talking, 0-12 months: the sections with things to do.
const HSE_TALK_0_12_USED: CodePick[] = [
  { label: 'talking, 0-12 months, part 1', code: '632e14902561' },
  { label: 'talking, 0-12 months, part 2', code: 'bba0e505631c' },
  { label: 'talking, 0-12 months, part 3', code: '9cc8cea4cb7a' },
  { label: 'talking, 0-12 months, part 4', code: 'f1fc2a22e36e' },
  { label: 'talking, 0-12 months, part 5', code: '2e27a96d7942' },
  { label: 'talking, 0-12 months, part 6', code: '50c9694ff4fe' },
  { label: 'talking, 0-12 months, part 7', code: '6b45977679fe' },
  { label: 'talking, 0-12 months, part 8', code: '6a776ce1629f' },
  { label: 'talking, 0-12 months, part 9', code: '76a553f62372' },
]

// The same page: looked at and not used.
const HSE_TALK_0_12_LEFT: CodePick[] = [
  { label: 'talking, 0-12 months, aside 1', code: '1f3c2af29f9d' },
]

// Talking, 12-24 months: the sections with things to do.
const HSE_TALK_12_24_USED: CodePick[] = [
  { label: 'talking, 12-24 months, part 1', code: '9a0f65f6e18f' },
  { label: 'talking, 12-24 months, part 2', code: 'ea2b69580981' },
  { label: 'talking, 12-24 months, part 3', code: 'b9e86bc273e1' },
  { label: 'talking, 12-24 months, part 4', code: 'ca239edec3c1' },
  { label: 'talking, 12-24 months, part 5', code: 'eab0f73a4b3c' },
  { label: 'talking, 12-24 months, part 6', code: 'b3d16d68ece1' },
  { label: 'talking, 12-24 months, part 7', code: 'fd17eff369cd' },
  { label: 'talking, 12-24 months, part 8', code: '45c935eae1d5' },
  { label: 'talking, 12-24 months, part 9', code: '477ff7a5b6ee' },
  { label: 'talking, 12-24 months, part 10', code: '161089b0c3f3' },
  { label: 'talking, 12-24 months, part 11', code: '5ecbd6d363a9' },
  { label: 'talking, 12-24 months, part 12', code: 'de158824222d' },
  { label: 'talking, 12-24 months, part 13', code: 'bc8c9619bcc1' },
  { label: 'talking, 12-24 months, part 14', code: '258b028166a2' },
  { label: 'talking, 12-24 months, part 15', code: '375fa2856678' },
  { label: 'talking, 12-24 months, part 16', code: '07798b29d21e' },
  { label: 'talking, 12-24 months, part 17', code: '007bf6ef9324' },
  { label: 'talking, 12-24 months, part 18', code: '44998ab2b0e4' },
  { label: 'talking, 12-24 months, part 19', code: '6a776ce1629f' },
  { label: 'talking, 12-24 months, part 20', code: '76a553f62372' },
  { label: 'talking, 12-24 months, part 21', code: 'c20d07ba6bac' },
  { label: 'talking, 12-24 months, part 22', code: '04eb1c0b99de' },
]

// The same page: looked at and not used.
const HSE_TALK_12_24_LEFT: CodePick[] = [
  { label: 'talking, 12-24 months, aside 1', code: '1f3c2af29f9d' },
]

// Talking, 24-60 months: the sections with things to do.
const HSE_TALK_24_60_USED: CodePick[] = [
  { label: 'talking, 24-60 months, part 1', code: '07c33ebc02e4' },
  { label: 'talking, 24-60 months, part 2', code: '124069f2f316' },
  { label: 'talking, 24-60 months, part 3', code: 'bc8c9619bcc1' },
  { label: 'talking, 24-60 months, part 4', code: 'b8de5d2f0534' },
  { label: 'talking, 24-60 months, part 5', code: '34099ba4a164' },
  { label: 'talking, 24-60 months, part 6', code: 'bb02b767b570' },
  { label: 'talking, 24-60 months, part 7', code: '1b3c6a53dde9' },
  { label: 'talking, 24-60 months, part 8', code: '5657969f1aca' },
  { label: 'talking, 24-60 months, part 9', code: '5b3c46f141b7' },
  { label: 'talking, 24-60 months, part 10', code: '944bc488b9f1' },
  { label: 'talking, 24-60 months, part 11', code: 'f0c0657d8328' },
  { label: 'talking, 24-60 months, part 12', code: '638cc960611c' },
  { label: 'talking, 24-60 months, part 13', code: '7d5dae4bef96' },
  { label: 'talking, 24-60 months, part 14', code: '8d5a85cd4721' },
  { label: 'talking, 24-60 months, part 15', code: '25084e4d8681' },
  { label: 'talking, 24-60 months, part 16', code: '2fb0e872a3e9' },
  { label: 'talking, 24-60 months, part 17', code: '4b119543419c' },
  { label: 'talking, 24-60 months, part 18', code: 'ef905cc4fb9c' },
  { label: 'talking, 24-60 months, part 19', code: 'c20d07ba6bac' },
  { label: 'talking, 24-60 months, part 20', code: 'beefddd0b083' },
  { label: 'talking, 24-60 months, part 21', code: '4186411c51dc' },
  { label: 'talking, 24-60 months, part 22', code: '76a553f62372' },
]

// The same page: looked at and not used.
const HSE_TALK_24_60_LEFT: CodePick[] = [
  { label: 'talking, 24-60 months, aside 1', code: '1f3c2af29f9d' },
  { label: 'talking, 24-60 months, aside 2', code: 'a99c43277e8e' },
]

// Social, 0-12 months: the sections with things to do.
const HSE_SOCIAL_0_12_USED: CodePick[] = [
  { label: 'social, 0-12 months, part 1', code: '1961afbf5d07', ages: [0, 2] },
  { label: 'social, 0-12 months, part 2', code: '5f6721a34358', ages: [3, 6] },
  { label: 'social, 0-12 months, part 3', code: 'f794cdc853e2', ages: [6, 12] },
  { label: 'social, 0-12 months, part 4', code: '09a7b6b08b93', ages: [6, 12] },
  { label: 'social, 0-12 months, part 5', code: 'e10cd1211cef', ages: [6, 12] },
]

// The same page: looked at and not used.
const HSE_SOCIAL_0_12_LEFT: CodePick[] = [
  { label: 'social, 0-12 months, aside 1', code: '2e5ba8049aac' },
]

// Social, 12-24 months: the sections with things to do.
const HSE_SOCIAL_12_24_USED: CodePick[] = [
  { label: 'social, 12-24 months, part 1', code: '9886343d3292' },
]

// Social, 24-60 months: the sections with things to do.
const HSE_SOCIAL_24_60_USED: CodePick[] = [
  { label: 'social, 24-60 months, part 1', code: '63e8f7e263aa' },
  { label: 'social, 24-60 months, part 2', code: '2f90dde0ca43', ages: [36, 60] },
  { label: 'social, 24-60 months, part 3', code: 'cf6cad0be47f' },
  { label: 'social, 24-60 months, part 4', code: '6a3299d544f2' },
  { label: 'social, 24-60 months, part 5', code: 'cc716fb2a04c' },
]

// The same page: looked at and not used.
const HSE_SOCIAL_24_60_LEFT: CodePick[] = [
  { label: 'social, 24-60 months, aside 1', code: '4f159aedd568' },
  { label: 'social, 24-60 months, aside 2', code: 'fd4ff87758a4' },
]

// Terms: https://www2.hse.ie/disclaimer/, linked from the foot of each page used. It neither allows
// nor forbids reuse and asks for no particular credit; no other reuse terms were found on the site.
// So the name, page and fetch day are shown, and what is fetched stays in the local data folder.
export const HSE: Site = {
  key: 'hse',
  name: 'HSE, Health Service Executive (Ireland)',
  pages: [
    hseMilestones('0-6-months', [1, 2, 3, 4, 5, 6]),
    hseMilestones('7-12-months', [7, 8, 9, 10, 11, 12]),
    hseMilestones('1-2-years', [14, 16, 20, 24]),
    hseMilestones('3-5-years', [36, 48, 60]),
    {
      kind: 'hse-activities',
      url: `${HSE_TALK}0-12-months/`,
      ages: [0, 12],
      area: 'language',
      take: HSE_TALK_0_12_USED,
      leave: HSE_TALK_0_12_LEFT,
    },
    {
      kind: 'hse-activities',
      url: `${HSE_TALK}12-24-months/`,
      ages: [12, 24],
      area: 'language',
      take: HSE_TALK_12_24_USED,
      leave: HSE_TALK_12_24_LEFT,
    },
    {
      kind: 'hse-activities',
      url: `${HSE_TALK}communication-development-2-5-years/`,
      ages: [24, 60],
      area: 'language',
      take: HSE_TALK_24_60_USED,
      leave: HSE_TALK_24_60_LEFT,
    },
    {
      kind: 'hse-activities',
      url: `${HSE_SOCIAL}support-your-childs-development-from-0-to-12-months/`,
      ages: [0, 12],
      area: 'social',
      take: HSE_SOCIAL_0_12_USED,
      leave: HSE_SOCIAL_0_12_LEFT,
    },
    {
      kind: 'hse-activities',
      url: `${HSE_SOCIAL}support-your-childs-development-from-1-to-2-years/`,
      ages: [12, 24],
      area: 'social',
      take: HSE_SOCIAL_12_24_USED,
    },
    {
      kind: 'hse-activities',
      url: `${HSE_SOCIAL}support-your-childs-development-from-2-to-5-years/`,
      ages: [24, 60],
      area: 'social',
      take: HSE_SOCIAL_24_60_USED,
      leave: HSE_SOCIAL_24_60_LEFT,
    },
  ],
}

export const SITES = [NHS, MEDLINEPLUS, HSE]
