import { useState } from 'react'
import { APP_NAME } from '../../../shared/config.ts'
import { MAX_NAME, type Profile } from '../../../shared/profile.ts'
import { Page, Problem, titleMeta } from '../../components/Page.tsx'
import { useProfile, useSaveProfile } from '../../data/profile.ts'
import styles from './page.module.css'
import screen from './screen.tsx'

export const meta = () => titleMeta(screen.title)

/** The baby profile. */
export default function Settings() {
  const { data: saved, error } = useProfile()
  const save = useSaveProfile()
  // What was typed since the last save; null shows what is saved.
  const [draft, setDraft] = useState<Profile | null>(null)

  if (!saved) return <Page title={screen.title}><Problem error={error} /></Page>

  const shown = draft ?? saved
  const change = (part: Partial<Profile>) => {
    setDraft({ name: shown.name, birthDate: shown.birthDate, dueDate: shown.dueDate, ...part })
  }

  return (
    <Page title={screen.title} cited={[]}>
      <Problem error={save.error} />
      {save.isSuccess && !draft && <p className="card" role="status">Saved.</p>}
      {saved.age && <p className={`card ${styles.age}`}>{saved.age.text}</p>}
      <form
        className="card"
        onSubmit={(event) => {
          event.preventDefault()
          const { name, birthDate, dueDate } = shown
          save.mutate({ name, birthDate, dueDate }, { onSuccess: () => setDraft(null) })
        }}
      >
        <fieldset disabled={save.isPending}>
          <label>
            Baby's name (optional)
            <input
              type="text"
              value={shown.name}
              maxLength={MAX_NAME}
              autoComplete="off"
              onChange={(event) => change({ name: event.target.value })}
            />
          </label>
          <label>
            Birth date (optional)
            <input
              type="date"
              value={shown.birthDate ?? ''}
              onChange={(event) => change({ birthDate: event.target.value || null })}
            />
          </label>
          <label>
            Due date (optional, used until there is a birth date)
            <input
              type="date"
              value={shown.dueDate ?? ''}
              onChange={(event) => change({ dueDate: event.target.value || null })}
            />
          </label>
          <button type="submit">Save</button>
        </fieldset>
      </form>
      <p className="muted">{APP_NAME} keeps this on the computer it runs on.</p>
    </Page>
  )
}
