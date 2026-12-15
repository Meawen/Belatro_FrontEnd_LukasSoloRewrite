// Test helpers for Škola bele's page tests (not shipped: only *.test.tsx files import this, as components/board/testing.tsx).
import { expect, vi } from 'vitest';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { LESSONS, type LessonKey } from './script';

/**
 * Fake time moves `ms` on in slices, each in its own act: the replay sets its next timer only after the render of the
 * frame it fed, so one long advance would feed one pair.
 */
export async function advance(ms: number, slice = 250): Promise<void> {
    // at least once: advance(0) lets promises settle and renders what they set
    let gone = 0;
    do {
        await act(() => vi.advanceTimersByTimeAsync(Math.min(slice, ms - gone)));
        gone += slice;
    } while (gone < ms);
}

/**
 * A click under fake timers. fireEvent, not userEvent: user-event's wrapper waits for a setTimeout(0) that Testing
 * Library advances only under jest's fake timers, so under vitest's it never resolves.
 */
export function click(element: HTMLElement): void {
    fireEvent.click(element);
}

const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => () => click(button(name));
/** A story beat holds and moves on by itself (redesign §5.5): there is nothing to press. */
const wait = () => {};

/** The learner's ten moves (redesign §5.4): each shows its goal line. The other six steps are story beats. */
const MOVES: ReadonlySet<LessonKey> = new Set<LessonKey>(['mus', 'followSuit', 'mustTrump', 'lead', 'bela', 'followAfterCut', 'followTrump', 'followPik', 'lastTrick', 'challenge']);

/** What the learner does at each of hand 1's steps, in English: the board's own names (a lifted card is "…, highlighted", Ruling R7). */
export const DO: Record<LessonKey, () => void> = {
    dalje: wait,
    mus: press('Call Herc'),
    zvanja: wait,
    followSuit: press('9 Tref, highlighted'),
    mustTrump: press('7 Herc, highlighted'),
    lead: press('10 Tref, highlighted'),
    foul: wait,
    bela: () => {
        click(button('Kralj Herc, highlighted'));
        click(button('Play + Bela'));
    },
    foulSeen: wait,
    followAfterCut: press('Decko Tref, highlighted'),
    followTrump: press('Baba Herc, highlighted'),
    followPik: press('7 Pik, highlighted'),
    lastTrick: press('Baba Tref, highlighted'),
    padanje: wait,
    // the hand result's Challenge (the HUD's is gone once the sheet is up)
    challenge: () => click(within(screen.getByTestId('hand-result')).getByRole('button', { name: 'Challenge' })),
    foulFound: wait,
};

/**
 * The learner is at `lesson`: a move's goal line is on the board (`guide-goal`), or a beat's lines are said
 * (`guide-beat`), each with its `data-lesson`, as the e2e harness waits for them.
 */
export function atLesson(lesson: LessonKey): boolean {
    const id = MOVES.has(lesson) ? 'guide-goal' : 'guide-beat';
    return document.querySelector(`[data-testid="${id}"][data-lesson="${lesson}"]`) !== null;
}

/** Fake time moves on, a quarter second at a time, until `seen()` holds; fails after `most` ms. */
export async function advanceUntil(seen: () => boolean, what: string, most = 30_000): Promise<void> {
    for (let gone = 0; !seen(); gone += 250) {
        expect(gone, `waited ${most} ms for ${what}`).toBeLessThan(most);
        await advance(250);
    }
}

/** Fake time moves on until the learner is at `lesson` (atLesson). */
export async function reach(lesson: LessonKey): Promise<void> {
    await advanceUntil(() => atLesson(lesson), `the ${lesson} step`);
}

/**
 * Plays hand 1 on /learn in English with fake timers (vi.useFakeTimers() first). Without `from` it starts on the start
 * card ("Take a seat"). At each step it lets the table run until the learner is there (reach) and does the step: a move
 * by DO, a beat by waiting. With `until` it stops once that step is reached, before doing it; without, it goes on to
 * the finish.
 */
export async function playHand1({ from, until }: { from?: LessonKey; until?: LessonKey } = {}): Promise<void> {
    if (!from) click(button('Take a seat'));
    for (const lesson of LESSONS.slice(from ? LESSONS.indexOf(from) : 0)) {
        await reach(lesson);
        if (lesson === until) return;
        DO[lesson]();
    }
    await advanceUntil(() => screen.queryByTestId('guide-finish') !== null, 'the finish');
}

/** Does one media feature, "(min-width: 480px)" or "(orientation: landscape)", hold for a window this size? */
function holds(feature: string, width: number, height: number): boolean {
    const [name, value = ''] = feature.trim().replace(/^\(|\)$/g, '').split(':').map((part) => part.trim());
    const px = Number.parseFloat(value);
    switch (name) {
        // MotionProvider's question: motion as usual
        case 'prefers-reduced-motion': return false;
        case 'orientation': return value === (width > height ? 'landscape' : 'portrait');
        case 'min-width': return width >= px;
        case 'max-width': return width <= px;
        case 'min-height': return height >= px;
        case 'max-height': return height <= px;
        default: throw new Error(`no stub for ${feature}`);
    }
}

/**
 * As windowOf, and the window may then turn or resize: the returned function sets its new size and tells every media
 * query's listeners (final review A1: a phone rotated at the finish). Call it inside act(). vi.unstubAllGlobals() undoes it.
 */
export function resizableWindow(width: number, height: number): (width: number, height: number) => void {
    let size = { width, height };
    const listeners = new Set<() => void>();
    const sizeIt = () => {
        vi.stubGlobal('innerWidth', size.width);
        vi.stubGlobal('innerHeight', size.height);
    };
    sizeIt();
    vi.stubGlobal('matchMedia', (query: string) => ({
        get matches() {
            return query.split(/\s+and\s+/).every((feature) => holds(feature, size.width, size.height));
        },
        media: query,
        addEventListener: (_: string, on: () => void) => listeners.add(on),
        removeEventListener: (_: string, on: () => void) => listeners.delete(on),
        addListener: (on: () => void) => listeners.add(on),
        removeListener: (on: () => void) => listeners.delete(on),
    }));
    return (w, h) => {
        size = { width: w, height: h };
        sizeIt();
        listeners.forEach((on) => on());
    };
}

/**
 * The window is `width` × `height` (Task 10b: the start card's and the finish's layouts): innerWidth, innerHeight and
 * matchMedia, whose features joined by "and" each hold or not. vi.unstubAllGlobals() undoes it.
 */
export function windowOf(width: number, height: number): void {
    vi.stubGlobal('innerWidth', width);
    vi.stubGlobal('innerHeight', height);
    vi.stubGlobal('matchMedia', (query: string) => ({
        matches: query.split(/\s+and\s+/).every((feature) => holds(feature, width, height)),
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
    }));
}
