import { Health } from '../components';
import type { Game } from './types';

export interface UpgradeDef {
  id: string;
  name: string;
  desc: string;
  stackable: boolean;
  apply: (g: Game) => void;
}

export const UPGRADE_POOL: UpgradeDef[] = [
  {
    id: 'hyper-rifle',
    name: 'Hyper Beam Rifle',
    desc: '+50% beam rifle damage',
    stackable: true,
    apply: (g) => {
      g.upgrades.rifleDmg *= 1.5;
    },
  },
  {
    id: 'magnetic-coating',
    name: 'Magnetic Coating',
    desc: '+25% movement speed',
    stackable: true,
    apply: (g) => {
      g.upgrades.speed *= 1.25;
    },
  },
  {
    id: 'luna-titanium',
    name: 'Luna Titanium Armor',
    desc: '+40% max HP, fully restored',
    stackable: true,
    apply: (g) => {
      const eid = g.player.eid;
      Health.max[eid] *= 1.4;
      Health.hp[eid] = Health.max[eid];
    },
  },
  {
    id: 'minovsky-booster',
    name: 'Minovsky Booster',
    desc: '+40% boost gauge',
    stackable: true,
    apply: (g) => {
      g.upgrades.boostMax *= 1.4;
    },
  },
  {
    id: 'full-burst',
    name: 'Full Burst Mode',
    desc: 'Beam rifle fires a 3-shot burst',
    stackable: false,
    apply: (g) => {
      g.upgrades.burst = true;
    },
  },
  {
    id: 'newtype-sensing',
    name: 'Newtype Sensing',
    desc: '+50% lock-on range, improved tracking',
    stackable: false,
    apply: (g) => {
      g.upgrades.lockRange *= 1.5;
    },
  },
];

export function rollUpgrades(g: Game, n = 3): UpgradeDef[] {
  const available = UPGRADE_POOL.filter((u) => u.stackable || !g.taken.has(u.id));
  const pool = [...available];
  const picks: UpgradeDef[] = [];
  while (picks.length < n && pool.length > 0) {
    const i = Math.floor(Math.random() * pool.length);
    picks.push(pool.splice(i, 1)[0]);
  }
  return picks;
}
