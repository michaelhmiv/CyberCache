/**
 * DiscoveredCombosPanel — the Hunter hub's build-identity record
 * (PR-11): the manufacturer set breakpoints and Overclock Combos the
 * CURRENTLY EQUIPPED build has discovered, read from the mechanics
 * snapshot's one synergy resolution. Names and hooks only — the
 * numbers live in Totals & Sources, the full catalog lives in the
 * Gear page's Build Synergies sheet.
 */
import React from 'react';
import { TmPanel, TmPanelLabel } from './profileTelemetry';
import { TM_FAINT, TM_GOLD, TM_INK, tmHeadStyle, tmMonoStyle } from './profileTelemetryTheme';
import { PxIcon } from '@/components/pixelArt/PxIcon';
import type { CharacterMechanicsSnapshot } from '@/lib/mechanics/buildCharacterMechanicsSnapshot';
import { legendaryEffectName } from '@/constants/legendaryEffects';
import { SKILL_NODES } from '@/constants/skillTrees';

type SynergyFields = Pick<CharacterMechanicsSnapshot, 'activeSynergies' | 'activeCombos'>;

export const DiscoveredCombosPanel: React.FC<{ synergy: SynergyFields }> = ({ synergy }) => {
  const { activeSynergies, activeCombos } = synergy;
  const discovered = activeSynergies.length + activeCombos.length;
  return (
    <TmPanel testId="profile-discovered-combos">
      <TmPanelLabel
        label="Build Identity"
        right={discovered > 0 ? `${discovered} discovered` : 'None yet'}
        rightColor={discovered > 0 ? TM_GOLD : TM_FAINT}
      />
      {discovered === 0 ? (
        <div className="text-[11px]" style={{ ...tmMonoStyle, color: TM_FAINT }}>
          No set bonuses or combos on this build — match manufacturers, pair a legendary with its skill node.
        </div>
      ) : (
        <div className="space-y-2">
          {activeSynergies.length > 0 && (
            <div className="space-y-1">
              {activeSynergies.map((s) => (
                <div
                  key={`${s.manufacturer}-${s.pieces}`}
                  className="flex items-start justify-between gap-3 border-b border-border/40 pb-1 last:border-b-0"
                >
                  <div className="flex min-w-0 items-start gap-2">
                    <PxIcon name="rings" size={13} className="mt-[2px] shrink-0 text-amber" />
                    {/* Names print in full, wrapping when they need the
                        room (DESIGN.md names-in-full law) — never
                        truncate: the 4-pc lines outgrow one row at
                        phone width. */}
                    <span className="min-w-0 text-xs font-bold" style={{ ...tmHeadStyle, color: TM_INK }}>
                      {s.manufacturer} {s.pieces}-pc — {s.name}
                    </span>
                  </div>
                  <span className="shrink-0 text-[11px]" style={{ ...tmMonoStyle, color: TM_FAINT }}>{s.hook}</span>
                </div>
              ))}
            </div>
          )}
          {activeCombos.length > 0 && (
            <div className="space-y-1">
              <div className="text-[11px] font-black uppercase tracking-wide" style={{ ...tmMonoStyle, color: TM_FAINT }}>
                Discovered Combos
              </div>
              {activeCombos.map((combo) => (
                <div
                  key={combo.id}
                  data-testid={`profile-combo-${combo.id}`}
                  className="border-b border-border/40 pb-1 last:border-b-0"
                >
                  {/* Name + hook share the synergy rows' line; the
                      pair stacks beneath at full width, indented to
                      the name's edge. Names print in full, wrapping
                      (DESIGN.md names-in-full law) — the old
                      side-by-side truncate spans ellipsized both
                      names at phone width ("Fu…", "The Accounta…"),
                      and a wrapping names column beside the hook
                      squeezed the pair into a word-per-line stack. */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-2">
                      <PxIcon name="bolt" size={13} className="mt-[2px] shrink-0 text-purple-300" />
                      <span className="min-w-0 text-xs font-bold" style={{ ...tmHeadStyle, color: TM_INK }}>
                        {combo.name}
                      </span>
                    </div>
                    <span className="shrink-0 text-[11px]" style={{ ...tmMonoStyle, color: TM_FAINT }}>{combo.hook}</span>
                  </div>
                  <div className="mt-0.5 pl-[21px] text-[11px] leading-snug" style={{ ...tmMonoStyle, color: TM_FAINT }}>
                    {legendaryEffectName(combo.legendaryEffectId)} ×{' '}
                    {SKILL_NODES.find((n) => n.id === combo.skillNodeId)?.name ?? combo.skillNodeId}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </TmPanel>
  );
};
