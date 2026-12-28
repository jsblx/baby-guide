import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Profile, ProfileAnswer } from '../../shared/profile.ts'
import { api } from './api.ts'

const KEY = ['profile']

/** The baby profile with its age today. */
export const useProfile = () => useQuery({ queryKey: KEY, queryFn: () => api<ProfileAnswer>('GET', 'profile') })

export function useSaveProfile() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (profile: Profile) => api<ProfileAnswer>('PUT', 'profile', profile),
    onSuccess: async (saved) => {
      // A read that is still under way would bring the old profile back.
      await client.cancelQueries({ queryKey: KEY })
      client.setQueryData(KEY, saved)
    },
  })
}
