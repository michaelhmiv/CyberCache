/**
 * Engagement-preview harness fetch backstop (dev only). Chef API
 * calls in the capture rig resolve same-origin — answer the routes
 * the seeded screens read with the seed module's real-shaped
 * bodies, and fail everything else under /api/ fast (503) so
 * mount-time reads settle immediately and NO request can ever
 * reach a real backend from a capture run.
 */
import {
  ACTIVITY_PAGE,
  CACHE_LANE_BODY,
  ENDLESS_ME,
  LEADERBOARD_BOARD,
  LEADERBOARD_ME,
  MAKE_ITEM_BODY,
  MARKET_PAGE,
  OWN_PAGE,
  PULSE_FEED,
  RIVAL_PROFILE,
  WB_CURRENT,
  WB_HISTORY_BODY,
  WEEKLY_BODY,
  buildApiBodies,
} from './engSeed';

export function installEngBackstop() {
  const bodies = buildApiBodies();
  const realFetch = window.fetch.bind(window);
  const json = (body: unknown, status = 200) =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
    );

  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    // Weekly World Boss (PR-08/09)
    if (method === 'GET' && url.includes('/world-boss/current')) {
      return json(WB_CURRENT);
    }
    if (method === 'GET' && url.includes('/world-boss/history')) {
      return json(WB_HISTORY_BODY);
    }
    // Standings + Your Bracket (PR-12)
    if (method === 'GET' && url.includes('/leaderboard/me')) {
      return json(LEADERBOARD_ME);
    }
    if (method === 'GET' && url.includes('/leaderboard/weekly')) {
      return json(WEEKLY_BODY);
    }
    if (method === 'GET' && url.includes('/leaderboard')) {
      return json(LEADERBOARD_BOARD);
    }
    if (method === 'GET' && url.includes('/players/') && url.includes('/public-profile')) {
      return json(RIVAL_PROFILE);
    }
    // World Pulse + salutes (PR-12)
    if (method === 'GET' && url.includes('/world-pulse')) {
      return json(PULSE_FEED);
    }
    if (method === 'POST' && url.includes('/world-pulse/salute')) {
      return json({ verified: true, saluted: true, credits_awarded: 25, salutes_today: 2, daily_cap: 3, idempotent_replay: false });
    }
    // Chaos Chamber (PR-10 mutator state rides the /me body)
    if (method === 'GET' && url.includes('/endless/me')) {
      return json(ENDLESS_ME);
    }
    // Cache lane + the reveal's grant (PR-02/11)
    if (method === 'GET' && url.includes('/caches/me')) {
      return json(CACHE_LANE_BODY);
    }
    if (method === 'POST' && url.includes('/ops/make-item')) {
      return json(MAKE_ITEM_BODY);
    }
    // Standing reads the seeded screens share (pr646 set)
    if (method === 'GET' && url.includes('/market/listings')) {
      return json(url.includes('sellerId=') ? OWN_PAGE : MARKET_PAGE);
    }
    if (method === 'GET' && url.includes('/market/price-stats')) {
      return json({ stats: {} });
    }
    if (method === 'GET' && url.includes('/activity-log/me')) {
      return json(ACTIVITY_PAGE);
    }
    if (method === 'GET' && url.includes('/research/me')) {
      return json({ verified: true, research: bodies.research });
    }
    if (method === 'GET' && url.includes('/cache-rank/me')) {
      return json({ verified: true, cacheRank: bodies.cacheRank });
    }
    if (method === 'GET' && url.includes('/standing/me')) {
      return json({ verified: true, standing: bodies.standing });
    }
    if (method === 'GET' && url.includes('/dispatch/me')) {
      return json({ verified: true, dispatch: bodies.dispatch });
    }
    if (url.includes('/api/') || url.includes('railway.app')) {
      return json({ error: 'harness offline' }, 503);
    }
    return realFetch(input, init);
  };
}
