import { QueryClient } from '@tanstack/react-query'

export const createClient = () =>
  new QueryClient({
    defaultOptions: {
      // 'always': the server is on this computer or in the tailnet, so being offline says nothing.
      queries: { networkMode: 'always', retry: 1 },
      mutations: { networkMode: 'always' },
    },
  })
