import './style.css';
import RAPIER from '@dimforge/rapier3d-compat';
import { applyManifest } from './game/constants';
import { GameLoop } from './game/GameLoop';
import { SceneManager } from './game/SceneManager';
import { loadSuit } from './player/SuitRig';
import { loadTyphon } from './boss/Typhon';

async function bootstrap(): Promise<void> {
  // Rapier's WASM must be initialized before any physics world is created,
  // so the whole game is constructed only after this resolves.
  await RAPIER.init();

  // In dev the constants file is live; the manifest only overrides built copies.
  if (!import.meta.env.DEV) {
    try {
      const res = await fetch('/assets/manifest.json');
      if (res.ok) applyManifest(await res.json());
    } catch {
      // manifest is optional — compiled-in defaults apply
    }
  }

  const [scene] = await Promise.all([SceneManager.create(document.getElementById('app')!), loadSuit(), loadTyphon()]);
  const game = new GameLoop(scene);
  game.start();
}

void bootstrap();
