import { useEffect, useRef } from 'react'
import { Link, useLocation } from 'react-router'
import { AREAS, includesAge, type ContentAnswer, type Milestone, type Note } from '../../../shared/content.ts'
import { dayText } from '../../../shared/dates.ts'
import { ageState, milestoneAnchor, type AgeState, type GoneTick, type Ticks } from '../../../shared/milestones.ts'
import { ageText, LAST_MONTH, uncovered } from '../../components/ages.ts'
import { nothingFetched } from '../../components/Gaps.tsx'
import { Page, Problem, titleMeta } from '../../components/Page.tsx'
import { NoteCard, Notice, OtherSources, TOO_OLD } from '../../components/Sourced.tsx'
import { ItemSource } from '../../components/Sources.tsx'
import { useContent } from '../../data/content.ts'
import { useProfile } from '../../data/profile.ts'
import { useChangeTick, useTicks } from '../../data/ticks.ts'
import styles from './page.module.css'
import screen from './screen.tsx'

export const meta = () => titleMeta(screen.title)

const GROUP_LABELS: Record<AgeState, string> = { earlier: 'Earlier', now: 'Now', ahead: 'Ahead' }
const DOUBLE_TAP = 500 // milliseconds

/** A checklist in age order, with ticks kept by date. */
export default function Milestones() {
  const [profile, content, ticks] = [useProfile(), useContent(), useTicks()]
  const loaded = Boolean(profile.data && content.data && ticks.data)
  useScrollOnceLoaded(loaded)

  if (!profile.data || !content.data || !ticks.data) {
    const failed = [profile, content, ticks].find(({ data, error }) => !data && error)
    return <Page title={screen.title}><Problem error={failed?.error ?? null} /></Page>
  }
  const { milestones } = content.data
  const months = profile.data.age?.months ?? null
  // Like the Now screen: with an age, only the notes for it.
  const notes = months === null ? content.data.notes : content.data.notes.filter(({ age }) => includesAge(age, months))
  const gone = ticks.data.gone.flatMap(({ source }) => source ?? [])
  return (
    <Page title={screen.title} cited={[...[...milestones, ...notes].map(({ source }) => source), ...gone]} fetching={content.data.fetching}>
      <Checklist content={content.data} notes={notes} ticks={ticks.data} months={months} />
    </Page>
  )
}

/** React Router looks for the "#part" of an address right after navigating, which is too early while the page loads. */
function useScrollOnceLoaded(loaded: boolean) {
  const { hash } = useLocation()
  const done = useRef(loaded)
  useEffect(() => {
    if (!loaded || done.current) return
    done.current = true
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView()
  }, [loaded, hash])
}

/** Neighbours with the same age, as the source words it, are one group. */
function groupByAge(items: Milestone[]): Milestone[][] {
  const groups: Milestone[][] = []
  for (const item of items) {
    const group = groups.at(-1)
    const [first] = group ?? []
    if (first?.age.start === item.age.start && first.age.end === item.age.end && first.ageLabel === item.ageLabel) {
      group!.push(item)
    } else groups.push([item])
  }
  return groups
}

function Checklist({ content, notes, ticks, months }: { content: ContentAnswer; notes: Note[]; ticks: Ticks; months: number | null }) {
  const { milestones, links } = content
  const tickedOn = new Map(ticks.listed.map((tick) => [tick.id, tick.tickedOn]))
  const groups = groupByAge(milestones).map((items) => ({ items, state: ageState(items[0]!.age, months) }))
  // Where "#now" lands: this age, or else the next one listed.
  const here = groups.find(({ state }) => state === 'now') ?? groups.find(({ state }) => state === 'ahead')
  return (
    <>
      <p className="muted">
        The wording comes from the sources named; a source's note says where it was reworded. A list is shown from the
        age listed before it up to the age its source names.
      </p>
      {months === null && (
        <p className="card">
          <Link to="/settings">Add a birth date</Link> to see which milestones fit your baby's age now.
        </p>
      )}
      <Missing content={content} months={months} />
      {notes.map((note) => <NoteCard key={note.id} note={note} />)}
      <p className={styles.summary}>{summary(milestones, tickedOn, months)}</p>
      {here && (
        <p>
          <Link className={styles.jump} to="#now">
            {here.state === 'now' ? 'Go to this age' : 'Go to what comes next'}
          </Link>
        </p>
      )}
      {ticks.gone.length > 0 && <Gone ticks={ticks.gone} />}
      {groups.map((group) => (
        <section key={group.items[0]!.id} className={styles.group} id={group === here ? 'now' : undefined}>
          <h2>
            {ageText(group.items[0]!)}{' '}
            {group.state && (
              <span className={`${styles.state} ${group.state === 'now' ? styles.now : ''}`}>{GROUP_LABELS[group.state]}</span>
            )}
          </h2>
          <ul>
            {group.items.map((item) => <Item key={item.id} item={item} tickedOn={tickedOn.get(item.id)} />)}
          </ul>
        </section>
      ))}
      <OtherSources links={links} />
    </>
  )
}

