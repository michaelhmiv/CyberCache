#!/usr/bin/env bash
# Architecture guard — catches forbidden patterns in screens and components.
#
# Run from repo root: bash scripts/guard-architecture.sh
#
# This guard catches the class of mistakes that caused the active-roaming
# blank-screen bug: screen-level reward engines, duplicate type unions,
# and direct gameplay mutations from UI code.
#
# Exit 0 = clean, exit 1 = violations found.
set -euo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

VIOLATIONS=0
SRC="src"

# Files to scan for screen/component violations
SCREENS="$SRC/screens"
COMPONENTS="$SRC/components"

# Allowed files for gameplay mutations (domain stores, RPC clients, sims)
# Format: "filepath:reason"
ALLOWED_MUTATIONS=(
  "$SRC/store/slices/playerSlice.ts:domain owner for player resources"
  "$SRC/store/slices/inventorySlice.ts:domain owner for inventory"  
  "$SRC/store/slices/idleTickerSlice.ts:single ticker (preview-only, no item gen)"
  "$SRC/server/chef.ts:Chef worker — authoritative engine"
  "$SRC/server/routes/claim.ts:Chef API routes"
  "$SRC/store/slices/survivalSlice.ts:domain owner for survival HP"
  "$SRC/store/slices/killCycleSlice.ts:domain owner for kill cycle"
  "$SRC/lib/activity/activitySettlement.ts:offline settlement bridge"
  "$SRC/lib/api/verifiedOps.ts:RPC client wrapper"
  "$SRC/lib/generators/:gear generation utilities"
  "$SRC/lib/combat/:pure combat math (no side effects in screens)"
  "$SRC/lib/simulation/bossSimulator.ts:pure boss simulation"
  "$SRC/content/simulation.ts:XP curve / loot sim"
  "$SRC/lib/chef/chefClient.ts:Chef API client (no gameplay mutations)"
  "$SRC/test/:test files"
  # Screens/components with legitimate user-initiated mutations (not tick engines):
  "$SRC/screens/WorkshopScreen.tsx:workshop refunds (user cancels craft)"
  "$SRC/screens/MarketScreen.tsx:market buy/sell (user transaction)"
  "$SRC/screens/GearYardScreen.tsx:salvage (user breaks down gear)"
  "$SRC/screens/LootScreen.tsx:salvage (user breaks down gear)"
  "$SRC/components/action/DeathOverlay.tsx:user resurrection intent (calls the Chef resurrect op; no local economy mutation since Phase 0 Slice 4)"
)

# Allowed files for Math.random in gameplay contexts
ALLOWED_RANDOM=(
  "$SRC/store/slices/idleTickerSlice.ts:client-preview rolls (server-verified)"
  "$SRC/lib/simulation/bossSimulator.ts:boss attempt simulation"
  "$SRC/lib/combat/:combat damage variation"
  "$SRC/lib/generators/:seed generation for gear"
  "$SRC/lib/activity/activitySettlement.ts:offline settlement rolls"
  "$SRC/lib/pixelArt/:cosmetic particle effects"
  "$SRC/lib/run/runEvents.ts:event ID generation (display-only)"
  "$SRC/test/:test files"
  "$SRC/screens/MarketScreen.tsx:UI ID generation (non-gameplay)"
)

