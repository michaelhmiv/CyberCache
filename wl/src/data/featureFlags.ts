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

export function isLiveBackendMode(): boolean {
  const raw = typeof __WL_BACKEND_MODE__ === 'string' ? __WL_BACKEND_MODE__.trim().toLowerCase() : 'live';
  return raw !== 'mock';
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
  };
})();
