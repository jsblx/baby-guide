import type { ReactNode } from 'react'

/** What app/screens/<name>/screen.tsx says about a screen. The folder's name is its address. */
export interface ScreenInfo {
  title: string
  /** Its place in the bar, lowest first. */
  order: number
  /** Drawn in a 24 by 24 box. A screen without one is not in the bar. */
  icon?: ReactNode
}

const found = import.meta.glob<{ default: ScreenInfo }>('../screens/*/screen.tsx', { eager: true })

/** The screens of the bottom bar, in order. */
export const BAR = Object.entries(found)
  .map(([file, module]) => ({ name: file.split('/').at(-2)!, ...module.default }))
  .filter((screen) => screen.icon !== undefined)
  .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name))
