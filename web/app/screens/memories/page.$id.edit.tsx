import { useParams } from 'react-router'
import { Page, Problem, titleMeta } from '../../components/Page.tsx'
import { useContent } from '../../data/content.ts'
import { useMemory } from './data.ts'
import { Gone } from './Gone.tsx'
import { MemoryForm } from './MemoryForm.tsx'
import screen from './screen.tsx'

export const meta = () => titleMeta(screen.title)

export default function EditMemory() {
  const { memory, today, error } = useMemory(useParams().id)
  const { data: content, error: contentError } = useContent()
  if (memory === null) return <Gone />
  if (!memory || !today || !content) {
    return <Page title={screen.title}><Problem error={error ?? contentError} /></Page>
  }
  return <MemoryForm key={memory.id} memory={memory} today={today} milestones={content.milestones} />
}
