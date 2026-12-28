import { useQuery } from '@tanstack/react-query'
import type { ContentAnswer } from '../../shared/content.ts'
import { api } from './api.ts'

const KEY = 'content'
const ASK_AGAIN = 5000 // milliseconds

/**
 * Everything from the sources. It changes only when the server starts again, except in the preview,
 * which fetches by itself: until that is done, it is asked for again and again. What was typed in a
 * form stays, because the page is not loaded anew.
 */
export const useContent = () =>
  useQuery({
    queryKey: [KEY],
    queryFn: async ({ client }) => {
      const answer = await api<ContentAnswer>('GET', 'content')
      // Made-up ticks and a linked memory come with the milestones.
      if (answer.fetching) void client.invalidateQueries({ predicate: ({ queryKey }) => queryKey[0] !== KEY })
      return answer
    },
    refetchInterval: ({ state }) => (state.data?.fetching?.running ? ASK_AGAIN : false),
  })
