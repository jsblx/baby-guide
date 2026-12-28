import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Ticks } from '../../shared/milestones.ts'
import { api } from './api.ts'

const KEY = ['milestones', 'ticks']

/** The ticked milestones, for every screen that shows them. */
export const useTicks = () => useQuery({ queryKey: KEY, queryFn: () => api<Ticks>('GET', 'milestones/ticks') })

/** Ticks or unticks one milestone. */
export function useChangeTick(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (action: 'tick' | 'untick') => api<Ticks>('POST', `milestones/${action}`, { id }),
    // One after the other: each answer holds all ticks, so an older one must not arrive last.
    scope: { id: 'milestones' },
    onSuccess: async (ticks) => {
      // A read that is still under way would bring the old ticks back.
      await client.cancelQueries({ queryKey: KEY })
      client.setQueryData(KEY, ticks)
    },
  })
}