# Allowed setInterval/setTimeout in screens/components
ALLOWED_TIMERS=(
  "$SRC/screens/ActionScreenContextual.tsx:display-only elapsed timer + heartbeat"
  "$SRC/screens/WorkshopScreen.tsx:display-only clock + craft toast"
  "$SRC/components/workshop/TintPanel.tsx:queued-flash dismissal timer (display-only)"
  "$SRC/screens/MarketScreen.tsx:toast dismissal timer"
  "$SRC/components/leaderboard/WeeklyEarningsPanel.tsx:badge-landing highlight dismissal timer (display-only)"
  "$SRC/components/leaderboard/ReportPlayerAction.tsx:report arm/toast dismissal timers (display-only; the report itself posts immediately on confirm)"
  "$SRC/components/market/RepairBoard.tsx:browse-query debounce timer (200ms, display-only)"
  "$SRC/components/pixelArt/pixi/RoamPixiStage.tsx:palette-cache warm-up wait (bounded 25ms poll for the async palette wash to land before textures bake, presentation-only — no gameplay timing)"
  "$SRC/screens/ActivityLogScreen.tsx:search-query debounce timer (350ms, display-only — the search itself is server-side)"
  "$SRC/components/market/ShieldTechBoard.tsx:browse-query debounce timer (200ms, display-only)"
  "$SRC/screens/DashboardScreen.tsx:no setInterval (uses tickFeed store)"
  "$SRC/components/action/DeathOverlay.tsx:resurrection countdown timer (display-only)"
  "$SRC/components/action/SalvageToast.tsx:toast dismissal timer"
  "$SRC/components/action/SwapUndoToast.tsx:toast auto-dismiss timer (display-only)"
  "$SRC/components/activity/SettlementDebugOverlay.tsx:debug overlay display clock"
  "$SRC/components/stats/ActiveBuffPills.tsx:buff countdown display clock (display-only)"
  "$SRC/components/dashboard/HotFlameMark.tsx:hot-area flame flicker cadence (350ms display-only animation; no gameplay timing)"
  "$SRC/components/activity/useLeaveSignals.ts:best-effort leave signal throttle reset"
  "$SRC/components/activity/useActionHeartbeat.ts:live-action sync poll (3s tick-aligned owner cadence; fetches server-authoritative action state, computes and mutates nothing locally)"
  "$SRC/components/fight/BossPrepModal.tsx:fight animation delay (display-only)"
  "$SRC/components/pixelArt/LootMoment.tsx:loot celebration pacing (display-only; advances presentation state, drops already awarded)"
  "$SRC/components/pixelArt/HunterVoiceChip.tsx:voice chip dismissal timer (display-only; clears a shown line after HUNTER_VOICE_CHIP_MS — lines fire on decided state via hunterVoice.ts, the timer computes and mutates nothing)"
  "$SRC/components/dashboard/LiveTurfDiorama.tsx:bench completion-beat pacing (display-only; clears the M1 celebration after LOOT_RISE_MS — completions arrive decided from the workshop mirror, nothing settles locally)"
  "$SRC/components/pixelArt/useDeferredArt.ts:setTimeout fallback for the rAF art-activation pump (display-only; schedules when item art paints, computes and mutates nothing)"
  "$SRC/components/profile/UsernameSetupModal.tsx:username availability debounce (form validation)"
  "$SRC/hooks/useNow.ts:shared reactive clock hook"
  "$SRC/lib/activity/useActionStageOrchestrator.ts:animation beat pacing (display-only)"
  "$SRC/lib/animation/fightTimeline.ts:animation phase timing (display-only)"
  "$SRC/store/runtimeSupabaseSync.ts:debounced save timer"
  "$SRC/test/:test files"
)

is_allowed() {
  local file="$1"
  shift
  local allowed_list=("$@")
  for entry in "${allowed_list[@]}"; do
    local prefix="${entry%%:*}"
    if [[ "$file" == $prefix ]]; then
      return 0
    fi
  done
  return 1
}

echo -e "${YELLOW}=== CyberCache Architecture Guard ===${NC}"
echo ""

# Rule 1: No reward mutation calls in screens/components
echo -n "Rule 1: No reward mutations in screens/components... "
REWARD_CALLS=(
  "addCredits"
  "addXP"
  "addScrap"
  "addMaterial"
  "addEssence"
  "addCacheKeyFragments"
  "addItem"
  "generateAndAdd"
  "generateAndAddWeapon"
  "generateAndAddShield"
  "generateAndAddOrdnance"
  "generateAndAddClassMod"
  "generateAndAddRelic"
  "removeConsumable"
  "defeatBoss"
  "resetPity"
  "unlockBoss"
  "incrementPity"
  "executeBossAttempt"
)

