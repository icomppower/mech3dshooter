import type { BossLike, Game } from '../game/types';
import { createTyphon } from './Typhon';
import { createSeraph } from './Seraph';
import { createLeviathan } from './Leviathan';
import { createEclipse } from './Eclipse';

/** Boss roster for the hangar. A card with no factory shows as locked. */
export interface BossCard {
  id: string;
  name: string;
  title: string;
  desc: string;
  create: ((g: Game) => BossLike) | null;
}

export const BOSSES: BossCard[] = [
  { id: 'typhon', name: 'TYPHON', title: 'The Walking Fortress', desc: 'Four-legged siege armor. Ruined desert base, dusk.', create: createTyphon },
  { id: 'seraph', name: 'SERAPH', title: 'The Halo', desc: 'Flying ring gunship. Break its wings to bring it down.', create: createSeraph },
  { id: 'leviathan', name: 'LEVIATHAN', title: 'The Sand Wyrm', desc: 'Burrowing machine. Watch the ground under your feet.', create: createLeviathan },
  { id: 'eclipse', name: 'ECLIPSE', title: 'The Rival', desc: 'A black suit on your own frame. Deflect its lunge.', create: createEclipse },
];
