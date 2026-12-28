import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import type { Milestone } from '../../../shared/content.ts'
import { Page, Problem } from '../../components/Page.tsx'
import { useSaveMemory } from './data.ts'
import { MAX_NOTE, MAX_PHOTOS_SIZE, MAX_TITLE, PHOTO_TYPES, PHOTOS_TOO_LARGE, photoAddress, type Memory } from './memory.ts'
import styles from './page.module.css'
import screen from './screen.tsx'

interface Props {
  /** The memory to edit. Without it, the form adds one. */
  memory?: Memory
  today: string
  milestones: Milestone[]
}

/** A photo that is not saved yet, with an address to show it at. */
interface NewPhoto {
  file: File
  url: string
}

export function MemoryForm({ memory, today, milestones }: Props) {
  const save = useSaveMemory(memory?.id)
  const navigate = useNavigate()
  // Only what was typed; the rest shows what is saved.
  const [draft, setDraft] = useState<Partial<Record<'title' | 'happenedOn' | 'note' | 'milestoneId', string>>>({})
  const [added, setAdded] = useState<NewPhoto[]>([])
  const [removed, setRemoved] = useState<number[]>([])
  const [isTooLarge, setTooLarge] = useState(false)

  const shown = {
    title: memory?.title ?? '',
    happenedOn: memory?.happenedOn ?? today,
    note: memory?.note ?? '',
    milestoneId: memory?.milestoneId ?? '',
    ...draft,
  }
  const saved = memory?.photos ?? []
  const deleting = saved.filter((id) => removed.includes(id))
  // Keep a link whose milestone has left the content, so saving never drops it.
  const lost = memory?.milestoneId && !milestones.some(({ id }) => id === memory.milestoneId) ? memory.milestoneId : null

  function choose(files: File[]) {
    const size = [...added.map(({ file }) => file), ...files].reduce((sum, file) => sum + file.size, 0)
    setTooLarge(size > MAX_PHOTOS_SIZE)
    if (size > MAX_PHOTOS_SIZE) return
    setAdded([...added, ...files.map((file) => ({ file, url: URL.createObjectURL(file) }))])
  }

  function submit() {
    const form = new FormData()
    for (const [name, value] of Object.entries(shown)) form.append(name, value)
    for (const { file } of added) form.append('photos', file)
    for (const id of deleting) form.append('removePhotos', String(id))
    save.mutate(form, { onSuccess: () => void navigate('/memories?done=saved', { replace: true }) })
  }

  return (
    <Page title={screen.title} cited={milestones.map(({ source }) => source)}>
      <form
        className={`card ${styles.form}`}
        onSubmit={(event) => {
          event.preventDefault()
          submit()
        }}
      >
        <h2>{memory ? 'Edit memory' : 'Add a memory'}</h2>
        <fieldset disabled={save.isPending}>
          <label>
            Title
            <input
              type="text"
              value={shown.title}
              maxLength={MAX_TITLE}
              placeholder="First time rolling over"
              autoComplete="off"
              required
              onChange={(event) => setDraft({ ...draft, title: event.target.value })}
            />
          </label>
          <label>
            Date
            <input
              type="date"
              value={shown.happenedOn}
              max={today}
              required
              onChange={(event) => setDraft({ ...draft, happenedOn: event.target.value })}
            />
          </label>
          <label>
            Note (optional)
            <textarea
              rows={5}
              value={shown.note}
              maxLength={MAX_NOTE}
              onChange={(event) => setDraft({ ...draft, note: event.target.value })}
            />
          </label>
          <label>
            Milestone (optional)
            <select value={shown.milestoneId} onChange={(event) => setDraft({ ...draft, milestoneId: event.target.value })}>
              <option value="">None</option>
              {milestones.map(({ id, title, sample }) => (
                <option key={id} value={id}>{sample ? `${title} (sample)` : title}</option>
              ))}
              {lost && <option value={lost}>Linked milestone (no longer listed)</option>}
            </select>
          </label>

          {saved.length + added.length > 0 && (
            <ul className={styles.chosen}>
              {saved.map((id, index) => {
                const isRemoved = removed.includes(id)
                return (
                  <li key={id}>
                    <img className={isRemoved ? styles.removed : undefined} src={photoAddress(id)} alt={`Saved photo ${index + 1}`} />
                    <button
                      type="button"
                      aria-label={`${isRemoved ? 'Keep' : 'Remove'} saved photo ${index + 1}`}
                      onClick={() => setRemoved(isRemoved ? removed.filter((other) => other !== id) : [...removed, id])}
                    >
                      {isRemoved ? 'Keep' : 'Remove'}
                    </button>
                  </li>
                )
              })}
              {added.map(({ file, url }, index) => (
                <li key={url}>
                  {/* Once it is loaded, the picture needs its address no more. */}
                  <img src={url} alt={`New photo ${index + 1}: ${file.name}`} onLoad={() => URL.revokeObjectURL(url)} />
                  <button
                    type="button"
                    aria-label={`Remove new photo ${index + 1}`}
                    onClick={() => setAdded(added.filter((other) => other.url !== url))}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
          <label>
            Add photos (optional)
            <input
              type="file"
              // Named one by one, which makes iPhones hand over a JPEG instead of their own format.
              accept={PHOTO_TYPES.join(',')}
              multiple
              onChange={(event) => {
                choose([...(event.target.files ?? [])])
                event.target.value = '' // so that the same photo can be chosen again
              }}
            />
          </label>
          {isTooLarge && <Problem error={new Error(PHOTOS_TOO_LARGE)} />}
          {/* Next to the button, where it is seen on a phone. */}
          <Problem error={save.error} />
          <button type="submit">
            {deleting.length ? `Save and delete ${deleting.length === 1 ? '1 photo' : `${deleting.length} photos`}` : 'Save'}
          </button>
        </fieldset>
        <Link className={styles.cancel} to="/memories">Cancel</Link>
      </form>
    </Page>
  )
}
