import { Link } from 'react-router'
import { Page, Problem, titleMeta } from '../../components/Page.tsx'
import { useProfile } from '../../data/profile.ts'
import screen from './screen.tsx'

export const meta = () => titleMeta(screen.title)

export default function Now() {
  const { data: profile, error } = useProfile()
  return (
    <Page title={screen.title} cited={[]}>
      {!profile && <Problem error={error} />}
      {profile && (
        <section className="card">
          <h2>{profile.name || 'Your baby'}</h2>
          <p>{profile.age?.text ?? 'Add a birth date or due date to see the age.'}</p>
          <p>
            <Link to="/settings">Edit profile</Link>
          </p>
        </section>
      )}
      <p className="card gap">What to expect at this age is not in this version yet.</p>
    </Page>
  )
}
