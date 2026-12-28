import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { AREAS, includesAge, type Activity, type Content, type ContentAnswer, type Milestone } from '../../../shared/content.ts'
import { ageState, milestoneLink } from '../../../shared/milestones.ts'
import { ageText, LAST_MONTH } from '../../components/ages.ts'
import { nothingFetched } from '../../components/Gaps.tsx'
import { Page, Problem, titleMeta } from '../../components/Page.tsx'
import { NO_VIDEO, NoteCard, Notice, OtherSources, TOO_OLD } from '../../components/Sourced.tsx'
import { ItemSource, OutsideLink } from '../../components/Sources.tsx'
import { useContent } from '../../data/content.ts'
import { useProfile } from '../../data/profile.ts'
import { useTicks } from '../../data/ticks.ts'
import styles from './page.module.css'
import screen from './screen.tsx'

export const meta = () => titleMeta(screen.title)

// The rest of a longer list folds away under "Show more".
const SHOWN_EXPECTED = 5
const SHOWN_IDEAS = 3
const COMING_UP = 3

/** What to expect at the baby's age, what is next, how to help. */
export default function Now() {
  const [profile, content, ticks] = [useProfile(), useContent(), useTicks()]
  if (!profile.data || !content.data || !ticks.data) {
    const failed = [profile, content, ticks].find(({ data, error }) => !data && error)
    return <Page title={screen.title}><Problem error={failed?.error ?? null} /></Page>
  }

  const { name, age } = profile.data
  const months = age?.months ?? null
  const ticked = new Set(ticks.data.listed.map(({ id }) => id))
  const guide = months === null ? null : pick(content.data, months, ticked)
  const cited = guide ? [...guide.expected, ...guide.ahead, ...guide.ideas, ...guide.notes].map(({ source }) => source) : []
  return (
    <Page title={screen.title} cited={cited} fetching={content.data.fetching}>
      <div className={styles.now}>
        <section className="card">
          <h2>{name || 'Your baby'}</h2>
          <p>{age?.text ?? 'Add a birth date or due date to see the age.'}</p>
          <p><Link to="/settings">Edit profile</Link></p>
        </section>
        <Missing content={content.data} months={months} />
        {guide ? <Guide {...guide} ticked={ticked} /> : <AskBirthDate />}
        <OtherSources links={content.data.links} />
      </div>
    </Page>
  )
}

/** What fits a baby of `months`. */
const pick = ({ milestones, activities, notes }: Content, months: number, ticked: Set<string>) => ({
  notes: notes.filter(({ age }) => includesAge(age, months)),
  expected: milestones.filter(({ age }) => ageState(age, months) === 'now'),
  // Content is sorted by age, so the first ones are the next ones.
  ahead: milestones.filter(({ id, age }) => ageState(age, months) === 'ahead' && !ticked.has(id)).slice(0, COMING_UP),
  ideas: activities.filter(({ age }) => includesAge(age, months)),
})

function Missing({ content, months }: { content: ContentAnswer; months: number | null }) {
  const { milestones, activities, notes } = content
  if (!milestones.length && !activities.length && !notes.length) return <Notice>{nothingFetched(content)}</Notice>
  return months !== null && months > LAST_MONTH && <Notice>{TOO_OLD}</Notice>
}

function AskBirthDate() {
  return (
    <>
      <section className="card">
        <h2>When was your baby born?</h2>
        <p>Add a birth date to see what to expect at your baby's age, what comes next and how to help.</p>
        <p><Link className={styles.action} to="/settings">Add a birth date</Link></p>
      </section>
      <p>
        Until then, you can look through all <Link to="/milestones">milestones</Link> and <Link to="/ideas">ideas</Link>.
      </p>
    </>
  )
}

function Guide({ notes, expected, ahead, ideas, ticked }: ReturnType<typeof pick> & { ticked: Set<string> }) {
  const milestoneRow = (item: Milestone) => <MilestoneRow key={item.id} item={item} done={ticked.has(item.id)} />
  return (
    <>
      {notes.map((note) => <NoteCard key={note.id} note={note} />)}
      <section className="card">
        <h2>What to expect at this age</h2>
        <Rows
          rows={expected.map(milestoneRow)}
          shown={SHOWN_EXPECTED}
          empty="No milestones are listed for exactly this age in the sources used."
        />
        <p><Link className={styles.action} to="/milestones#now">Tick milestones</Link></p>
      </section>
      <section className="card">
        <h2>Coming up</h2>
        <Rows rows={ahead.map(milestoneRow)} shown={COMING_UP} empty="Nothing further is listed yet in the sources used." />
        <p><Link to="/milestones">See all milestones</Link></p>
      </section>
      <section className="card">
        <h2>What you can do to help</h2>
        <Rows
          rows={ideas.map((item) => <IdeaRow key={item.id} item={item} />)}
          shown={SHOWN_IDEAS}
          empty="No ideas are listed for exactly this age in the sources used."
        />
        {ideas.length > 0 && !ideas.some(({ videoUrl }) => videoUrl) && <p className="muted">{NO_VIDEO}</p>}
        <p><Link to="/ideas">See all ideas</Link></p>
      </section>
      <p>Seen something new? <Link to="/memories">Keep it in Memories</Link>.</p>
    </>
  )
}

function Rows({ rows, shown, empty }: { rows: ReactNode[]; shown: number; empty: string }) {
  if (!rows.length) return <p className="muted">{empty}</p>
  return (
    <>
      <ul className={styles.rows}>{rows.slice(0, shown)}</ul>
      {rows.length > shown && (
        <details>
          <summary>Show {rows.length - shown} more</summary>
          <ul className={styles.rows}>{rows.slice(shown)}</ul>
        </details>
      )}
    </>
  )
}

function MilestoneRow({ item, done }: { item: Milestone; done: boolean }) {
  return (
    <li>
      <h3><Link to={milestoneLink(item.id)}>{item.title}</Link></h3>
      {item.sample && <p className="badge">Sample, not medical information</p>}
      <p className="muted">{`${done ? 'Done · ' : ''}${AREAS[item.area]} · ${ageText(item)}`}</p>
      <ItemSource source={item.source} />
    </li>
  )
}

function IdeaRow({ item }: { item: Activity }) {
  return (
    <li>
      <h3>{item.title}</h3>
      {item.sample && <p className="badge">Sample, not medical advice</p>}
      {item.description && <p>{item.description}</p>}
      <ul>
        {item.steps.map((step, index) => <li key={index}>{step}</li>)}
      </ul>
      {item.videoUrl && <p><OutsideLink url={item.videoUrl}>Watch the video (opens outside the app)</OutsideLink></p>}
      <ItemSource source={item.source} />
    </li>
  )
}
