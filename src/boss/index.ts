import type { BossLike, Game } from '../game/types';
import { createTyphon } from './Typhon';

/** Boss roster for the hangar. Locked cards have no factory yet. */
export interface BossCard {
  id: string;
  name: string;
  title: string;
  desc: string;
  create: ((g: Game) => BossLike) | null;
}

export const BOSSES: BossCard[] = [
  { id: 'typhon', name: 'TYPHON', title: 'The Walking Fortress', desc: 'Four-legged siege armor. Ruined desert base, dusk.', create: createTyphon },
  { id: 'locked-1', name: 'CLASSIFIED', title: '???', desc: 'Orbital contact. Data sealed.', create: null },
  { id: 'locked-2', name: 'CLASSIFIED', title: '???', desc: 'Ground contact. Data sealed.', create: null },
  { id: 'locked-3', name: 'CLASSIFIED', title: '???', desc: 'Ground contact. Data sealed.', create: null },
];