FOUND_REWARDS=""
for dir in "$SCREENS" "$COMPONENTS"; do
  if [ ! -d "$dir" ]; then continue; fi
  while IFS=: read -r file line content; do
    # Skip allowed files, tests, and node_modules
    if is_allowed "$file" "${ALLOWED_MUTATIONS[@]}"; then continue; fi
    if [[ "$file" == *".test."* ]]; then continue; fi
    FOUND_REWARDS+="  $file:$line: $content"$'\n'
  done < <(grep -rn "addCredits\|addXP\|addScrap\|addMaterial\|addEssence\|addCacheKeyFragments\|addItem\|generateAndAdd\|removeConsumable\|defeatBoss\|resetPity\|unlockBoss\|incrementPity\|executeBossAttempt" "$dir" --include="*.ts" --include="*.tsx" 2>/dev/null || true)
done

if [ -n "$FOUND_REWARDS" ]; then
  echo -e "${RED}VIOLATIONS${NC}"
  echo "$FOUND_REWARDS"
  VIOLATIONS=$((VIOLATIONS + 1))
else
  echo -e "${GREEN}OK${NC}"
fi
echo ""

# Rule 2: No gameplay Math.random in screens/components
echo -n "Rule 2: No gameplay Math.random in screens/components... "
FOUND_RANDOM=""
for dir in "$SCREENS" "$COMPONENTS"; do
  if [ ! -d "$dir" ]; then continue; fi
  while IFS=: read -r file line content; do
    if is_allowed "$file" "${ALLOWED_RANDOM[@]}"; then continue; fi
    if [[ "$file" == *".test."* ]]; then continue; fi
    FOUND_RANDOM+="  $file:$line: $content"$'\n'
  done < <(grep -rn "Math\.random" "$dir" --include="*.ts" --include="*.tsx" 2>/dev/null || true)
done

if [ -n "$FOUND_RANDOM" ]; then
  echo -e "${RED}VIOLATIONS${NC}"
  echo "$FOUND_RANDOM"
  VIOLATIONS=$((VIOLATIONS + 1))
else
  echo -e "${GREEN}OK${NC}"
fi
echo ""

# Rule 3: No gameplay setInterval in screens/components
echo -n "Rule 3: No unapproved setInterval in screens/components... "
FOUND_INTERVAL=""
for dir in "$SCREENS" "$COMPONENTS"; do
  if [ ! -d "$dir" ]; then continue; fi
  while IFS=: read -r file line content; do
    if is_allowed "$file" "${ALLOWED_TIMERS[@]}"; then continue; fi
    if [[ "$file" == *".test."* ]]; then continue; fi
    FOUND_INTERVAL+="  $file:$line: $content"$'\n'
  done < <(grep -rn "setInterval\|setTimeout" "$dir" --include="*.ts" --include="*.tsx" 2>/dev/null || true)
done

if [ -n "$FOUND_INTERVAL" ]; then
  echo -e "${RED}VIOLATIONS${NC}"
  echo "$FOUND_INTERVAL"
  VIOLATIONS=$((VIOLATIONS + 1))
else
  echo -e "${GREEN}OK${NC}"
fi
echo ""

# Rule 4: No duplicate TickEventTone unions
echo -n "Rule 4: No duplicate TickEventTone type unions... "
DUPLICATE_TONE=$(grep -rn "type.*Tone.*=.*'xp'.*'loot'" "$SRC" --include="*.ts" --include="*.tsx" 2>/dev/null | grep -v "tickSlice.ts" | grep -v "runEvents.ts" | grep -v ".test." | grep -v "node_modules" || true)
if [ -n "$DUPLICATE_TONE" ]; then
  echo -e "${RED}VIOLATIONS${NC}"
  echo "$DUPLICATE_TONE"
  VIOLATIONS=$((VIOLATIONS + 1))
else
  echo -e "${GREEN}OK${NC}"
fi
echo ""

# Rule 5: No duplicate ActivityKind unions
echo -n "Rule 5: No duplicate ActivityKind type unions... "
DUPLICATE_ACTIVITY=$(grep -rn "type.*ActivityKind\|type.*=.*'none'.*'idle_standby'.*'roaming_loot'" "$SRC" --include="*.ts" --include="*.tsx" 2>/dev/null | grep -v "types/activity.ts" | grep -v "\.test\." | grep -v "node_modules" | grep -v "^[^:]*:[0-9]*:import" || true)
if [ -n "$DUPLICATE_ACTIVITY" ]; then
  echo -e "${RED}VIOLATIONS${NC}"
  echo "$DUPLICATE_ACTIVITY"
  VIOLATIONS=$((VIOLATIONS + 1))
