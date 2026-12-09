// Service factory inside src/api/ so UI modules (including main.ts) never
// import mockService.ts directly (Slice 0 Deliverable 4).

import type { GameState } from '../types';
import type { IGameService } from './service';
import { MockGameService } from './mockService';
import { createLiveGameService, readBuildBackendMode, type LiveGameServiceConfig } from './liveAdapter';

export interface GameServiceFactoryOptions {
  mode?: 'mock' | 'live';
  savedState?: Partial<GameState> | null;
  liveConfig?: LiveGameServiceConfig;
}

export function createGameService(opts: GameServiceFactoryOptions = {}): IGameService {
  const mode = opts.mode ?? readBuildBackendMode();
  if (mode === 'live') {
    return createLiveGameService(opts.liveConfig);
  }
  return new MockGameService(opts.savedState ?? null);
}
