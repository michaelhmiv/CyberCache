// Feature flags gating cut / deferred §2 prototype-only systems in live mode.
//
// In live mode (the default production build), all cut/deferred §2 systems are
// hidden and non-executable — never mock-backed:
//   - Data Slots (removed by owner law, migration 0074)
//   - Social Sphere (follows, rivals, commendations, callsigns, distress signals, public log)
//   - Crews & Crew Stash
//   - PvP Arena Duels
//   - Rival Bounties
//   - Syndicate Wars & Allegiance
//   - Market Extensions (Auctions, Buy Orders/WTB, Haggle Offers, Bundles)
//   - Sector Mutators, Shifting Sub-Zones & Interactive Encounter Chains
//   - Onboarding currency-minting claims (visual tour ONLY in live mode)
//
// Guided Milestones are server-backed (GET /api/milestones/me, POST /api/milestones/claim)
// and enabled in live mode.

declare const __WL_BACKEND_MODE__: string | undefined;
declare const __WL_CRAZYGAMES_BUILD__: boolean | undefined;
declare const __WL_CRAZYGAMES_PHASE__: string | undefined;

export function isLiveBackendMode(): boolean {
  const raw = typeof __WL_BACKEND_MODE__ === 'string' ? __WL_BACKEND_MODE__.trim().toLowerCase() : 'live';
  return raw !== 'mock';
}

/**
 * CrazyGames flavour gate (slice 1 packaging defines, read through the same
 * `typeof` guards as the backend-mode define above: a normal `npm run build`
 * defines the build flag false and phase "basic", a flavour build defines
 * true plus the phase the pack was built with).
 */
export function isCrazyGamesBuild(): boolean {
  return typeof __WL_CRAZYGAMES_BUILD__ === 'boolean' ? __WL_CRAZYGAMES_BUILD__ : false;
}

export function getCrazyGamesPhase(): string {
  const raw = typeof __WL_CRAZYGAMES_PHASE__ === 'string' ? __WL_CRAZYGAMES_PHASE__.trim().toLowerCase() : '';
  return raw === 'full' ? 'full' : 'basic';
}

/**
 * True only for a CrazyGames build in the Basic phase: ads are disabled
 * platform-side there, so the rewarded buttons and Free Boost badges are
 * not rendered at all (key opening and normal bench work stay available).
 * Full-phase CrazyGames builds and every non-CrazyGames build return false.
 */
export function isCrazyGamesBasicPhase(
  build: boolean = isCrazyGamesBuild(),
  phase: string = getCrazyGamesPhase(),
): boolean {
  return build && phase.trim().toLowerCase() === 'basic';
}

export interface WlFeatureFlags {
  /** Data Slots mini-game (removed by owner law, migration 0074). Always false in live mode. */
  readonly dataSlots: boolean;
  /** Social Sphere: follows, rivals, commendations, callsigns, distress signals, public log. */
  readonly socialSphere: boolean;
  /** Crews & shared crew stash. */
  readonly crews: boolean;
  /** PvP Arena Duels. */
  readonly arenaDuels: boolean;
  /** Player-posted Rival Bounties. */
  readonly rivalBounties: boolean;
  /** Syndicate Wars & faction allegiance. */
  readonly syndicateWars: boolean;
  /** Market extensions: Auctions, WTB Buy Orders, Haggle Offers, Bundles. */
  readonly marketExtensions: boolean;
  /** Sector Mutators, Shifting Sub-Zones & Interactive Encounter Chains. */
  readonly sectorMutatorsAndEncounters: boolean;
  /** Guided Milestones claim/mint button. Server-backed via /api/milestones/claim. */
  readonly milestonesClaim: boolean;
  /** Onboarding gift claim/mint button. False in live mode (visual tour ONLY). */
  readonly onboardingClaim: boolean;
  /** CrazyGames flavour build (slice 1 `__WL_CRAZYGAMES_BUILD__` define). */
  readonly crazyGamesBuild: boolean;
  /**
   * CrazyGames Basic phase (`__WL_CRAZYGAMES_PHASE__` = "basic" on a
   * CrazyGames flavour build): rewarded buttons/badges are not rendered.
   * Always false in Full phase and in non-CrazyGames builds.
   */
  readonly crazyGamesBasicPhase: boolean;
}

export const FEATURE_FLAGS: WlFeatureFlags = (() => {
  const isMock = !isLiveBackendMode();
  return {
    dataSlots: false,
    socialSphere: isMock,
    crews: isMock,
    arenaDuels: isMock,
    rivalBounties: isMock,
    syndicateWars: isMock,
    marketExtensions: isMock,
    sectorMutatorsAndEncounters: isMock,
    milestonesClaim: true,
    onboardingClaim: isMock,
    crazyGamesBuild: isCrazyGamesBuild(),
    crazyGamesBasicPhase: isCrazyGamesBasicPhase(),
  };
})();
