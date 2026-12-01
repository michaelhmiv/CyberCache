/**
 * MWG fix batch PR 1 (brief: cybercache-prep/mwg-audit/brief.md;
 * Modern Web Guidance v1.0.3, pinned) — behavior pins for the
 * mechanical + semantics batch:
 *
 *  1. PresetSwitcher Enter handlers are IME-safe (isComposing /
 *     keyCode 229 never submit mid-composition).
 *  2. Username format errors surface on blur/submit, never
 *     mid-typing, clear the moment the value is valid, and are
 *     wired with aria-invalid / aria-describedby; the field
 *     carries autoComplete="username".
 *  3+7. index.css / index.html carry color-scheme: dark, the
 *     standard scrollbar properties, overscroll containment, and
 *     viewport-fit=cover.
 *  4. refreshSession bounds its fetch with
 *     AbortSignal.timeout(API_REQUEST_TIMEOUT_MS).
 *  6. BottomNav marks the active tab aria-current="page".
 *  8. The Strip shows ChipRail's edge fade + › glyph only while
 *     content is hidden to the right.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const prefStore = vi.hoisted(() => new Map<string, string>());
vi.mock('@capacitor/preferences', () => ({
  Preferences: {
    get: async ({ key }: { key: string }) => ({ value: prefStore.get(key) ?? null }),
    set: async ({ key, value }: { key: string; value: string }) => { prefStore.set(key, value); },
    remove: async ({ key }: { key: string }) => { prefStore.delete(key); },
  },
}));

vi.mock('@/auth/AuthProvider', () => ({
  useAuth: () => ({ refreshAccount: vi.fn(async () => {}) }),
}));

const setUsernameMock = vi.hoisted(() => vi.fn(async () => ({ ok: true as const })));
vi.mock('@/lib/api/usernameService', () => ({
  isUsernameAvailable: vi.fn(async () => true),
  setUsername: setUsernameMock,
}));

vi.mock('framer-motion', async (importOriginal) => {
  const actual = await importOriginal<typeof import('framer-motion')>();
  return { ...actual, useReducedMotion: () => true };
});

globalThis.IntersectionObserver = vi.fn(function (this: unknown, callback: IntersectionObserverCallback) {
  return {
    observe: (target: Element) => callback([{ isIntersecting: true, target } as unknown as IntersectionObserverEntry], {} as IntersectionObserver),
    unobserve: () => undefined,
    disconnect: () => undefined,
  };
}) as unknown as typeof IntersectionObserver;

import { BottomNav } from '@/components/layout/BottomNav';
import { ResourceBar } from '@/components/layout/ResourceBar';
import { PresetSwitcher } from '@/components/action/PresetSwitcher';
import { UsernameSetupModal } from '@/components/profile/UsernameSetupModal';
import { useLoadoutPresetsStore } from '@/store/slices/loadoutPresetsSlice';
import { usePlayerStore, useInventoryStore } from '@/store';
import { refreshSession, resetSessionStateForTests, setSession, type ChefSession } from '@/lib/api/session';
import { API_REQUEST_TIMEOUT_MS } from '@/lib/api/config';

const sessionBody = (overrides: Partial<ChefSession> = {}): ChefSession => ({
  accessToken: 'access-1',
  refreshToken: 'refresh-1',
  refreshExpiresAt: new Date(Date.now() + 24 * 3600_000).toISOString(),
  account: { id: 'player-1', email: null, isGuest: true, emailVerified: false },
  ...overrides,
});

describe('BottomNav — aria-current (MWG navbar)', () => {
  it('marks only the active tab as the current page', () => {
    render(<BottomNav activeTab="market" onChange={() => undefined} />);
    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(4);
    const byLabel = new Map(buttons.map((b) => [b.textContent ?? '', b]));
    expect(byLabel.get('Market')).toHaveAttribute('aria-current', 'page');
    for (const label of ['Home', 'Gear', 'Hunter']) {
      expect(byLabel.get(label)).not.toHaveAttribute('aria-current');
    }
  });
});

describe('UsernameSetupModal — validation timing + wiring (MWG validate-input-after-interaction)', () => {
  const FORMAT_ERROR = 'Username must be at least 3 characters.';

  beforeEach(() => {
    setUsernameMock.mockClear();
  });

  it('hides format errors while typing, surfaces them on blur, clears them when valid', () => {
    render(<UsernameSetupModal force />);
    const input = screen.getByPlaceholderText('Your hunter name');
    expect(input).toHaveAttribute('autocomplete', 'username');

    fireEvent.change(input, { target: { value: 'ab' } });
    expect(screen.queryByText(FORMAT_ERROR)).not.toBeInTheDocument();
    expect(input).not.toHaveAttribute('aria-invalid');
    expect(input).not.toHaveAttribute('aria-describedby');

    fireEvent.blur(input);
    const error = screen.getByText(FORMAT_ERROR);
    expect(error).toHaveAttribute('id', 'username-error');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-describedby', 'username-error');

    // Live clearing: the moment the value is valid the error goes.
    fireEvent.change(input, { target: { value: 'valid_name' } });
    expect(screen.queryByText(FORMAT_ERROR)).not.toBeInTheDocument();
    expect(input).not.toHaveAttribute('aria-invalid');

    // After the interaction, feedback is live again (:user-invalid
    // model) — and this change also cancels the pending availability
    // debounce from the valid value above.
    fireEvent.change(input, { target: { value: 'ab' } });
    expect(screen.getByText(FORMAT_ERROR)).toBeInTheDocument();
  });

  it('surfaces the format error on a submit attempt without calling the service', () => {
    render(<UsernameSetupModal force />);
    const input = screen.getByPlaceholderText('Your hunter name');
    fireEvent.change(input, { target: { value: 'ab' } });
    expect(screen.queryByText(FORMAT_ERROR)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /claim handle/i }));
    expect(screen.getByText(FORMAT_ERROR)).toBeInTheDocument();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(setUsernameMock).not.toHaveBeenCalled();
  });
});

describe('PresetSwitcher — IME-safe Enter (MWG ime-safe-enter-submit)', () => {
  beforeEach(() => {
    useLoadoutPresetsStore.setState({ presets: [], activePresetId: null });
  });

  it('Enter mid-composition (isComposing or keyCode 229) never saves; a plain Enter does', () => {
    render(<PresetSwitcher />);
    fireEvent.click(screen.getByText('Save Build'));
    const input = screen.getByPlaceholderText('Build name…');
    fireEvent.change(input, { target: { value: 'Alpha' } });

    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    expect(useLoadoutPresetsStore.getState().presets).toHaveLength(0);

    fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 });
    expect(useLoadoutPresetsStore.getState().presets).toHaveLength(0);

    fireEvent.keyDown(input, { key: 'Enter' });
    const presets = useLoadoutPresetsStore.getState().presets;
    expect(presets).toHaveLength(1);
    expect(presets[0].name).toBe('Alpha');
  });
});

describe('session refresh — AbortSignal.timeout (MWG js/abort-signal-timeout)', () => {
  beforeEach(() => {
    prefStore.clear();
    resetSessionStateForTests();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('bounds the refresh fetch with AbortSignal.timeout(API_REQUEST_TIMEOUT_MS)', async () => {
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout');
    let seenSignal: AbortSignal | null | undefined;
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      seenSignal = init.signal;
      return {
        ok: true,
        status: 200,
        json: async () => sessionBody({ accessToken: 'access-2', refreshToken: 'refresh-2' }),
      };
    }));

    await setSession(sessionBody());
    const next = await refreshSession();

    expect(timeoutSpy).toHaveBeenCalledWith(API_REQUEST_TIMEOUT_MS);
    expect(seenSignal).toBeInstanceOf(AbortSignal);
    expect(next?.accessToken).toBe('access-2');
  });
});

describe('Strip scroll hint (MWG scrollability-affordance-hints)', () => {
  beforeEach(() => {
    usePlayerStore.setState({
      profileLoaded: true, credits: 100, scrap: 50, cacheKeys: 3, legendaryCores: 1, level: 5, xp: 0,
    });
    useInventoryStore.setState({ items: [] });
  });

  it('shows the edge fade + glyph only while content is hidden to the right', () => {
    render(<ResourceBar />);
    const strip = screen.getByTestId('resource-bar-strip');
    expect(screen.queryByTestId('resource-bar-scroll-hint')).not.toBeInTheDocument();

    Object.defineProperty(strip, 'scrollWidth', { value: 600, configurable: true });
    Object.defineProperty(strip, 'clientWidth', { value: 400, configurable: true });
    fireEvent.scroll(strip);
    const hint = screen.getByTestId('resource-bar-scroll-hint');
    expect(hint).toBeInTheDocument();
    expect(hint.textContent).toContain('›');

    // Scrolled to the end: nothing left hidden, hint retires.
    Object.defineProperty(strip, 'scrollLeft', { value: 200, configurable: true });
    fireEvent.scroll(strip);
    expect(screen.queryByTestId('resource-bar-scroll-hint')).not.toBeInTheDocument();
  });
});

describe('static declarations (MWG dark-mode / scrollbar / css-layout / form-factor)', () => {
  const css = readFileSync(resolve('src/index.css'), 'utf8');
  const html = readFileSync(resolve('index.html'), 'utf8');

  it('declares the dark color scheme in CSS and meta', () => {
    expect(css).toContain('color-scheme: dark');
    expect(html).toContain('name="color-scheme" content="dark"');
  });

  it('pairs the webkit scrollbar rules with the standard properties', () => {
    expect(css).toContain('scrollbar-width: thin');
    expect(css).toContain('scrollbar-color: #FF9000 #101218');
    expect(css).toContain('::-webkit-scrollbar');
  });

  it('contains overscroll on nested scrollers', () => {
    expect(css).toContain('overscroll-behavior: contain');
  });

  it('opts the viewport into cover fit so safe-area insets resolve', () => {
    expect(html).toContain('viewport-fit=cover');
  });
});
