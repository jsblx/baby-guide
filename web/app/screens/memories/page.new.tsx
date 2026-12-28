import { Page, Problem, titleMeta } from '../../components/Page.tsx'
import { useContent } from '../../data/content.ts'
import { useMemories } from './data.ts'
import { MemoryForm } from './MemoryForm.tsx'
import screen from './screen.tsx'

export const meta = () => titleMeta(screen.title)

export default function NewMemory() {
  const { data: memories, error } = useMemories()
  const { data: content, error: contentError } = useContent()
  if (!memories || !content) return <Page title={screen.title}><Problem error={error ?? contentError} /></Page>
  return <MemoryForm today={memories.today} milestones={content.milestones} />
}
