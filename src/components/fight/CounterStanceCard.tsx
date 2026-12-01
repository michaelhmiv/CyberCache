import React from 'react';
import { COUNTER_STANCE_DEFS, type CounterStanceId } from '@/content/counterStance';
import type { BossCadence } from '../../types/boss';

/**
 * CounterStanceCard — the pre-fight Counter Stance on Boss Prep
 * (PR-10, owner-ruled Option A), sitting alongside the Action Skill
 * card. Shown only when the boss carries an authored cadence: the
 * player picks ONE counter tactic for the telegraphed special —
 * Guard Special (the special lands at half damage) or Punish
 * Wind-up (shield break rises while the special charges) — or
 * neither.
 *
 * The pick is INTENT only: the stance's terms are priced by the
 * Chef inside the shared simulator from the content constants
 * (src/content/counterStance.ts), never from anything this card
 * sends beyond the stance id. Intel law: the copy states mechanics
 * and cadence facts only — never a win chance or a readiness
 * verdict.
 */

const STANCE_ACCENT: Record<CounterStanceId, string> = {
  guard: '#7DD3FC',
  punish: '#FFC93C',
};

export const CounterStanceCard: React.FC<{
  cadence: BossCadence;
  stance: CounterStanceId | null;
  onSelect: (next: CounterStanceId | null) => void;
}> = ({ cadence, stance, onSelect }) => {
  return (
    <div className="space-y-2 border-2 border-border bg-bg/70 p-3" data-testid="counter-stance-card">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[11px] font-black uppercase tracking-[0.22em] text-cyan-300">Counter Stance</div>
        <div className="text-[11px] text-text-muted">
          {cadence.specialName} every {cadence.specialEverySeconds}s · {cadence.windupSeconds}s wind-up
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {COUNTER_STANCE_DEFS.map((def) => {
          const active = stance === def.id;
          const accent = STANCE_ACCENT[def.id];
          return (
            <button
              key={def.id}
              type="button"
              data-testid={`counter-stance-${def.id}`}
              aria-pressed={active}
              onClick={() => onSelect(active ? null : def.id)}
              className={`min-h-[44px] space-y-1 p-2.5 text-left ${active ? 'border-2' : 'bl-secondary'}`}
              style={active ? { borderColor: accent, backgroundColor: `${accent}1f` } : undefined}
            >
              <div className="text-xs font-black uppercase tracking-wider" style={{ color: active ? accent : undefined }}>
                {def.name}
              </div>
              <div className="text-[11px] leading-snug text-text-secondary">{def.blurb(cadence.specialName)}</div>
            </button>
          );
        })}
      </div>
      <div className="text-[11px] text-text-muted">
        {stance
          ? 'The stance prices into this attempt. Tap it again to stand down.'
          : 'No stance — the special lands at full strength, uncountered.'}
      </div>
    </div>
  );
};
