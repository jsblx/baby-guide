import { readCdc, type CdcChecklist } from './cdc.ts'
import { readHseActivities, readHseMilestones, type HseActivities, type HseMilestones } from './hse.ts'
import { readMedlineSummary, type MedlineSummary } from './medlineplus.ts'
import { readNhs, type NhsPage } from './nhs.ts'
import type { Reading } from './types.ts'

/** A page to fetch. Its `kind` says which reader knows its layout. */
export type SourcePage = CdcChecklist | HseActivities | HseMilestones | MedlineSummary | NhsPage

/** What the page holds. Throws a ReadError if it no longer has what is expected of it. */
export function readPage(page: SourcePage, text: string): Reading {
  switch (page.kind) {
    case 'cdc':
      return readCdc(page, text)
    case 'hse-activities':
      return readHseActivities(page, text)
    case 'hse-milestones':
      return readHseMilestones(page, text)
    case 'medlineplus':
      return readMedlineSummary(page, text)
    case 'nhs':
      return readNhs(page, text)
  }
}
