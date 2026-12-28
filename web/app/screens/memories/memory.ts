/** What the server and the pages of this screen share. */

export const MAX_TITLE = 120
export const MAX_NOTE = 5000

export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const MAX_PHOTOS_MB = 18 // for one save; the server takes 20 MB with everything around it
export const MAX_PHOTOS_SIZE = MAX_PHOTOS_MB * 1024 * 1024
export const PHOTOS_TOO_LARGE =
  `New photos can be ${MAX_PHOTOS_MB} MB together in one save. Save some first, then edit the memory to add the rest.`

export interface Memory {
  id: number
  title: string
  /** YYYY-MM-DD */
  happenedOn: string
  note: string
  milestoneId: string | null
  /** The ids of its photos, in the order they were added. */
  photos: number[]
}

/** What every request about memories answers, except the ones for a photo. */
export interface MemoriesAnswer {
  /** The server's day: no memory can be later than this. */
  today: string
  /** Newest first. */
  entries: Memory[]
}

export const photoAddress = (id: number) => `/api/memories/photos/${id}`
