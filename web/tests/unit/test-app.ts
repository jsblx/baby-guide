import path from 'node:path'
import { onTestFinished } from 'vitest'
import { createApp, type AppOptions } from '../../server/app.ts'
import { openData } from '../../server/start.ts'
import { tempFolder } from './temp-folder.ts'

export const TODAY = '2026-12-28'

/** The server's app on a data folder, without a network. */
export async function openApp(dataDir = path.join(tempFolder(), 'data'), options: Partial<AppOptions> = {}) {
  const { context, screens } = await openData(dataDir, () => TODAY)
  onTestFinished(() => {
    if (context.db.isOpen) context.db.close()
  })
  const app = createApp({ ...context, screens, ...options })
  const ask = async (method: string, address: string, headers: Record<string, string> = {}, body?: string) =>
    app.request(`http://localhost${address}`, { method, headers: { Host: 'localhost:8020', ...headers }, body })
  const get = async <T>(address: string) => (await ask('GET', address)).json() as Promise<T>
  const saveProfile = (profile: object, headers: Record<string, string> = {}) =>
    ask('PUT', '/api/profile', { 'Content-Type': 'application/json', ...headers }, JSON.stringify(profile))
  return { app, ask, get, saveProfile, context, screens }
}
