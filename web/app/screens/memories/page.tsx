import { Link, useSearchParams } from 'react-router'
import { currentAge } from '../../../shared/ages.ts'
import type { Milestone } from '../../../shared/content.ts'
import { dayText } from '../../../shared/dates.ts'
import { NothingFetched, OtherSources } from '../../components/ContentNotes.tsx'
import { Page, Problem, titleMeta } from '../../components/Page.tsx'
import { SourceLine } from '../../components/Sources.tsx'
import { useContent } from '../../data/content.ts'
import { useProfile } from '../../data/profile.ts'
import { useMemories } from './data.ts'
import { photoAddress, type Memory } from './memory.ts'
import styles from './page.module.css'
import screen from './screen.tsx'

export const meta = () => titleMeta(screen.title)

const NOTICES = new Map([['saved', 'Saved.'], ['deleted', 'Memory deleted.']])

/** The memory bank: firsts, newest first. */
export default function Memories() {
  const [query] = useSearchParams()
  const { data: memories, error } = useMemories()
  const { data: content, error: contentError } = useContent()
  const { data: profile, error: profileError } = useProfile()

  if (!memories || !content || !profile) {
    return <Page title={screen.title}><Problem error={error ?? contentError ?? profileError} /></Page>
  }

  const { entries } = memories
  const { birthDate } = profile
  const milestones = new Map(content.milestones.map((milestone) => [milestone.id, milestone]))
  const linked = (memory: Memory) => milestones.get(memory.milestoneId ?? '')
  const notice = NOTICES.get(query.get('done') ?? '')
  return (
    <Page title={screen.title} cited={entries.flatMap((memory) => linked(memory)?.source ?? [])} fetching={content.fetching}>
      {notice && <p className="card" role="status">{notice}</p>}
      <p>
        <Link className={styles.add} to="/memories/new">Add a memory</Link>
      </p>
      {entries.length > 0 && !birthDate && (
        <p className="muted">
          Add a birth date in <Link to="/settings">Settings</Link> to see the baby's age at each memory.
        </p>
      )}
      {entries.map((memory) => (
        <Entry key={memory.id} memory={memory} birthDate={birthDate} milestone={linked(memory)} />
      ))}
      {!entries.length && (
        <section className="card">
          <p>No memories yet. Add the first one, such as the first smile or the first time rolling over.</p>
        </section>
      )}
      <NothingFetched content={content} />
      <OtherSources links={content.links} />
    </Page>
  )
}

/** The baby's age on the day of the memory. */
function ageThen(birthDate: string, happenedOn: string) {
  const age = currentAge(birthDate, null, happenedOn)
  if (!age) return 'Before birth'
  return age.days === 0 ? 'Day of birth' : age.text
}

interface EntryProps {
  memory: Memory
  birthDate: string | null
  milestone?: Milestone
}

function Entry({ memory: { id, title, happenedOn, note, photos }, birthDate, milestone }: EntryProps) {
  return (
    <article className={`card ${styles.memory}`}>
      <h2>{title}</h2>
      <p className="muted">
        <time dateTime={happenedOn}>{dayText(happenedOn)}</time>
      </p>
      {birthDate && <p className={styles.age}>{ageThen(birthDate, happenedOn)}</p>}
      {note && <p className={styles.note}>{note}</p>}
      {photos.length > 0 && (
        <div className={styles.photos}>
          {photos.map((photo, index) => (
            // Opens the whole picture, because the list may cut its edges off.
            <a key={photo} href={photoAddress(photo)} target="_blank" rel="noopener">
              <img src={photoAddress(photo)} alt={`Photo ${index + 1} of ${photos.length}: ${title}`} loading="lazy" />
            </a>
          ))}
        </div>
      )}
      {milestone && (
        <>
          <p className="muted">
            Milestone: <Link to="/milestones">{milestone.title}</Link>{' '}
            {milestone.sample && <span className="badge">Sample, not medical information</span>}
          </p>
          <p className="muted">Source: <SourceLine source={milestone.source} /></p>
        </>
      )}
      <p className={styles.actions}>
        <Link to={`/memories/${id}/edit`} aria-label={`Edit ${title}`}>Edit</Link>
        <Link className={styles.delete} to={`/memories/${id}/delete`} aria-label={`Delete ${title}`}>Delete</Link>
      </p>
    </article>
  )
}
