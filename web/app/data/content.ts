import { useQuery } from '@tanstack/react-query'
import type { Content } from '../../shared/content.ts'
import { api } from './api.ts'

/** Everything from the sources. It changes only when the server starts again. */
export const useContent = () => useQuery({ queryKey: ['content'], queryFn: () => api<Content>('GET', 'content') })
