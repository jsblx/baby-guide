import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../data/api.ts'
import type { MemoriesAnswer } from './memory.ts'

const KEY = ['memories']

export const useMemories = () => useQuery({ queryKey: KEY, queryFn: () => api<MemoriesAnswer>('GET', 'memories') })

/** One memory by the id in the address: undefined while that is not known yet, null if there is none. */
export function useMemory(id: string | undefined) {
  const { data, error, isFetching } = useMemories()
  const memory = data?.entries.find((entry) => String(entry.id) === id)
  // It may have been added elsewhere since the last answer.
  return { today: data?.today, error, memory: memory ?? (data && !isFetching ? null : undefined) }
}

function useChange<T>(send: (what: T) => Promise<MemoriesAnswer>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: send,
    onSuccess: async (answer) => {
      // A read that is still under way would bring the old list back.
      await client.cancelQueries({ queryKey: KEY })
      client.setQueryData(KEY, answer)
    },
  })
}

/** Without an id, the form is a new memory. */
export const useSaveMemory = (id?: number) =>
  useChange((form: FormData) =>
    id === undefined ? api<MemoriesAnswer>('POST', 'memories', form) : api<MemoriesAnswer>('PUT', `memories/${id}`, form),
  )

export const useDeleteMemory = () => useChange((id: number) => api<MemoriesAnswer>('DELETE', `memories/${id}`))
