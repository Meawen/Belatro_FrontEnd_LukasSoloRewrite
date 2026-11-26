import type { ReactNode } from 'react';
import type { Move } from './model/input';
import type { CardId } from './model/rules';
import type { Boja, GameCard } from '../../types/game';

/** A move about to leave the board, as the coach sees it (open beta §7.2, §7.3). `bela`: "Play + Bela" in the bela prompt. */
export type CoachMove =
    | { kind: 'play'; card: GameCard; bela: boolean }
    | { kind: 'bid'; trump: Boja }
    | { kind: 'pass' }
    | { kind: 'challenge' };

/**
 * A seat's bubble (Škola bele redesign §5.6): `seat` is the speaker's player id, `name` the caption over its one `line`.
 * `key` is the bubble: a new key is a new bubble (said again). It shows `delay` ms after it first arrives (a beat's
 * exchange, one line after another), for 6 s at most.
 */
export interface CoachBubble { key: string; seat: string; name: string; line: string; delay?: number }

/** The deck (Škola bele redesign §5.8): the cards of the tricks completed so far, and this hand's trump for their points. */
export interface CoachDeck { cards: CardId[]; trump: Boja | null }

/** Škola bele's hold on the board (open beta §7.2 hand 1 on rails, §7.3 hand 2's hints). Without one, a real game. */
export interface Coach {
    /** May this move go? Pure: the board may ask more than once per press (a bela card asks for both answers). */
    allowed(move: CoachMove): boolean;
    /** My hand cards to mark, by id ("HERC-AS"); an id not in my hand marks nothing. */
    marked?: CardId[];
    /** Asked after `allowed`, before the move goes: false (or a rejection) sends nothing. Must settle; one at a time. */
    confirm?(move: CoachMove): Promise<boolean>;
    /** A refused move: nothing was sent; the coach says why. */
    onRefused?(move: CoachMove): void;
    /** Shown in the board's coach slot, under the HUD. */
    panel?: ReactNode;
    /** The game menu's way out (Škola bele's Izađi, open beta §7.1): its button, the line under it, what it does. Without it, "Back to home" to Doma. */
    leave?: { label: string; note: string; onLeave: () => void };
    /** Hand 1's allowed set: these cards are marked and lift −12 px; every other card in my hand dims. */
    lifted?: CardId[];
    /** A refused card press starts toward my trick slot and returns (spec §5.4). */
    slideBack?: boolean;
    /** Suit buttons in my bid panel that carry the marked ring (hand 1's mus). */
    liftedBids?: Boja[];
    /** Challenge carries the marked ring wherever it shows (the HUD's or the hand-result sheet's). */
    liftChallenge?: boolean;
    /** Plate names by player id, over the board's own (the opener's "Stipe" on my seat). */
    names?: Record<string, string>;
    /** At the learner's move: the goal line (the page builds it, "Zašto?" included). */
    goal?: ReactNode;
    /** Seat bubbles, newest last; one per seat is shown (a newer one replaces an older one). */
    bubbles?: CoachBubble[];
    deck?: CoachDeck;
    /**
     * Exit on the board, beside the deck (Ruling 69): `line` says where it goes (its description); off a phone it shows,
     * as `short` where there is one (Task 10c, M5: one row under the button that never wraps, "na početnu"), else whole.
     */
    exit?: { label: string; line: string; short?: string; onExit: () => void };
    /** A tap on the felt, or Enter/Space with focus on the board region itself. */
    onFelt?: () => void;
    /** The board's menu, Bela Blok or peek opened (true) or closed (false). */
    onPause?: (paused: boolean) => void;
}

