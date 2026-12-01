/**
 * MWG fix batch PR 2 (items 9–11) — behavior pins.
 *
 * Item 9 (sheet chrome): every sheet gets Esc dismissal, a focus
 * trap, focus restore to the opener, and a document scroll lock via
 * the shared useSheetChrome hook. Pinned here through PickerSheet
 * (the shared chrome every picker rides) plus the nested-stack rule:
 * one Esc closes only the topmost sheet.
 *
 * Item 10 (content-visibility): the two un-windowed long lists —
 * Market listing rows and Collections entry rows — carry
 * `content-visibility: auto` with an intrinsic size taken from the
 * rows' real geometry, so off-screen rows skip rendering without
 * scrollbar jumps.
 *
 * Item 11 (clickable MobileCard): a card with onClick renders as a
 * real <button> (focusable, announced, click-activated) with the
 * div's painted grammar unchanged; a card without onClick stays a
 * div.
 */
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PickerSheet } from '@/components/common/PickerSheet';
import { MobileCard } from '@/components/layout/MobileCard';
import { ListingRow } from '@/components/market/ListingRow';
import { CollectionsPanel } from '@/components/profile/CollectionsPanel';
import type { Listing } from '@/types/market';

afterEach(() => {
  cleanup();
  // The scroll lock is module state — a leaked lock would poison the
  // next test's assertions, so assert the document is clean.
  expect(document.body.style.overflow).toBe('');
  document.body.style.overflow = '';
  document.documentElement.style.overflow = '';
});

const SheetHarness: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        Open sheet
      </button>
      {open && (
        <PickerSheet
          title="Pick an item"
          onClose={() => {
            setOpen(false);
            onClose();
          }}
        >
          <button type="button">First action</button>
          <button type="button">Last action</button>
        </PickerSheet>
      )}
    </div>
  );
};

