/**
 * PR-10 UI pins: the Counter Stance card on Boss Prep, the telegraph
 * counter mark on the boss stage, and the Chamber Contract Draft
 * sheet.
 *
 *  - The card offers exactly the two stances, states mechanics in
 *    the boss's own special name, and toggles (tap again to stand
 *    down).
 *  - The stage's special telegraph carries the priced stance's mark
 *    (GUARDED / PUNISH WINDOW) only when a stance was priced.
 *  - The draft sheet presents the dealt hand (content defs by id)
 *    and reports the pick as intent.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { BossFightStageDom } from '@/components/pixelArt/BossFightStage';
import { CounterStanceCard } from '@/components/fight/CounterStanceCard';
import { EndlessMutatorDraft } from '@/components/fight/EndlessMutatorDraft';
import { FIXTURE_PHASES, FIXTURE_WEAPON, freezeSnapshot } from '@/harness/fightFixture';
import { REGION_1_BOSSES } from '../constants/bosses';
import { endlessMutatorDef, endlessMutatorOffer } from '@/content/endless';

vi.mock('@/lib/feedback/sfx', () => ({
  playTone: vi.fn(),
  playSfxEvent: vi.fn(),
  initAudio: vi.fn(),
  setSfxEnabled: vi.fn(),
}));

const CADENCE = REGION_1_BOSSES.find((b) => b.id === 'dune_tyrant')!.cadence!;

describe('CounterStanceCard', () => {
  it('offers both stances in the special\u2019s own terms and toggles the pick', () => {
    const onSelect = vi.fn();
    const { rerender } = render(
      <CounterStanceCard cadence={CADENCE} stance={null} onSelect={onSelect} />,
    );
    expect(screen.getByTestId('counter-stance-card')).toBeTruthy();
    expect(screen.getByTestId('counter-stance-guard').textContent).toContain('Guard Special');
    expect(screen.getByTestId('counter-stance-guard').textContent).toContain(CADENCE.specialName);
    expect(screen.getByTestId('counter-stance-punish').textContent).toContain('Punish Wind-up');
    // Intel law: no odds language anywhere on the card.
    expect(screen.getByTestId('counter-stance-card').textContent).not.toMatch(/win chance|odds|readiness/i);

    fireEvent.click(screen.getByTestId('counter-stance-guard'));
    expect(onSelect).toHaveBeenCalledWith('guard');

    rerender(<CounterStanceCard cadence={CADENCE} stance="guard" onSelect={onSelect} />);
    fireEvent.click(screen.getByTestId('counter-stance-guard'));
    expect(onSelect).toHaveBeenCalledWith(null);
    fireEvent.click(screen.getByTestId('counter-stance-punish'));
    expect(onSelect).toHaveBeenCalledWith('punish');
  });
});

describe('BossFightStageDom — counter stance telegraph mark', () => {
  it('the special phase carries the GUARDED mark when guard was priced', () => {
    render(
      <BossFightStageDom
        timeline={freezeSnapshot(3)}
        phases={FIXTURE_PHASES}
        bossId="dune_tyrant"
        weapon={FIXTURE_WEAPON}
        counterStance="guard"
      />,
    );
    expect(screen.getByTestId('boss-special-counter').textContent).toContain('GUARDED');
  });

  it('the special phase carries the PUNISH WINDOW mark when punish was priced', () => {
    render(
      <BossFightStageDom
        timeline={freezeSnapshot(3)}
        phases={FIXTURE_PHASES}
        bossId="dune_tyrant"
        weapon={FIXTURE_WEAPON}
        counterStance="punish"
      />,
    );
    expect(screen.getByTestId('boss-special-counter').textContent).toContain('PUNISH WINDOW');
  });

  it('no stance priced — the telegraph renders unmarked, exactly as shipped', () => {
    render(
      <BossFightStageDom
        timeline={freezeSnapshot(3)}
        phases={FIXTURE_PHASES}
        bossId="dune_tyrant"
        weapon={FIXTURE_WEAPON}
      />,
    );
    expect(screen.getByTestId('boss-special-telegraph')).toBeTruthy();
    expect(screen.queryByTestId('boss-special-counter')).toBeNull();
  });
});

describe('EndlessMutatorDraft sheet', () => {
  it('presents the dealt hand from the content defs and reports the pick', () => {
    const offer = endlessMutatorOffer('draft-sheet-run', 5, []);
    expect(offer.length).toBe(3);
    const onPick = vi.fn();
    render(
      <EndlessMutatorDraft offerIds={offer} depth={5} busy={false} onPick={onPick} onClose={() => {}} />,
    );
    expect(screen.getByTestId('endless-mutator-draft')).toBeTruthy();
    for (const id of offer) {
      const option = screen.getByTestId(`endless-mutator-option-${id}`);
      expect(option.textContent).toContain(endlessMutatorDef(id)!.name);
      expect(option.textContent).toContain(endlessMutatorDef(id)!.blurb);
    }
    fireEvent.click(screen.getByTestId(`endless-mutator-option-${offer[1]}`));
    expect(onPick).toHaveBeenCalledWith(offer[1]);
  });

  it('an offer of unknown ids renders nothing (no forgeable surface)', () => {
    render(
      <EndlessMutatorDraft offerIds={['not-a-mutator']} depth={5} busy={false} onPick={() => {}} onClose={() => {}} />,
    );
    expect(screen.queryByTestId('endless-mutator-draft')).toBeNull();
  });
});
