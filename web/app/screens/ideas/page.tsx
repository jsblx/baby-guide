import { Link, useNavigate, useSearchParams } from 'react-router'
import { AREAS, includesAge, type Activity, type Area, type ContentAnswer } from '../../../shared/content.ts'
import { ageText, monthsText, uncovered } from '../../../shared/coverage.ts'
import type { ProfileAnswer } from '../../../shared/profile.ts'
import { Gap, NO_VIDEO, nothingFetched } from '../../components/Gaps.tsx'
import { LinkedSources } from '../../components/LinkedSources.tsx'
import { Page, Problem, titleMeta } from '../../components/Page.tsx'
import { OutsideLink, SourceLine } from '../../components/Sources.tsx'
import { useContent } from '../../data/content.ts'
import { useProfile } from '../../data/profile.ts'
import styles from './page.module.css'
import screen from './screen.tsx'

export const meta = () => titleMeta(screen.title)

const ALL = 'all'
const ALL_AGES = 'All ages'

/** Things a parent can do, by the baby's age and by area. */
export default function Ideas() {
  const profile = useProfile()
  const content = useContent()
  if (!profile.data || !content.data) {
    return (
      <Page title={screen.title}>
        <Problem error={profile.error ?? content.error} />
      </Page>
    )
  }
  return <Chosen content={content.data} age={profile.data.age} />
}

/**
 * `?age=` is a number of months or "all"; without it the baby's current age is used. `?area=` is a
 * key of AREAS. Anything else is ignored.
 */
function Chosen({ content, age }: { content: ContentAnswer; age: ProfileAnswer['age'] }) {
  const { activities, links } = content
  const [query] = useSearchParams()
  const navigate = useNavigate()
  // Before birth, the newborn ideas are the ones to read.
  const current = age && (age.months ?? 0)
  const oldest = Math.max(current ?? 0, ...activities.map((item) => item.age.end))
  const chosen = readAge(query.get('age'), oldest)
  const months = chosen === ALL ? null : (chosen ?? current)
  const area = readArea(query.get('area'))

  const items = activities.filter(
    (item) => (months === null || includesAge(item.age, months)) && (!area || item.area === area),
  )
  const gaps = uncovered(activities)

  return (
    <Page title={screen.title} cited={items.map(({ source }) => source)} fetching={content.fetching}>
      <h2>{months === null ? ALL_AGES : `At ${monthsText(months)}`}</h2>
      <p className="muted">
        {!age && (
          <>
            <Link to="/settings">Add a birth date or due date</Link> to start at your baby's age.
          </>
        )}
        {age && months !== current && <Link to="/ideas">Back to your baby's age</Link>}
        {age && months === current && (age.born ? "Your baby's current age." : 'Ideas for a newborn, ready for the birth.')}
      </p>
      <form
        className={styles.ages}
        onSubmit={(event) => {
          event.preventDefault()
          const picked = new FormData(event.currentTarget).get('age') as string
          void navigate(address(readAge(picked, oldest), area))
        }}
      >
        <label htmlFor="age">Age</label>
        <div className={styles.row}>
          {/* The key: shows the age of the page again after a link was followed. */}
          <select key={months} id="age" name="age" defaultValue={months ?? ALL}>
            <option value={ALL}>{ALL_AGES}</option>
            {Array.from({ length: oldest + 1 }, (_, month) => (
              <option key={month} value={month}>
                {monthsText(month)}
              </option>
            ))}
          </select>
          <button type="submit">Show</button>
        </div>
      </form>
      <nav className={styles.areas} aria-label="Areas">
        <Link to={address(chosen, null)} aria-current={!area || undefined}>
          All areas
        </Link>
        {(Object.keys(AREAS) as Area[]).map((key) => (
          <Link key={key} to={address(chosen, key)} aria-current={key === area || undefined}>
            {AREAS[key]}
          </Link>
        ))}
      </nav>
      {!activities.length && <Gap text={nothingFetched(content)} />}
      {activities.length > 0 && gaps && <Gap text={`The sources used have no ideas for these ages: ${gaps}.`} />}
      {items.length > 0 && !items.some((item) => item.videoUrl) && <Gap text={NO_VIDEO} />}
      {items.map((item) => (
        <Idea key={item.id} item={item} />
      ))}
      {!items.length && (
        <section className="card">
          <p>
            No {area ? `${AREAS[area]} ideas` : 'ideas'}
            {months === null ? '' : ` for ${monthsText(months)}`} yet.
          </p>
          <p>
            <Link to={`/ideas?age=${ALL}`}>See all ideas</Link>
          </p>
        </section>
      )}
      <LinkedSources links={links} />
    </Page>
  )
}

/** The age asked for, or null to use the baby's own. */
function readAge(text: string | null, oldest: number): number | typeof ALL | null {
  if (text === ALL) return ALL
  return text && /^\d{1,6}$/.test(text) && Number(text) <= oldest ? Number(text) : null
}

const readArea = (text: string | null) => (text && Object.hasOwn(AREAS, text) ? (text as Area) : null)

/** An age is only carried along if it was picked, so the default stays current. */
function address(age: number | typeof ALL | null, area: Area | null): string {
  const query = new URLSearchParams()
  if (age !== null) query.set('age', String(age))
  if (area) query.set('area', area)
  return query.size ? `/ideas?${query}` : '/ideas'
}

function Idea({ item }: { item: Activity }) {
  return (
    <article className={`card ${styles.idea}`}>
      <details>
        <summary>
          <h2>{item.title}</h2>
          <span className={`muted ${styles.about}`}>
            {item.area && `${AREAS[item.area]} · `}
            {ageText(item)}
          </span>
          {item.sample && <span className="badge">Sample, not medical advice</span>}
        </summary>
        {item.description && <p>{item.description}</p>}
        <ul>
          {item.steps.map((step, index) => (
            <li key={index}>{step}</li>
          ))}
        </ul>
        {item.videoUrl && (
          <p className={styles.video}>
            <OutsideLink url={item.videoUrl}>Watch a video (opens outside the app)</OutsideLink>
          </p>
        )}
        <p className="muted">
          Source: <SourceLine source={item.source} />
        </p>
      </details>
    </article>
  )
}