else
  echo -e "${GREEN}OK${NC}"
fi
echo ""

# Rule 6: No localStorage for progression state (outside allowed files)
echo -n "Rule 6: No unapproved localStorage usage... "
ALLOWED_STORAGE=(
  "$SRC/lib/activity/activitySettlement.ts:cross-tab lock (coordination, not progression)"
  "$SRC/components/action/ActionLoadout.tsx:UI collapse preference (not progression)"
  "$SRC/components/gear/GearHub.tsx:UI inventory sort preference — sort key + direction only (display ordering, not progression)"
  "$SRC/components/pixelArt/LootMoment.tsx:UI celebration seen-preference for tap-to-skip (not progression)"
  "$SRC/store/slices/offlineRecapSlice.ts:display-only copy of already-settled offline rewards so the summary can be re-opened after dismissal (not progression; server settlement stays the only economy truth)"
  "$SRC/lib/pixel/headParts.ts:reads the device-local hunter head-variant cosmetic preference (not progression)"
  "$SRC/store/slices/hunterWardrobeSlice.ts:device-local whole-skin worn selection (pure cosmetic presentation state, reshape slice (b); skins carry no stats and no progression — the same class as the head-variant preference)"
  "$SRC/lib/pixel/resumeProbe.ts:reads the device-local resume-probe enable flag only (diagnostic gate for the DEVICE-PROBE-SPEC instrumentation; writes nothing, not progression)"
  "$SRC/lib/perf/longFrameProbe.ts:reads the device-local long-frame-probe enable flag only (diagnostic gate for the MWG performance program's LoAF measurement; writes nothing, not progression)"
  "$SRC/components/dashboard/NextMoveCard.tsx:seen/dismissal markers for the Next Move card — the Course Complete dismissal keyed to the server completion (inherited from the retired ResearchChip card) and the craft-completion seen-set keyed by server jobId (UI preference only; completions are server records, never stored here)"
  "$SRC/components/profile/standingsBadge.ts:device-local seen-week marker for the standings earnings notice (UI state only; earnings are server-settled facts read from the weekly payload, never stored here)"
  "$SRC/auth/useUsernamePrompt.ts:device-local deferral timestamp for the hunter-name prompt's re-ask cadence (UI nag state only; the username itself is a server profile fact read from the account payload, never stored here)"
  "$SRC/auth/useHunterPick.ts:device-local deferral timestamp for the starting-hunter pick's re-ask cadence (UI nag state only, reshape slice (e); the pick itself is a server profile fact — profiles.active_hunter_id read from the account payload — never stored here)"
  "$SRC/lib/feedback/devicePreferences.ts:device-local feedback preferences — haptics on/off, reminder category opt-ins, quiet hours (PR-05; device UX state only, never progression — reminders schedule from server timestamps read live, never stored here)"
  "$SRC/lib/notifications/localReminders.ts:scheduled-reminder ledger — notification id + fire time per (category, entity) so re-syncs replace and cancellations are exact (PR-05; bookkeeping for OS notifications only, the completion times themselves are server facts re-read on every sync, never stored here)"
  "$SRC/store/slices/announcementsSlice.ts:sales-announcement watermark — timestamp + ids of sales already shown in the Sold chip (UI seen-marker only; sales are server ledger facts read from the activity log, never stored here, and a lost watermark re-derives after a silent first-read baseline)"
  "$SRC/lib/boards/boardCallouts.ts:board-callout seen set — ids of first-arrival board introductions already dismissed (UI seen-marker only, PR-07; the callout never gates a board and no progression fact is stored here — a lost set simply re-offers the one-line introductions)"
  "$SRC/screens/SettingsScreen.tsx:writes the device-local hunter head-variant cosmetic preference (not progression)"
  "$SRC/screens/ChestScreen.tsx:UI fast-open cache animation preference (display pacing only, not progression)"
  "$SRC/test/:test files"
)

FOUND_STORAGE=""
while IFS=: read -r file line content; do
  if is_allowed "$file" "${ALLOWED_STORAGE[@]}"; then continue; fi
  if [[ "$file" == *".test."* ]]; then continue; fi
  FOUND_STORAGE+="  $file:$line: $content"$'\n'
