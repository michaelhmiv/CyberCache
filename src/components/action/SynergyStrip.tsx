/**
 * SynergyStrip — the Gear Loadout's build-identity strip (PR-11).
 *
 * Compact by law: one tappable row naming the active manufacturer
 * gear-set breakpoints and Overclock Combos; tapping opens the
 * Build Synergies sheet with per-maker 2/4-pc progress and every
 * combo's state. All numbers and names come from the mechanics
 * snapshot's ONE synergy resolution (src/content/buildSynergies.ts)
 * — this component resolves nothing itself.
 *
 * Guardrail printed in the sheet: set bonuses are itemization from
 * equipped gear. Manufacturer Standing is a separate system
 * (reputation only) and is never mentioned here as a stat source.
 */
import React, { useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { PxIcon } from '@/components/pixelArt/PxIcon';
import { PickerSheet } from '@/components/common/PickerSheet';
import {
  MANUFACTURER_SYNERGIES,
  OVERCLOCK_COMBOS,
} from '@/content/buildSynergies';
import type { CharacterMechanicsSnapshot } from '@/lib/mechanics/buildCharacterMechanicsSnapshot';
import { legendaryEffectName } from '@/constants/legendaryEffects';
import { SKILL_NODES } from '@/constants/skillTrees';
import { Manufacturer } from '@/types/game';

type SynergySnapshotFields = Pick<
  CharacterMechanicsSnapshot,
  'synergyCounts' | 'activeSynergies' | 'activeCombos'
>;

function nodeName(nodeId: string): string {
  return SKILL_NODES.find((n) => n.id === nodeId)?.name ?? nodeId;
}

export const SynergyStrip: React.FC<{ synergy: SynergySnapshotFields }> = ({ synergy }) => {
  const [sheetOpen, setSheetOpen] = useState(false);
  const { synergyCounts, activeSynergies, activeCombos } = synergy;

  const activeByMaker = useMemo(() => {
    const map = new Map<Manufacturer, number[]>();
    for (const s of activeSynergies) {
      map.set(s.manufacturer, [...(map.get(s.manufacturer) ?? []), s.pieces]);
    }
    return map;
  }, [activeSynergies]);

  const makersWithGear = MANUFACTURER_SYNERGIES.filter(
    (def) => (synergyCounts[def.manufacturer] ?? 0) > 0,
  );
  const hasAny = makersWithGear.length > 0 || activeCombos.length > 0;

  return (
    <>
      <button
        type="button"
        data-testid="synergy-strip"
        onClick={() => setSheetOpen(true)}
        className="mt-2 flex min-h-[44px] w-full items-center gap-2 border border-border bg-surface-raised/60 px-2.5 py-1.5 text-left"
        aria-label="Open build synergies"
      >
        <PxIcon name="rings" size={15} className="shrink-0 text-amber" />
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5">
          {hasAny ? (
            <>
              {makersWithGear.map((def) => {
                const count = synergyCounts[def.manufacturer] ?? 0;
                const active = activeByMaker.get(def.manufacturer) ?? [];
                return (
                  <span key={def.manufacturer} className="inline-flex items-center gap-1 text-[11px] font-bold text-text-primary">
                    {def.manufacturer}
                    <span className="text-text-muted">{count}/4</span>
                    {active.map((pieces) => (
                      <span key={pieces} className="bg-amber/20 px-1 text-[11px] font-black text-amber">
                        {pieces}-pc
                      </span>
                    ))}
                  </span>
                );
              })}
              {activeCombos.map((combo) => (
                <span key={combo.id} className="inline-flex items-center gap-1 text-[11px] font-bold text-purple-300">
                  <PxIcon name="bolt" size={11} />
                  {combo.name}
                </span>
              ))}
            </>
          ) : (
            <span className="text-[11px] font-bold text-text-muted">
              No set bonuses yet — match manufacturers across your gear
            </span>
          )}
        </span>
        <ChevronRight size={15} className="shrink-0 text-text-muted" />
      </button>

      <PickerSheet
        title="Build Synergies"
        subtitle="Set bonuses from equipped gear — separate from Manufacturer Standing"
        subtitleClassName="text-[11px] text-text-muted"
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
      >
        <div className="space-y-4 pt-3">
          {MANUFACTURER_SYNERGIES.map((def) => {
            const count = synergyCounts[def.manufacturer] ?? 0;
            return (
              <div key={def.manufacturer} data-testid={`synergy-sheet-${def.manufacturer}`}>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[13px] font-black text-text-primary">{def.manufacturer}</span>
                  <span className="text-[11px] font-bold text-text-muted">{count} equipped</span>
                </div>
                <div className="mt-1 space-y-1">
                  {def.breakpoints.map((bp) => {
                    const active = count >= bp.pieces;
                    return (
                      <div
                        key={bp.pieces}
                        className={`flex items-center justify-between gap-2 border px-2 py-1.5 ${
                          active ? 'border-amber/50 bg-amber/10' : 'border-border bg-surface/60'
                        }`}
                      >
                        <span className="min-w-0">
                          <span className={`text-[11px] font-black ${active ? 'text-amber' : 'text-text-primary'}`}>
                            {bp.pieces}-pc · {bp.name}
                          </span>
                          <span className="block truncate text-[11px] text-text-muted">{bp.hook}</span>
                        </span>
                        <span className={`shrink-0 text-[11px] font-black ${active ? 'text-amber' : 'text-text-muted'}`}>
                          {active ? 'Active' : `${bp.pieces - count} more`}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}

          <div>
            <div className="text-[13px] font-black text-text-primary">Overclock Combos</div>
            <div className="mt-1 space-y-1">
              {OVERCLOCK_COMBOS.map((def) => {
                const active = activeCombos.find((c) => c.id === def.id);
                return (
                  <div
                    key={def.id}
                    data-testid={`synergy-combo-${def.id}`}
                    className={`flex items-center justify-between gap-2 border px-2 py-1.5 ${
                      active ? 'border-purple-400/50 bg-purple-500/10' : 'border-border bg-surface/60'
                    }`}
                  >
                    <span className="min-w-0">
                      <span className={`text-[11px] font-black ${active ? 'text-purple-300' : 'text-text-primary'}`}>
                        {def.name}
                      </span>
                      <span className="block truncate text-[11px] text-text-muted">
                        {legendaryEffectName(def.legendaryEffectId)} × {nodeName(def.skillNodeId)}
                      </span>
                      <span className="block truncate text-[11px] text-text-muted">{def.hook}</span>
                    </span>
                    <span className={`shrink-0 text-[11px] font-black ${active ? 'text-purple-300' : 'text-text-muted'}`}>
                      {active ? 'Active' : 'Locked'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </PickerSheet>
    </>
  );
};
