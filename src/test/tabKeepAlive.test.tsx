/**
 * Tab keep-alive (tab-switch latency fix, 2026-11-12):
 * - A hidden ScreenWrapper pane keeps its children MOUNTED (state,
 *   scroll, canvases survive) — never unmounted.
 * - Hiding mechanism (MWG perf PR C, 2026-12-01): content-visibility:
 *   hidden via the `.pane-hidden` class (rendering state cached),
 *   inert + aria-hidden, with a display:none @supports fallback for
 *   engines without content-visibility. Panes are absolutely stacked
 *   in App's relative pane stack so hidden geometry == visible
 *   geometry.
 * - The App shell source-pins the keep-alive + code-split contract:
 *   visited-tab panes, React.lazy screens, sub-screen takeover.
 */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { ScreenWrapper } from '@/components/layout/ScreenWrapper';

const readSource = (rel: string) =>
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', rel), 'utf8');

describe('ScreenWrapper keep-alive panes', () => {
  it('a hidden pane keeps its children mounted behind content-visibility, inert and aria-hidden', () => {
    const { container } = render(
      <ScreenWrapper hidden>
        <div data-testid="pane-child">still here</div>
      </ScreenWrapper>,
    );
    expect(screen.getByTestId('pane-child')).toBeTruthy();
    const pane = container.firstElementChild as HTMLElement;
    // The PR C mechanism: .pane-hidden carries content-visibility:
    // hidden (index.css) — NOT an inline display:none, which would
    // discard the pane's cached rendering state.
    expect(pane.className).toContain('pane-hidden');
    expect(pane.style.display).toBe('');
    expect(pane.getAttribute('aria-hidden')).toBe('true');
    // A hidden pane must be unfocusable and unclickable.
    expect(pane.hasAttribute("inert")).toBe(true);
    // Its own scroller: scroll position is per-pane state now.
    expect(pane.className).toContain('overflow-y-auto');
    // Absolutely stacked: the hidden pane's box matches its visible
    // geometry inside App's relative pane stack.
    expect(pane.className).toContain('absolute');
    expect(pane.className).toContain('inset-0');
  });

  it('a visible pane renders without the hidden mechanism', () => {
    const { container } = render(
      <ScreenWrapper>
        <div data-testid="pane-child">here</div>
      </ScreenWrapper>,
    );
    const pane = container.firstElementChild as HTMLElement;
    expect(pane.style.display).toBe('');
    expect(pane.className).not.toContain('pane-hidden');
    expect(pane.hasAttribute("inert")).toBe(false);
    expect(pane.getAttribute('aria-hidden')).toBeNull();
    expect(screen.getByTestId('pane-child')).toBeTruthy();
  });

  it('scroll position survives a hide/show cycle on the same DOM node', () => {
    const { container, rerender } = render(
      <ScreenWrapper hidden={false}>
        <div data-testid="pane-child">tall</div>
      </ScreenWrapper>,
    );
    const pane = container.firstElementChild as HTMLElement;
    pane.scrollTop = 640;
    rerender(
      <ScreenWrapper hidden>
        <div data-testid="pane-child">tall</div>
      </ScreenWrapper>,
    );
    rerender(
      <ScreenWrapper hidden={false}>
        <div data-testid="pane-child">tall</div>
      </ScreenWrapper>,
    );
    // Same node (no remount) and its scroll offset intact.
    expect(container.firstElementChild).toBe(pane);
    expect(pane.scrollTop).toBe(640);
  });

  it('a hide/show cycle never remounts the pane children', () => {
    let mounts = 0;
    const Counted = () => {
      React.useEffect(() => {
        mounts += 1;
      }, []);
      return <div data-testid="counted">x</div>;
    };
    const { rerender } = render(
      <ScreenWrapper hidden={false}><Counted /></ScreenWrapper>,
    );
    rerender(<ScreenWrapper hidden><Counted /></ScreenWrapper>);
    rerender(<ScreenWrapper hidden={false}><Counted /></ScreenWrapper>);
    rerender(<ScreenWrapper hidden><Counted /></ScreenWrapper>);
    expect(mounts).toBe(1);
  });

  it('pane-local state survives a hide/show cycle (no remount)', () => {
    const Stateful = () => {
      const [n] = React.useState(() => Math.random());
      return <div data-testid="stateful">{n}</div>;
    };
    const { rerender } = render(
      <ScreenWrapper hidden={false}><Stateful /></ScreenWrapper>,
    );
    const before = screen.getByTestId('stateful').textContent;
    rerender(<ScreenWrapper hidden><Stateful /></ScreenWrapper>);
    rerender(<ScreenWrapper hidden={false}><Stateful /></ScreenWrapper>);
    expect(screen.getByTestId('stateful').textContent).toBe(before);
  });
});

describe('App shell — keep-alive + lazy source pins', () => {
  const app = readSource('src/App.tsx');

  it('tab screens are React.lazy chunks, not static imports', () => {
    for (const name of ['HomeScreen', 'InventoryScreen', 'MarketScreen', 'ProfileScreen']) {
      expect(app).toContain(`const ${name} = React.lazy(`);
      expect(app).not.toContain(`import { ${name} } from`);
    }
  });

  it('tabs mount on first visit and stay mounted (visitedTabs)', () => {
    expect(app).toContain('visitedTabs');
    expect(app).toContain("hidden={!!subScreen || activeTab !== 'home'}");
    expect(app).toContain("hidden={!!subScreen || activeTab !== 'hunter'}");
    // Sub-screen takeover still replaces the visible tab area.
    expect(app).toContain('{subScreen ? renderSubScreen() : null}');
  });

  it('Market receives the refresh-on-return active signal', () => {
    expect(app).toContain("active={!subScreen && activeTab === 'market'}");
  });

  it('panes live in a relative stack that collapses only for sub-screen takeover', () => {
    expect(app).toContain('className="relative min-h-0 flex-1"');
    expect(app).toContain("style={subScreen ? { display: 'none' } : undefined}");
  });
});

describe('pane-hidden CSS mechanism (MWG perf PR C)', () => {
  const css = readSource('src/index.css');
  const wrapper = readSource('src/components/layout/ScreenWrapper.tsx');

  it('.pane-hidden hides with content-visibility + visibility, never a painted box', () => {
    const rule = css.slice(css.indexOf('.pane-hidden {'), css.indexOf('}', css.indexOf('.pane-hidden {')));
    expect(rule).toContain('content-visibility: hidden');
    // content-visibility skips only contents — the pane's own opaque
    // background would paint over the active pane without this.
    expect(rule).toContain('visibility: hidden');
  });

  it('engines without content-visibility fall back to display:none', () => {
    expect(css).toContain('@supports not (content-visibility: hidden)');
    const fallback = css.slice(css.indexOf('@supports not (content-visibility: hidden)'));
    expect(fallback).toContain('.pane-hidden');
    expect(fallback).toContain('display: none');
  });

  it('ScreenWrapper no longer hides panes with an inline display:none', () => {
    expect(wrapper).not.toContain("display: 'none'");
    expect(wrapper).toContain('inert={hidden}');
  });
});