done < <(grep -rn "localStorage\|sessionStorage" "$SRC" --include="*.ts" --include="*.tsx" 2>/dev/null | grep -v "node_modules" || true)

if [ -n "$FOUND_STORAGE" ]; then
  echo -e "${RED}VIOLATIONS${NC}"
  echo "$FOUND_STORAGE"
  VIOLATIONS=$((VIOLATIONS + 1))
else
  echo -e "${GREEN}OK${NC}"
fi
echo ""

# Rule 7: As-casts around TickEvent/TickEventTone (in screens/components)
echo -n "Rule 7: Suspicious 'as' casts around event types in screens... "
FOUND_CASTS=""
while IFS=: read -r file line content; do
  if [[ "$file" == *".test."* ]]; then continue; fi
  FOUND_CASTS+="  $file:$line: $content"$'\n'
done < <(grep -rn "as TickEventTone\|as TickEvent\|as DisplayGainTone" "$SCREENS" "$COMPONENTS" --include="*.ts" --include="*.tsx" 2>/dev/null | grep -v "runEvents.ts" || true)

if [ -n "$FOUND_CASTS" ]; then
  echo -e "${YELLOW}WARNING (review, not necessarily a violation)${NC}"
  echo "$FOUND_CASTS"
  # Warnings don't increment violation count — they need human review
else
  echo -e "${GREEN}OK${NC}"
fi
echo ""

# Rule 8: Runtime snapshots must not hydrate economy truth
echo -n "Rule 8: Runtime snapshots do not restore economy truth... "
SNAPSHOT_FILE="$SRC/store/runtimeSupabaseSync.ts"
FOUND_SNAPSHOT_AUTHORITY=""
if [ -f "$SNAPSHOT_FILE" ]; then
  FOUND_SNAPSHOT_AUTHORITY=$(grep -n "snapshotOnlyItems\|credits:.*player\.\|xp:.*player\.\|scrap:.*player\.\|cacheKeys:.*player\.\|cacheKeyFragments:.*player\.\|materials:.*player\.\|essences:.*player\.\|defeatedBossIds:.*boss\.\|unlockedBossIds:.*boss\.\|attemptHistory:.*boss\.\|listings:.*market\.\|history:.*market\.\|spent:.*skills" "$SNAPSHOT_FILE" || true)
fi
if [ -n "$FOUND_SNAPSHOT_AUTHORITY" ]; then
  echo -e "${RED}VIOLATIONS${NC}"
  echo "$FOUND_SNAPSHOT_AUTHORITY"
  VIOLATIONS=$((VIOLATIONS + 1))
else
  echo -e "${GREEN}OK${NC}"
fi
echo ""

# Rule 9: Crafting is server-timed (migration 0024). The client must
# hold NO craft timer math and no caller of the deprecated client-queue
# claim op — jobs settle only through the server settler.
echo -n "Rule 9: No client-side craft timer math or deprecated craft claims... "
FOUND_CRAFT_TIMERS=$(grep -rn "processOfflineCrafting\|getCraftTimeWithReduction" "$SRC" || true)
FOUND_CRAFT_CLAIMS=$(grep -rn "claimCraftedConsumable" "$SRC/screens" "$SRC/components" "$SRC/store" 2>/dev/null || true)
if [ -n "$FOUND_CRAFT_TIMERS" ] || [ -n "$FOUND_CRAFT_CLAIMS" ]; then
  echo -e "${RED}VIOLATIONS${NC}"
  echo "$FOUND_CRAFT_TIMERS"
  echo "$FOUND_CRAFT_CLAIMS"
  VIOLATIONS=$((VIOLATIONS + 1))
else
  echo -e "${GREEN}OK${NC}"
fi
echo ""

# Summary
echo "---"
if [ "$VIOLATIONS" -eq 0 ]; then
  echo -e "${GREEN}Architecture guard passed — 0 violations.${NC}"
  exit 0
else
  echo -e "${RED}Architecture guard FAILED — $VIOLATIONS rule(s) have violations.${NC}"
  echo "Review each violation. If false positive, add the file to the allowlist with a reason."
  exit 1
fi
