import React from 'react';
import { PresentationActiveContext } from '@/hooks/usePresentationActive';

interface ScreenWrapperProps {
  /**
   * Keep-alive pane visibility (tab keep-alive, 2026-11-12): a
   * hidden pane stays MOUNTED — its screen keeps its state, its
   * scroll position, its canvases (the Pixi stage is NOT destroyed)
   * and its subscriptions. The previous contract animated a single
   * pane's keyed child in/out on every tab switch, unmounting the
   * old screen and mounting the new one from scratch.
   *
   * Hiding mechanism (MWG perf PR C, 2026-12-01): panes are
   * absolutely stacked inside App's relative pane stack, so a
   * hidden pane's box exactly matches its visible geometry — that
   * is what keeps its scroll position and layout stable across a
   * switch. A hidden pane carries the `.pane-hidden` class
   * (index.css): content-visibility:hidden instead of display:none,
   * so the browser keeps the pane's rendering state cached and a
   * return skips the full rebuild display:none forces, with an
   * @supports fallback to display:none where content-visibility is
   * unsupported. `inert` makes the hidden pane unfocusable and
   * unclickable — content-visibility alone does not remove a pane
   * from sequential focus navigation in every engine — and
   * aria-hidden keeps it out of the accessibility tree, matching
   * the contract the display:none era already had.
   */
  hidden?: boolean;
  children: React.ReactNode;
}

export const ScreenWrapper: React.FC<ScreenWrapperProps> = ({ hidden = false, children }) => {
  return (
    <PresentationActiveContext.Provider value={!hidden}>
    <div
      className={`absolute inset-0 overflow-y-auto overflow-x-hidden bg-bg${hidden ? ' pane-hidden' : ''}`}
      aria-hidden={hidden || undefined}
      inert={hidden}
    >
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_18%_8%,rgba(255,144,0,0.09),transparent_34%),radial-gradient(circle_at_90%_26%,rgba(255,75,92,0.06),transparent_28%)]" />
      <div className="relative min-h-full">{children}</div>
    </div>
    </PresentationActiveContext.Provider>
  );
};