function summary(items: Milestone[], tickedOn: Map<string, string>, months: number | null) {
  if (!items.length) return 'No milestones are listed yet.'
  const open = items.filter(({ id }) => !tickedOn.has(id)).map(({ age }) => ageState(age, months))
  const count = (state: AgeState) => open.filter((other) => other === state).length
  const parts = [`${items.length - open.length} done`]
  if (months === null) parts.push(`${open.length} not ticked`)
  else {
    parts.push(`${count('now')} at this age`, `${count('ahead')} ahead`)
    if (count('earlier')) parts.push(`${count('earlier')} from earlier ages`)
  }
  return parts.join(' · ')
}

/** What to say about ages the sources have no milestones for. */
function Missing({ content, months }: { content: ContentAnswer; months: number | null }) {
  const { milestones, notes } = content
  if (!milestones.length && !notes.length) return <Notice>{nothingFetched(content)}</Notice>
  const gaps = uncovered(milestones)
  return (
    <>
      {gaps && <Notice>{`The sources used have no milestone list for these ages: ${gaps}.`}</Notice>}
      {months !== null && months > LAST_MONTH && <Notice>{TOO_OLD}</Notice>}
    </>
  )
}

/** The ticks whose milestone is no longer listed, so none vanishes unsaid. */
function Gone({ ticks }: { ticks: GoneTick[] }) {
  return (
    <section className={styles.gone}>
      <h2>Ticked before, no longer listed</h2>
      <p className="muted">
        The list has changed since you ticked these. The wording may be different now, so look for it below. Your ticks
        are still kept.
      </p>
      <ul>
        {ticks.map(({ id, title, tickedOn, source }) => (
          <li key={id} className={`card ${styles.item} ${styles.itemDone}`}>
            <h3>{title || 'A milestone (its wording was not kept)'}</h3>
            <p className="muted">Ticked <Day day={tickedOn} /></p>
            {source ? <ItemSource source={source} /> : <p className="muted">No source is on record for this wording.</p>}
          </li>
        ))}
      </ul>
    </section>
  )
}

const Day = ({ day }: { day: string }) => <time dateTime={day}>{dayText(day)}</time>

function Item({ item, tickedOn }: { item: Milestone; tickedOn: string | undefined }) {
  const change = useChangeTick(item.id)
  const lastTap = useRef(-Infinity)
  return (
    <li className={`card ${styles.item} ${tickedOn ? styles.itemDone : ''}`} id={milestoneAnchor(item.id)}>
      <h3>{item.title}</h3>
      {item.sample && <p className="badge">Sample, not medical information</p>}
      <p className="muted">{AREAS[item.area]}</p>
      {item.description && <p>{item.description}</p>}
      <div className={`${styles.change} ${tickedOn ? styles.done : ''}`}>
        {tickedOn && (
          <p>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M5 12.5l5 5L19 7" />
            </svg>{' '}
            <span>Done, ticked <Day day={tickedOn} /></span>
          </p>
        )}
        {/* One button for both, so that it keeps the focus when it changes. */}
        <button
          type="button"
          className={tickedOn && styles.untick}
          aria-label={`${tickedOn ? 'Untick' : 'Tick'}: ${item.title}`}
          onClick={({ timeStamp }) => {
            // The second tap of a double tap must not undo the first.
            if (timeStamp - lastTap.current < DOUBLE_TAP) return
            lastTap.current = timeStamp
            change.mutate(tickedOn ? 'untick' : 'tick')
          }}
        >
          {tickedOn ? 'Untick' : 'Tick'}
        </button>
      </div>
      <Problem error={change.error} />
      <ItemSource source={item.source} />
    </li>
  )
}
