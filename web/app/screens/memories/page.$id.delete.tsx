import { Link, useNavigate, useParams } from 'react-router'
import { dayText } from '../../../shared/dates.ts'
import { Page, Problem, titleMeta } from '../../components/Page.tsx'
import { useDeleteMemory, useMemory } from './data.ts'
import { Gone } from './Gone.tsx'
import styles from './page.module.css'
import screen from './screen.tsx'

export const meta = () => titleMeta(screen.title)

/** Asks before anything is deleted. */
export default function DeleteMemory() {
  const { memory, error } = useMemory(useParams().id)
  const remove = useDeleteMemory()
  const navigate = useNavigate()

  // Once deleted here, it is missing for a moment before the list opens.
  if (memory === null && !remove.isPending && !remove.isSuccess) return <Gone />
  if (!memory) return <Page title={screen.title}><Problem error={error} /></Page>

  const photos = memory.photos.length
  return (
    <Page title={screen.title} cited={[]}>
      <form
        className="card"
        onSubmit={(event) => {
          event.preventDefault()
          remove.mutate(memory.id, { onSuccess: () => void navigate('/memories?done=deleted', { replace: true }) })
        }}
      >
        <h2>Delete this memory?</h2>
        <p>
          <strong>{memory.title}</strong>
          <br />
          {dayText(memory.happenedOn)}
        </p>
        <p>
          {photos > 0 && `${photos === 1 ? 'Its photo is' : `Its ${photos} photos are`} deleted too. `}
          This cannot be undone.
        </p>
        <Problem error={remove.error} />
        <button className={styles.confirm} type="submit" disabled={remove.isPending}>Delete memory</button>
        <Link className={styles.cancel} to="/memories">Keep it</Link>
      </form>
    </Page>
  )
}
