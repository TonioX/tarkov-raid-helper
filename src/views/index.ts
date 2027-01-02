import { lazy, type ComponentType } from 'react'
import type { Messages } from '../i18n/index.tsx'
import { ItemsView } from './ItemsView.tsx'
import { MapsView } from './MapsView.tsx'
import { QuestsView } from './QuestsView.tsx'

interface View {
  /** Link target in the navigation. */
  to: string
  /** Route pattern. */
  path: string
  /** Key of the navigation label in src/i18n. */
  label: keyof Messages['views']
  component: ComponentType
}

export const views: View[] = [
  { to: '/', path: '/', label: 'quests', component: QuestsView },
  { to: '/histoire', path: '/histoire/:chapitre?', label: 'story', component: lazy(() => import('./StoryView.tsx')) },
  { to: '/arbre', path: '/arbre', label: 'tree', component: lazy(() => import('./TreeView.tsx')) },
  { to: '/cartes', path: '/cartes/:carte?', label: 'maps', component: MapsView },
  { to: '/raid', path: '/raid/:carte?', label: 'raid', component: lazy(() => import('./RaidView.tsx')) },
  { to: '/equipement', path: '/equipement', label: 'gear', component: lazy(() => import('./GearView.tsx')) },
  { to: '/arme', path: '/arme', label: 'weapon', component: lazy(() => import('./WeaponView.tsx')) },
  { to: '/objets', path: '/objets', label: 'items', component: ItemsView },
]
