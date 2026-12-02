/**
 * Field Manual screen — the wiki-native manual in the app's
 * sub-screen seat (the old 'help' screen). Pins the reading flow:
 * index → article → wikilink push → back pop, deep-link entry,
 * body-text search, and the guided tour's absence (retired
 * 2026-11-05 — the wiki is the manual now).
 */
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { HelpScreen } from '@/screens/HelpScreen';
import { getWikiLinkCount, wikiCorpusReady } from '@/lib/wiki/wikiCorpus';

describe('Field Manual (HelpScreen)', () => {
  it('renders the masthead and the sidebar-grouped index', async () => {
    const { container } = render(<HelpScreen />);
    expect(screen.getByText('Unit FM-09 · Field Manual')).toBeTruthy();
    expect(screen.getByText('Start Here')).toBeTruthy();
    const row = container.querySelector('[data-page="Getting-Started"]');
    expect(row).toBeTruthy();
    expect(within(row as HTMLElement).getByText('PG-02')).toBeTruthy();
    // The background preload converges the Links LCD to a number.
    // The wait is keyed to the corpus itself, never to the number:
    // this test used to findByText the pinned count, so any wiki
    // edit that moved the census (PR #514 added a second
    // [[Progression]] link to The-Board) made the awaited text
    // unreachable, and the test died at its 5000ms timeout with no
    // assertion output — indistinguishable from runner flake
    // (issue #551; probes #560/#561/#562 isolate it: the manual and
    // the corpus count were always correct). Wait for readiness,
    // then pin the census as a plain assertion — drift now fails
    // here, instantly, with both numbers in the diff. The pin is
    // the corpus's total [[…]] occurrence count: base 313, +1 One
    // Grammar (Skins [[Gear]] cross-reference), +2 Hero Pass H1
    // (Skins + Crafting [[Manufacturer Standing]] links) = 316, +3
    // AL-4 trace pass (Activity-Log Extraction, Repair Board, and
    // Shield-Tech cross-references) = 319, +1 boss cadence C1
    // (Combat cross-references [[Bosses]] for the attack pattern;
    // the Endless-Mode cadence note is link-free by design) = 320,
    // +1 G-F5 (Getting-Started's hunter-name note cross-references
    // [[Leaderboards-and-Streaks]]) = 321, +4 slice (a) (the
    // fielded-hunter notes in Endless-Mode, Actions-and-Occupations,
    // Reference-Areas and Reference each cross-reference
    // [[Progression]]) = 325, +1 slice (b) (Progression's
    // Four-hunters note cross-references [[Skins and Cosmetics]];
    // the Skins page's whole-skin rewrite trades its Standings
    // link for a Collections link, net 0) = 326. Slice (d)'s wiki
    // pass (Crafting, The-Market, Gear, Skins and Cosmetics) moves
    // the census 326 -> 329; slice (e) adds +1 (Getting-Started's
    // starting-hunter note cross-references [[Progression]]) = 330;
    // F5 adds +1 (Actions-and-Occupations' Roaming section
    // cross-references [[Contracts]] for Pell's Run) = 331;
    // F6 adds +1 (Gear's maker-line note cross-references
    // [[Reference]]) = 332. The device-pass crafting pack adds +2
    // (Vendor's shared-picker note cross-references [[Crafting]];
    // Crafting's picker paragraph cross-references [[Vendor]])
    // = 334. Composing the login-streak pass (#609) with the
    // bench-rundown pass (#610) moves the census 334 -> 335:
    // each branch measures 334 alone; the composed corpus
    // reports 335. Composing the bars pass (#615) onto that
    // master moves the census 335 -> 337: +1 The-Board (the
    // chamber rundown cross-references
    // [[Endless Mode|Chaos Chamber]]) and +1 Bosses (the
    // prep-bar note cross-references
    // [[Endless Mode|Chaos Chamber]]).
    // The World Boss page (0107, #223) moves the census
    // 337 -> 342: the new page's own outbound links
    // ([[Bosses]], [[Collections]], [[Leaderboards and
    // Streaks|weekly leaderboards]]) plus inbound links from
    // the Changelog bullet and the Economy faucet list.
    // PR-09 (the World Boss fighting surface, #223) moves the
    // census 342 -> 344 on this composed stack: +2 Bosses (the
    // weekly World Boss section links [[World Boss]] twice),
    // +1 World-Boss (the Finding-the-fight section links
    // [[Bosses]]), -1 World-Boss (the history line's
    // [[Leaderboards and Streaks|weekly leaderboards]] link is
    // retired — the history lives in the panel now). Stack
    // accounting: master 337 + PR-08's page 5 = this branch's
    // 342 baseline; PR-05 and PR-06 contribute no wiki links.
    // PR-12 (Your Bracket / Shop This Build / World Pulse salutes)
    // moves the census 344 -> 348 on this composed stack: +2
    // Changelog (the world-notices bullet cross-references
    // [[Leaderboards and Streaks]] and [[The Board]]), +1 Economy
    // (the salute faucet entry cross-references [[The Board]]),
    // +1 The-Market (the Shop Similar note cross-references
    // [[Leaderboards and Streaks]]); the Leaderboards-and-Streaks
    // and The-Board page additions are link-free by design.
    // PR-07's wiki pass adds +12 on its own branch (337 -> 349):
    // The-Board's announcement/Return-Sheet paragraphs (+3:
    // Deep Delve ×2, Dispatch), Bosses' prep build-strip note
    // (+1: Endless Mode), The-Market's first-arrival callout
    // line (+4: Repair Board, Shield Tech, Research, Deep
    // Delve), Repair-Board (+2: The Market, Shield Tech),
    // Shield-Tech (+2: The Market, Repair Board), Research
    // (+2: The Market, Repair Board), Progression's cap-remedy
    // note (+1: The Board), Dispatch's settlement note (+0 —
    // plain text), Endless-Mode's prep-strip line (+0 — the
    // Bosses link already counted).
    // Engagement PR-10 adds +1 on its own branch (337 -> 338):
    // The-Board's stage section Counter Stance note
    // cross-references [[Bosses#Counter Stance: answering the
    // special|Counter Stance]]; its Endless-Mode and Bosses
    // prose adds no new wikilinks.
    // COMPOSITE (preview/engagement-full): the pin below is the
    // ACTUAL wikilink count measured on the composed tree of
    // all five engagement stacks: 368 (master 337 + PR-12
    // stack 11 + PR-11 stack 7 + PR-07 12 + PR-10 1; PR-04
    // contributes none). Measured directly over wiki/*.md on
    // the composite tree, 2026-12-01.
    await waitFor(() => expect(wikiCorpusReady()).toBe(true));
    expect(getWikiLinkCount()).toBe(368);
    await waitFor(() => expect(screen.getByText('368')).toBeTruthy());
  });

  it('converges the Links LCD to whatever count the corpus itself reports', async () => {
    // Issue #551 regression, stated count-agnostically: the LCD
    // follows the corpus module's own count, so a page linking the
    // same target twice — or any other census-moving wiki edit —
    // can never leave the manual waiting on a number that will
    // never appear. This pair of assertions holds at any census;
    // no literal exists here to go stale.
    render(<HelpScreen />);
    await waitFor(() => expect(wikiCorpusReady()).toBe(true));
    const count = getWikiLinkCount();
    expect(count).not.toBeNull();
    await waitFor(() => expect(screen.getByText(String(count))).toBeTruthy());
  });

  it('carries no trace of the retired guided tour or hand-written sections', () => {
    render(<HelpScreen />);
    expect(screen.queryByText('Guided Tour')).toBeNull();
    expect(screen.queryByText(/Step 1 of/)).toBeNull();
    expect(screen.queryByText('Pro Tips')).toBeNull();
  });

  it('opens an article from the index; its control key reads Index at depth 1', async () => {
    const { container } = render(<HelpScreen />);
    fireEvent.click(container.querySelector('[data-page="Getting-Started"]')!);
    const article = await screen.findByTestId('wiki-article', {}, { timeout: 10000 });
    expect(within(article).getByRole('heading', { level: 1 })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Back to index' })).toBeTruthy();
    expect(screen.getByText(/End of page — source wiki\/Getting-Started\.md/)).toBeTruthy();
  });

  it('pushes a wikilink target onto the stack and pops it with Back', async () => {
    const { container } = render(<HelpScreen />);
    fireEvent.click(container.querySelector('[data-page="Getting-Started"]')!);
    await screen.findByTestId('wiki-article', {}, { timeout: 10000 });
    const marketLink = container.querySelector('a[data-wiki-link="The-Market"]');
    expect(marketLink).toBeTruthy();
    fireEvent.click(marketLink!);
    expect(await screen.findByText(/End of page — source wiki\/The-Market\.md/, {}, { timeout: 10000 })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Back to previous page' }));
    expect(await screen.findByText(/End of page — source wiki\/Getting-Started\.md/, {}, { timeout: 10000 })).toBeTruthy();
  });

  it('deep-links straight to a page (Reference-Consumables, with its table)', async () => {
    render(<HelpScreen initialPageId="Reference-Consumables" />);
    const article = await screen.findByTestId('wiki-article', {}, { timeout: 10000 });
    expect(article.querySelector('[data-testid="wiki-table-scroll"]')).toBeTruthy();
  });

  it('search finds body text and opens the hit page', async () => {
    render(<HelpScreen />);
    const input = screen.getByLabelText('Filter wiki pages');
    fireEvent.change(input, { target: { value: 'dustwaste' } });
    const hits = await screen.findByTestId('wiki-search-hits', {}, { timeout: 10000 });
    const hitRow = hits.querySelector('[data-page]');
    expect(hitRow).toBeTruthy();
    fireEvent.click(hitRow!);
    expect(await screen.findByTestId('wiki-article', {}, { timeout: 10000 })).toBeTruthy();
  });

  it('filters the index by title', async () => {
    const { container } = render(<HelpScreen />);
    fireEvent.change(screen.getByLabelText('Filter wiki pages'), { target: { value: 'economy' } });
    expect(container.querySelector('[data-page="Economy"]')).toBeTruthy();
    expect(container.querySelector('[data-page="Getting-Started"]')).toBeNull();
  });
});
