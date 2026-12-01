import React from 'react';
import { PickerSheet } from '@/components/common/PickerSheet';
import {
  endlessMutatorDef,
  type EndlessMutatorArchetype,
} from '@/content/endless';

/**
 * EndlessMutatorDraft — the 1-of-3 Chamber Contract Draft sheet
 * (PR-10, migration 0108). Dealt by the server into the run's
 * pending_mutator_offer on a milestone clear; this sheet only
 * presents the dealt hand and reports the pick as intent — the
 * applier validates the id against the stored offer, so nothing
 * here can mint a contract that was never dealt.
 *
 * A signed contract holds for the REST OF THE RUN and wipes at run
 * end. Skipping the draft (closing the sheet) leaves the offer
 * pending — the run view keeps a reopen button — until the next
 * milestone deals a fresh hand over it.
 */

const ARCHETYPE_LABEL: Record<EndlessMutatorArchetype, string> = {
  power: 'Pure Power',
  greed: 'Greedy Risk',
  pivot: 'Tactical Pivot',
};

const ARCHETYPE_COLOR: Record<EndlessMutatorArchetype, string> = {
  power: '#7DD3FC',
  greed: '#FFC93C',
  pivot: '#4ADE80',
};

export const EndlessMutatorDraft: React.FC<{
  /** The dealt hand: mutator ids from the run's stored offer. */
  offerIds: string[];
  /** The milestone depth that dealt this hand. */
  depth: number;
  busy: boolean;
  onPick: (mutatorId: string) => void;
  onClose: () => void;
}> = ({ offerIds, depth, busy, onPick, onClose }) => {
  const defs = offerIds
    .map((id) => endlessMutatorDef(id))
    .filter((def): def is NonNullable<typeof def> => !!def);
  if (defs.length === 0) return null;
  return (
    <PickerSheet
      title="Chamber Contract Draft"
      subtitle={`Depth ${depth} milestone — pick 1 of ${defs.length}. It holds for the rest of the run.`}
      subtitleClassName="text-[11px] text-text-muted"
      onClose={onClose}
    >
      <div className="space-y-2 pt-3" data-testid="endless-mutator-draft">
        {defs.map((def) => (
          <button
            key={def.id}
            type="button"
            data-testid={`endless-mutator-option-${def.id}`}
            disabled={busy}
            onClick={() => onPick(def.id)}
            className="bl-secondary w-full space-y-1 p-3 text-left disabled:opacity-50"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13px] font-black text-text-primary">{def.name}</span>
              <span
                className="shrink-0 text-[11px] font-black uppercase tracking-wider"
                style={{ color: ARCHETYPE_COLOR[def.archetype] }}
              >
                {ARCHETYPE_LABEL[def.archetype]}
              </span>
            </div>
            <div className="text-[11px] leading-snug text-text-secondary">{def.blurb}</div>
          </button>
        ))}
        <div className="pt-1 text-[11px] text-text-muted">
          Contracts stack — each milestone signs one more. Every contract wipes when the run ends.
        </div>
      </div>
    </PickerSheet>
  );
};
