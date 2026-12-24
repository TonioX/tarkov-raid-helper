import type { Messages } from '../i18n/fr.ts'
import type { Compare, PrereqStatus } from './types.ts'

/* Wording that depends on the data. The words themselves live in src/i18n. */

/** An unknown type is still shown, with its text. */
export const objectiveLabel = (t: Messages, type: string) => t.objective[type] ?? t.otherObjective

export const statLabel = (t: Messages, stat: string) => t.stat[stat] ?? stat

export const compare = (t: Messages, { op, value }: Compare, unit = '') => {
  const sign = op === '>=' ? t.compare.min : op === '<=' ? t.compare.max : op === '==' ? '' : op
  return `${sign} ${t.number(value)}${unit}`.trim()
}

/** null for the plain case: the prerequisite must simply be completed. */
export function prereqLabel(t: Messages, status: PrereqStatus[]): string | null {
  if (status.length === 1 && status[0] === 'complete') return null
  return status.map((s) => t.prereq[s] ?? s).join(t.or)
}