describe('item 9 — sheet chrome (useSheetChrome via PickerSheet)', () => {
  it('Escape closes the sheet', () => {
    const onClose = vi.fn();
    render(<SheetHarness onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open sheet' }));
    expect(screen.getByTestId('picker-sheet-overlay')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('picker-sheet-overlay')).not.toBeInTheDocument();
  });

  it('locks document scroll while open and releases it on close', () => {
    render(<SheetHarness onClose={vi.fn()} />);
    expect(document.body.style.overflow).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Open sheet' }));
    expect(document.body.style.overflow).toBe('hidden');
    expect(document.documentElement.style.overflow).toBe('hidden');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.body.style.overflow).toBe('');
    expect(document.documentElement.style.overflow).toBe('');
  });

  it('moves focus into the sheet on open and restores it to the opener on close', () => {
    render(<SheetHarness onClose={vi.fn()} />);
    const opener = screen.getByRole('button', { name: 'Open sheet' });
    opener.focus();
    fireEvent.click(opener);

    const overlay = screen.getByTestId('picker-sheet-overlay');
    expect(overlay.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(opener);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.activeElement).toBe(opener);
  });

  it('traps Tab inside the sheet: wraps last → first and Shift+Tab first → last', () => {
    render(<SheetHarness onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open sheet' }));

    const closeButton = screen.getByLabelText('Close picker');
    const lastAction = screen.getByRole('button', { name: 'Last action' });

    lastAction.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(closeButton);

    closeButton.focus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(lastAction);
  });

  it('one Escape closes only the topmost of two stacked sheets', () => {
    const onCloseOuter = vi.fn();
    const onCloseInner = vi.fn();
    render(
      <>
        <PickerSheet title="Outer" onClose={onCloseOuter}>
          <div>outer body</div>
        </PickerSheet>
        <PickerSheet title="Inner" onClose={onCloseInner} overlayZClass="z-[70]">
          <div>inner body</div>
        </PickerSheet>
      </>,
    );

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onCloseInner).toHaveBeenCalledTimes(1);
    expect(onCloseOuter).not.toHaveBeenCalled();
  });

  it('exposes dialog semantics on the panel now that the trap is real', () => {
    render(
      <PickerSheet title="Pick an item" onClose={vi.fn()}>
        <div>List</div>
      </PickerSheet>,
    );
    const dialog = screen.getByRole('dialog', { name: 'Pick an item' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
  });
});

describe('item 11 — clickable MobileCard', () => {
  it('renders a real button when onClick is present: focusable and click-activated', () => {
    const onClick = vi.fn();
    render(
      <MobileCard onClick={onClick} rarityColor="#7FD4FF">
        <span>Boss card</span>
      </MobileCard>,
    );

    const card = screen.getByRole('button', { name: /Boss card/ });
    expect(card.tagName).toBe('BUTTON');
    expect(card.getAttribute('type')).toBe('button');
    card.focus();
    expect(document.activeElement).toBe(card);
    fireEvent.click(card);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('keeps the painted grammar of the div card (classes + spine style)', () => {
    render(
      <MobileCard onClick={vi.fn()} rarityColor="#7FD4FF" className="space-y-2">
        <span>Boss card</span>
      </MobileCard>,
    );
    const card = screen.getByRole('button', { name: /Boss card/ });
    expect(card.className).toContain('bl-card');
    expect(card.className).toContain('relative');
    expect(card.className).toContain('p-2.5');
    expect(card.className).toContain('cursor-pointer');
    expect(card.className).toContain('active:brightness-110');
    expect(card.className).toContain('space-y-2');
    expect((card as HTMLElement).style.borderLeftWidth).toBe('5px');
    expect((card as HTMLElement).style.borderLeftColor).toBe('rgb(127, 212, 255)');
  });

  it('stays a plain div without onClick, so nested real buttons keep their own semantics', () => {
    render(
      <MobileCard>
        <button type="button">Inner action</button>
      </MobileCard>,
    );
    expect(screen.getByRole('button', { name: 'Inner action' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Inner action/ })).toBe(
      screen.getByRole('button', { name: 'Inner action' }),
    );
    const card = screen.getByText('Inner action').closest('.bl-card');
    expect(card?.tagName).toBe('DIV');
  });
});

const materialListing: Listing = {
  id: 'listing-1',
  sellerId: 'seller-9',
  sellerName: 'Rook Sandoval',
  sellerType: 'player',
  kind: 'material',
  itemId: null,
  itemSnapshot: null,
  vehicleSnapshot: null,
  category: null,
  displayName: 'Scrap Metal',
  quantity: 4,
  qualityPercent: null,
  consumableType: null,
  materialId: 'scrap_metal',
  essenceId: null,
  partId: null,
  tintPaletteId: null,
  skinId: null,
  identityKey: null,
  weaponType: null,
  element: null,
  rarity: null,
  itemLevel: null,
  price: 900,
  unitPrice: 225,
  listedAt: Date.now() - 60_000,
  feePaid: 45,
};

describe('item 10 — content-visibility on the un-windowed long lists', () => {
  it('market listing rows skip off-screen rendering with their real intrinsic height', () => {
    render(
      <ListingRow listing={materialListing} index={0} reduceMotion now={Date.now()} sellerLabel={<>Seller · Rook Sandoval</>} />,
    );
    const row = screen.getByTestId('market-list-row');
    expect(row.style.contentVisibility).toBe('auto');
    expect(row.style.containIntrinsicSize).toBe('auto 46px');
    // The painted row is untouched: same anatomy classes as before.
    expect(row.className).toContain('min-h-[46px]');
  });

  it('collection entry rows carry the same treatment at their own height', () => {
    render(<CollectionsPanel payload={null} cores={0} />);
    const entry = screen.getAllByTestId(/^collection-entry-/)[0];
    expect(entry.style.contentVisibility).toBe('auto');
    expect(entry.style.containIntrinsicSize).toBe('auto 57px');
    expect(entry.style.minHeight).toBe('52px');
  });
});