/**
 * How dense the goal line is (Rulings R18, R21), from its room's height (coachRooms' goal: 44 to 120 tall; on desktop 49.6 to 148, DESKTOP_GOAL_HEIGHT). The board
 * sets it as `data-density` on the goal's container (`coach-goal`), and board.css lays the goal's parts out by it, so
 * the page builds `goal` from these classes (its own test ids on the root):
 *
 *     <div className="board-goal">
 *         <p className="board-goal__title">Odgovori na boju.</p>
 *         <p className="board-goal__more">
 *             <span className="board-goal__sub">Ne daj im bodove.</span>
 *             <button type="button" className="board-goal__why">Zašto?</button>
 *         </p>
 *     </div>
 *
 * - `roomy` (a room 120 tall): the title in the pixel face at 1.75rem, the sub-line (footnote) under it, "Zašto?" under
 *   that: 120 at most (two title lines, two sub-lines and "Zašto?" at the narrowest rooms);
 * - `compact` (60 to 120): the title at 1.25rem on one line, then the sub-line wrapping to two footnote lines at most
 *   with "Zašto?" after it, on its last line: 60 at most (21 + 2 + 2 × 18.2);
 * - `short` (44 to 60): the title at 1.25rem with "Zašto?" after it on one row that never wraps (where the two don't
 *   fit, the title gives way: its ellipsis), then the sub-line alone on one footnote line, the full width: 44 at most
 *   (21 + 2 + 18.2);
 * - `tight` (under 44, the R14 tier; coachRooms gives none today): the title at 1.25rem with "Zašto?" after it on that
 *   row, no sub-line.
 * The sub-line stays at the footnote size; an ellipsis cuts it (or the title) only where nothing else lets it fit, and
 * the board then marks the goal's container `data-truncated` (as it does in `tight` with a sub-line, and wherever the
 * goal outgrows its box), so fit-check can flag the size; the live region and the "Zašto?" sheet still say it whole. The sub-line is optional. "Zašto?" keeps a
 * 44-px hit area that reaches over the goal's own text and the felt only.
 */
export type GoalDensity = 'roomy' | 'compact' | 'short' | 'tight';

/** The most a goal of each density takes, from its room's top (R18, R21): what a bubble under it leaves alone (R19). */
export const GOAL_HEIGHT: Record<GoalDensity, number> = { roomy: 120, compact: 60, short: 44, tight: 44 };

/**
 * The lesson's scale (Task 10d, S1, R44): `desktop` where the board's cards are big (coachRooms' lessonScale), else
 * `phone`. On desktop the goal's title is one type step up: roomy at t-display's 2.625rem, compact and short at 1.75rem
 * (t-title's size); tight as on phones.
 */
export type LessonScale = 'phone' | 'desktop';

/**
 * GOAL_HEIGHT at desktop scale (Task 10d, S1), from board.css's desktop title (the pixel face at line-height 1.05): roomy
 * two title lines of 44.1, two sub-lines of 18.2 and "Zašto?" (18.2), with the 2-px gaps (146.8); compact the title's
 * 29.4, 2 and two sub-lines (67.8); short the title row's 29.4, 2 and the sub-line (49.6), the least a desktop goal room
 * holds.
 */
export const DESKTOP_GOAL_HEIGHT: Record<GoalDensity, number> = { roomy: 148, compact: 68, short: 49.6, tight: 49.6 };

/** A goal's heights at `scale`. */
export const goalHeights = (scale: LessonScale = 'phone'): Record<GoalDensity, number> => (scale === 'desktop' ? DESKTOP_GOAL_HEIGHT : GOAL_HEIGHT);

export function goalDensity(roomHeight: number, scale: LessonScale = 'phone'): GoalDensity {
    const heights = goalHeights(scale);
    if (roomHeight >= heights.roomy) return 'roomy';
    if (roomHeight >= heights.compact) return 'compact';
    return roomHeight >= heights.short ? 'short' : 'tight';
}

/**
 * Who speaks where, as the lesson layer places the bubbles on show (Task 10c; CoachLayer derives it, Board hands it to
 * the seats; not a field the page sets): `speaking`, the seats whose bubble shows away from their seat, in the strip or
 * the goal room (their plate's cue, M4a); `hushed`, the seats whose bubble at their seat covers their bid chip (it fades
 * out while the bubble shows, M2). Player ids.
 */
export interface CoachVoices {
    speaking: readonly string[];
    hushed: readonly string[];
}

/** Nobody speaking. */
export const QUIET: CoachVoices = { speaking: [], hushed: [] };

/** The lesson layer replaces the panel (Škola bele redesign §7.1): with a goal, bubbles or the deck, no panel shows. */
export const lessonLayer = (coach: Coach | undefined): boolean =>
    coach !== undefined && (coach.goal != null || coach.bubbles !== undefined || coach.deck !== undefined);

/** The board's move (input.ts) as the coach sees it. */
export function coachMove(move: Move): CoachMove {
    if (move.kind === 'play') return { kind: 'play', card: move.card, bela: move.declareBela };
    return move.trump ? { kind: 'bid', trump: move.trump } : { kind: 'pass' };
}
