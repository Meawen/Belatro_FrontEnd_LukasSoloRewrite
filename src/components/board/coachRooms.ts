import { SLOT } from '../guide/deck';
import { goalDensity, goalHeights, type GoalDensity, type LessonScale } from './coach';
import { CLEAR, EDGE, largest, obstacles, type Box, type CoachAt } from './coachSpot';
import { declaredStep, seatSpot } from './seatSpot';
import { boundsOf, fanPlaces, handPlaces, pilePlaces, tableTargets, trickCentre, trickSlots, yourTurnBox, type Layout, type Rect, type Size, type Targets } from './model/cardTargets';
import type { BoardModel, SeatModel } from './model/boardModel';

/**
 * Where the lesson is set at desktop scale (Task 10d, S1, R44): a layout whose hand card is at least this wide (1280×720's
 * and 1024×768's 142, 1440×900's 213; every phone's is 94.7 at most, 1280×600@1.5's too). There the deck is the large
 * grid, the goal's title a type step up (coach.ts DESKTOP_GOAL_HEIGHT) and a bubble 280 wide in callout type (BUBBLE_TYPE).
 */
export const DESKTOP_CARD = 100;
export const lessonScale = (layout: Layout): LessonScale => (layout.hand.w >= DESKTOP_CARD ? 'desktop' : 'phone');

/**
 * A bubble's form (Task 10c, S3), wherever it shows: its padding (3 + 4), its speaker's caption line (16.2), its 16-px
 * sides, its 4-px pixel tail, and the 2 px between two in a strip; under a seat to act, the turn timer bar (3 + 4).
 */
export const BUBBLE = { pad: 7, name: 16.2, sides: 16, tail: 4, gap: 2, timer: 7 };
/**
 * A bubble's line at each scale (R44): a row of its type (footnote 13 × 1.4; on desktop callout 15 × 1.45), its widest
 * (220; on desktop 280, the strip's too, R49), and the widest 60-character line it may hold, which the anchoring counts
 * (330 and 360: hand 1's widest, en other.followSuit, is 320.2 and 357.0 in Chromium, task10d/widths-callout.txt).
 */
export const BUBBLE_TYPE: Record<LessonScale, { line: number; w: number; lineW: number }> = {
    phone: { line: 18.2, w: 220, lineW: 330 },
    desktop: { line: 21.75, w: 280, lineW: 360 },
};
/**
 * The upright strip (§5.6, Task 10d item 8, R54), 8 px under the goal block (C1): at least one compact line (25.2, its
 * tail at a side: the least a bubble takes), at most two rows of the anchored form, one stacked line with its tail above
 * or under it (45.4), 2 px apart: 100.8. The bubble actually shown decides how much of it it takes (CoachLayer).
 */
export const UNDER_GOAL = 8;
export const STRIP_ROW = BUBBLE.pad + BUBBLE.name + BUBBLE_TYPE.phone.line + BUBBLE.tail;
export const LEAST_ROW = BUBBLE.pad + BUBBLE_TYPE.phone.line;
/** A strip of one compact line (R54): R15 tries it after a stacked row (1) and before none. */
const ONE_LINE = 0.5;
const stripHeight = (rows: number) => (rows <= 0 ? 0 : rows < 1 ? UNDER_GOAL + LEAST_ROW : UNDER_GOAL + rows * STRIP_ROW + (rows - 1) * BUBBLE.gap);
/**
 * The widest of hand 1's goal sub-lines (task10d/widths-goal-subs.txt: en lead's "The As Tref is gone. What's top now?",
 * 225.1 px in Chromium's footnote): a goal of the short density shows its sub-line on one row the goal's width (I4, R56).
 */
export const SUB_W = 226;

/** Where the board is for the lesson: coachSpot's three moments, and the hand's result with its sheet docked (spec §7.3). */
export type LessonAt = CoachAt | 'result';

/** Where Škola bele's hand 1 draws on the board (spec §7.3). */
export interface LessonRooms {
    /**
     * Board coordinates. The goal line's room: ≥ 200 × 44, centred over the trick where it can be; narrower (≥ 110) where
     * no room of 200 is left (the R14 tier, Task 4c: the sideways phones' result); empty (0 × 0) where not even that is
     * (667×323's result): no goal line and no bubbles under it then.
     */
    goal: Rect;
    /** Upright phones: up to two bubble rows under the goal, 8 px under it (STRIP_ROW, UNDER_GOAL). Else null. */
    strip: Rect | null;
    /**
     * ≥ 110 × 72 (on desktop 133 × 103, DECK_ROOM): the deck and Exit beside its counter, in a corner, the same room from
     * the deal through the last trick where one is free all that time (S4); never under Exit's 39 × 38.
     */
    deck: Rect;
    /** The seat the lesson takes where no room fits (Rulings 87/89/92 fallback), else null. */
    covers: 'partner' | 'right' | null;
}

/**
 * The goal line (§5.7): at least its pixel title line and its sub-line, 200 wide (spec §7.3). It grows no wider than
 * coachSpot's panel, nor taller than a title of two lines (2 × 29.4), a sub-line of two (2 × 18.2) and "Zašto?" (24).
 * Where no room of 200 is left (Task 4c), it takes what the board leaves down to `least`, the deck's width: its title
 * gives way (marked) and "Zašto?" stays whole.
 */
const GOAL = { w: 200, least: 110, h: 44, maxW: 420 };
/** The goal's least and most height at each scale: on desktop its title is a step up (coach.ts DESKTOP_GOAL_HEIGHT). */
const goalH = (scale: LessonScale) => ({ least: Math.max(GOAL.h, goalHeights(scale).short), most: goalHeights(scale).roomy });
/** A deck grid's size: 8 ranks across, 4 suits down (§5.8). */
export const gridOf = ({ w, h, gap }: { w: number; h: number; gap: number }): Size => ({ w: 8 * w + 7 * gap, h: 4 * h + 3 * gap });
/** The deck's counter row under its grid: 2 px and the pixel face's 16. */
export const COUNTER_H = 18;
/**
 * The deck room (§5.8) with the quiet Exit beside the counter: the compact grid (9 × 12 slots, gap 2: 86 × 54) and its
 * counter in 110 × 72 (the counter's 70 and Exit's 39 side by side); on desktop the large grid (14 × 19, gap 3:
 * 133 × 85) and its counter in 133 × 103 (S1).
 */
export const DECK_ROOM: Record<LessonScale, Size> = {
    phone: { w: 110, h: 72 },
    desktop: { w: gridOf(SLOT.large).w, h: gridOf(SLOT.large).h + COUNTER_H },
};
/**
 * Exit in the deck room's bottom right (§5.1, R20): its chip (38.8 × 18, "Izađi") and its 44-px hit area's 20 px over
 * it; the hit area's other 6 px reach into the room's clearance. A deck room is never smaller (Task 4c): Exit in it
 * stays tappable, the grid and the counter showing as the room lets them.
 */
const EXIT = { w: 39, h: 38 };
/**
 * The deck's counter at its widest ("Deck 32 / 32", 69.4 px in Chromium; "Špil 32 / 32" 61.7): a deck room at least this
 * wide shows the deck (CoachLayer: its counter, and its grid where the room is tall enough), a narrower one Exit alone.
 */
export const COUNTER_W = 70;
/**
 * Exit's chip (38.8, "Izađi") beside the counter at its widest: a deck room narrower than the two side by side (110, the
 * phone deck room's width) shows the counter on a row of its own and Exit under it, 2 px apart (Task 10f: Exit, the
 * counter and the grid never meet), and coachRooms gives it as much more height where the felt is free.
 */
export const ROW_W = COUNTER_W + 40;
export const EXIT_ROW = 2 + 18;
/** Between the grid and the counter's column beside it (R69's side-by-side form). */
export const SIDE_GAP = 4;
/**
 * The side-by-side deck (Ruling R69): the compact grid (86 × 54) with the counter over Exit in a column beside it, as
 * wide as the counter at its widest: 160 × 54. Where no stacked room (110 × 72, the grid over the counter's row) is left,
 * a room this size keeps the grid (360×640@3 and 375×553 in play, where the stacked form showed the counter alone).
 */
export const SIDE: Size = { w: gridOf(SLOT.compact).w + SIDE_GAP + COUNTER_W, h: gridOf(SLOT.compact).h };
/**
 * What a deck room of `room`'s size shows, its parts never meeting (Task 10f; CoachLayer lays them out): Exit always, at
 * its bottom right; the counter where the room is as wide as it ("Deck 32 / 32"), beside Exit (`row`) where the room
 * holds both side by side (ROW_W), else on a row of its own over Exit's (EXIT_ROW); the grid (`grid`: compact 86 × 54,
 * large 133 × 85) over the counter's row where the room holds it over the rows under it. Where it doesn't, a room as wide
 * as the grid, SIDE_GAP and the counter and as tall as the grid takes the side-by-side form (`side`, R69): the grid at
 * its left, the counter at the top of the column beside it and Exit at its bottom. Else (a room lower than the grid: the
 * smallest windows, R14), the counter and Exit only; narrower than the counter, Exit alone. A room narrower than the grid
 * keeps it where it is tall enough, the grid reaching past the room's side (R14: 375×553).
 */
export function deckForm(room: Size, grid: Size): { counter: boolean; row: boolean; grid: boolean; side: boolean } {
    const row = room.w >= ROW_W;
    const rows = COUNTER_H + (row ? 0 : EXIT_ROW);
    const counter = room.w >= COUNTER_W && room.h >= rows;
    const stacked = counter && room.h >= grid.h + rows;
    const side = !stacked && room.w >= grid.w + SIDE_GAP + COUNTER_W && room.h >= grid.h;
    return { counter: counter || side, row: row && !side, grid: stacked || side, side };
}
/** The busy column's declared cards (seatSpot's BUSY, the dev board's busy=1): six, where a common column shows four. */
const BUSY_DECLARED = 6;
/** The strip holds two bubble rows at most (§5.6). */
const ROWS = 2;

type Seat = 'partner' | 'right';

/** Piles.tsx: a pile's tap target reaches 8 px round its box, its count chip 8 px past its corner; up to 4 backs, each
 * turned 6° more (6, 9, 12, 15) and shifted 2 px further right and up. */
const PILE = { reach: 8, backs: 4 };

/**
 * Where the two piles can be, as Piles.tsx draws them and takes taps (Ruling R22): each pile's box with its tap target,
 * its count chip and its turned backs, over every hand size (my pile drops as my hand shrinks), from the layout alone.
 */
export function pileBoxes(layout: Layout): Box[] {
    const all = Array.from({ length: 9 }, (_, n) => pilePlaces(layout, n, 'A'));
    return (['A', 'B'] as const).map((team) => {
        const parts = all.flatMap((places) => {
            const target = places[team];
            const w = target.width * target.scale;
            const h = target.height * target.scale;
            const left = target.left + (target.width - w) / 2;
            const top = target.top + (target.height - h) / 2;
            const turn = target.rotate < 0 ? -1 : 1;
            const tap: Box = { x0: left - PILE.reach, x1: left + w + PILE.reach, y0: top - PILE.reach, y1: top + h + PILE.reach };
            const backs = Array.from({ length: PILE.backs }, (_, i) => boundsOf({ left: left + 2 * i, top: top - 2 * i, width: w, height: h, rotate: turn * (6 + 3 * i), scale: 1, z: 0 }));
            return [tap, ...backs];
        });
        return { x0: Math.min(...parts.map((b) => b.x0)), x1: Math.max(...parts.map((b) => b.x1)), y0: Math.min(...parts.map((b) => b.y0)), y1: Math.max(...parts.map((b) => b.y1)) };
    });
}

/** The seats as tableTargets lays them out (seatSpot reads the position and whether it is mine). */
const tableSeat = (position: SeatModel['position']): SeatModel => ({
    id: position, position, team: position === 'me' || position === 'partner' ? 'A' : 'B', isMe: position === 'me',
    bot: false, cardsLeft: 8, current: false, dealer: false, bid: null, bela: false, challengeUsed: false,
});
const TABLE_SEATS = { partner: tableSeat('partner'), left: tableSeat('left'), right: tableSeat('right') };

/**
 * My partner's declared cards aside (seatSpot's `aside`: sideways, and on wide windows, where its row has no room for
 * them) as the busy column draws them (Seats, declaredStep): six, ending where four would, so reaching further from its
 * fan than coachSpot's common column of four (Task 4c: f0's busy-alice had the goal over them). None where they sit in
 * its row, which coachSpot already keeps as wide as its room.
 */
function busyAside(layout: Layout): Box[] {
    const { left, top, aside } = seatSpot(TABLE_SEATS.partner, tableTargets(layout), layout);
    if (!aside) return [];
    const { w, h } = layout.declared;
    const x1 = left - aside.offset;
    const y0 = top + (aside.drop ?? 0);
    return [{ x0: x1 - (w + (BUSY_DECLARED - 1) * declaredStep(w, BUSY_DECLARED, aside.room)), x1, y0, y1: y0 + h, of: 'partner' }];
}

/**
 * What the lesson leaves alone at `at` (spec §7.3; board-fit G1, G2), from the layout alone: coachSpot's obstacles (the
 * HUD, every seat's column and fan, my hand, "Your turn", the trick's slots in play, my bid panel on my bid turn), in
 * play my partner's busy declared cards aside, the piles, which take taps (pileBoxes, Ruling R22), and at the result,
 * when the trick is swept and the declared cards are gone, what the board shows while bidding and the docked sheet
 * (`sheet`, board coordinates). While the board shows a panel over the felt (`panels`, board coordinates, measured by
 * CoachLayer: the bela prompt, the challenge banner; Task 10f), that too. A box with `of` is that seat's. The rooms keep
 * 6 px from each; a seat's bubble stays off each but its own seat's (CoachLayer, Ruling R33).
 */
export function lessonObstacles(layout: Layout, at: LessonAt, sheet?: Rect, panels: readonly Rect[] = []): Box[] {
    const result = at === 'result';
    return [
        ...(result ? [...obstacles(layout, 'bidding'), ...(sheet ? [boxOf(sheet)] : [])] : obstacles(layout, at)),
        ...pileBoxes(layout),
        ...(at === 'play' ? busyAside(layout) : []),
        ...panels.map(boxOf),
    ];
}

/**
 * What a seat's bubble keeps off (CoachLayer, R33): lessonObstacles, its own seat's fan too (R33 lets it cover its own
 * plate, chips and declared cards only: the fans' boxes are no seat's here). While bidding and at the result, when no
 * seat shows declared cards (they come with play and go with its first trick: Seats), the side seats' columns under
 * their plates are a chip row, not coachSpot's reserve for their declared cards (Task 10d, M4b: the felt over my plate
 * is free until play). The rooms keep that reserve. The board's panels (`panels`, Task 10f) are no seat's: every bubble
 * keeps off them.
 */
export function bubbleObstacles(layout: Layout, at: LessonAt, sheet?: Rect, panels: readonly Rect[] = []): Box[] {
    const targets = tableTargets(layout);
    const near = (a: number, b: number) => Math.abs(a - b) < 0.01;
    const fans = (['partner', 'left', 'right'] as const).map((position) => {
        const backs = fanPlaces(layout, position, 8).map((back) => boundsOf(back));
        return { position, x0: Math.min(...backs.map((b) => b.x0)), y0: Math.min(...backs.map((b) => b.y0)) };
    });
    const rows = (['left', 'right'] as const).map((position) => {
        const { top, under } = seatSpot(TABLE_SEATS[position], targets, layout);
        return { position, y0: top + (under ?? 0) };
    });
    return lessonObstacles(layout, at, sheet, panels).map((b) => {
        if (fans.some((fan) => fan.position === b.of && near(fan.x0, b.x0) && near(fan.y0, b.y0))) return { ...b, of: undefined };
        const row = at === 'play' ? undefined : rows.find((one) => one.position === b.of && near(b.y0, one.y0));
        return row ? { ...b, y1: Math.min(b.y1, b.y0 + COLUMN.chip) } : b;
    });
}

/**
 * A seat's column as Seats draws it (board.css, seatSpot): the plate 26 tall, then 4 px, and under the plate of the seat
 * to act its turn timer bar (3) and 4 px more; a row of chips 20 tall (Chip.tsx's Tag); a bid chip at least 40 wide
 * (a Tag's 6-px sides round "PASS", the narrowest).
 */
const COLUMN = { plate: 26, gap: 4, timer: 3, chip: 20, bidChip: 40 };

/**
 * Where a seat's bid chip is (Task 10c, M2), in board coordinates, as Seats draws it: the first chip of its chip row,
 * from where the row starts, at its narrowest. A side seat's in its column under its plate (seatSpot's `under`), from
 * the column's edge (the right seat's from its right); my partner's sideways on its plate's row, after the plate (here
 * the row from the plate's left), elsewhere under its plate and its turn timer bar; mine sideways over my plate (the
 * line nearest it: a bid chip never lifts it), upright beside it (`beside.from`), elsewhere under it. A seat's bubble
 * (CoachLayer) that meets it hides it while it shows.
 */
export function bidChipBox(seat: SeatModel, model: BoardModel, targets: Targets, layout: Layout): Box {
    const { left, top, transform, maxWidth, under, beside } = seatSpot(seat, targets, layout);
    const { plate, gap, timer, chip, bidChip } = COLUMN;
    const row = (x: number, y: number, w = bidChip): Box =>
        transform?.includes('translateX(-100%)') ? { x0: x - w, x1: x, y0: y, y1: y + chip, of: seat.position } : { x0: x, x1: x + w, y0: y, y1: y + chip, of: seat.position };
    if (under !== undefined) return row(left, top + under);
    const timed = seat.current && model.turn?.playerId === seat.id && model.turn.expiresAt != null;
    const below = top + plate + gap + (timed ? timer + gap : 0);
    if (seat.isMe) {
        if (layout.kind === 'landscape') return row(left, top - gap - chip);
        if (layout.kind === 'portrait') return row(left + (beside?.from ?? 0), top + plate - chip);
        return row(left, below);
    }
    return layout.kind === 'landscape' ? row(left, top, maxWidth ?? bidChip) : row(left, below);
}

type Corner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

const boxOf = (r: Rect): Box => ({ x0: r.x, x1: r.x + r.w, y0: r.y, y1: r.y + r.h });
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(n, hi));
const meets = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const inside = (room: Box, bounds: Box) => room.x0 >= bounds.x0 && room.x1 <= bounds.x1 && room.y0 >= bounds.y0 && room.y1 <= bounds.y1;
/** A room keeps 6 px from every box (coachSpot's CLEAR). */
const free = (room: Box, boxes: Box[]) => !boxes.some((b) => meets(room, { x0: b.x0 - CLEAR, x1: b.x1 + CLEAR, y0: b.y0 - CLEAR, y1: b.y1 + CLEAR }));
/**
 * A deck's room at a free room's top-left corner, at most the deck's size `D`; one narrower than `D` but as wide as the
 * counter as much taller as Exit's row under the counter's takes (EXIT_ROW, Task 10f: there the two can't sit side by
 * side, CoachLayer's deckForm).
 */
const deckAt = (room: Box, D: Size): Rect => {
    const w = Math.min(room.x1 - room.x0, D.w);
    return { x: room.x0, y: room.y0, w, h: Math.min(room.y1 - room.y0, D.h + (w < D.w && w >= COUNTER_W ? EXIT_ROW : 0)) };
};
const whole = (deck: Rect, D: Size) => deck.w >= D.w && deck.h >= D.h;
const sameRect = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

/**
 * Every free room of the deck's size `DECK` in `within` that keeps 6 px from every box, with its edges at `within`'s or
 * 6 px past a box's, and its middle in one of `corners`' quarters of the board: by those corners in order, then the
 * nearer the board's corner first (then the higher, then the further left).
 */
function deckSpots(layout: Layout, within: Box, boxes: Box[], corners: Corner[], DECK: Size): Rect[] {
    const { w: W, h: H } = layout.board;
    const xs = new Set([within.x0, within.x1 - DECK.w, ...boxes.flatMap((b) => [b.x1 + CLEAR, b.x0 - CLEAR - DECK.w])]);
    const ys = new Set([within.y0, within.y1 - DECK.h, ...boxes.flatMap((b) => [b.y1 + CLEAR, b.y0 - CLEAR - DECK.h])]);
    const found: { room: Rect; corner: number; distance: number }[] = [];
    for (const x of xs) {
        for (const y of ys) {
            const room: Rect = { x, y, w: DECK.w, h: DECK.h };
            const box = boxOf(room);
            if (!inside(box, within) || !free(box, boxes)) continue;
            const left = x + DECK.w / 2 < W / 2;
            const top = y + DECK.h / 2 < H / 2;
            const corner = corners.indexOf(`${top ? 'top' : 'bottom'}-${left ? 'left' : 'right'}`);
            if (corner < 0) continue;
            const distance = Math.abs(x - (left ? EDGE : W - EDGE - DECK.w)) + Math.abs(y - (top ? 0 : H - EDGE - DECK.h));
            found.push({ room, corner, distance });
        }
    }
    return found
        .sort((a, b) => a.corner - b.corner || a.distance - b.distance || a.room.y - b.room.y || a.room.x - b.room.x)
        .map(({ room }) => room);
}

/**
 * Where Škola bele's hand 1 draws (spec §7.3): the goal line's room, upright the lesson strip for bubbles right under it,
 * and the deck's room with Exit, from the layout and `at` alone, so nothing moves during play. Each keeps 6 px from
 * what the lesson leaves alone (lessonObstacles: coachSpot's obstacles, board-fit G1, G2; my partner's busy declared
 * cards aside; the piles, which take taps, Ruling R22, coachSpot leaving them out for hand 2's panel) and from the others.
 * - **The deck** is a free room of its size (DECK_ROOM: on desktop the large grid's, S1) with its middle in a corner's
 *   quarter of the board (the middle lines count with the right and the bottom): top-left, top-right, then bottom-left
 *   above my hand and bottom-right beside it, the nearer the corner the better, every such room a candidate. From the
 *   deal through the last trick it keeps one room (Task 10d, S4: steadyDeck): one free while someone else bids, on my
 *   bid turn and in play alike, where the three moments' goals all fit beside it; else play's, at the moments where
 *   that is free. At the result it stays there if that's free (the docked sheet may move it, R40). A deck room is never
 *   smaller than Exit needs (39 × 38: its chip and its hit area over it, Task 4c).
 * - **The goal** takes the largest free room of at least 200 × 44 (on desktop 49.6 tall, its title a type step up;
 *   upright with the strip's bubble rows under it, STRIP_ROW) beside the deck. On desktop in play it tries first the felt
 *   over the trick's top slot within 210 px each side of the trick's middle, then the band between the trick's lowest
 *   slot and my hand or "Your turn" over it (Task 10d, S2: where the eye is). Then, and everywhere else, the band
 *   between my partner's column and the trick's slots, under the trick's middle first, then in play a room over the
 *   trick's slots (§5.7). It is as wide as coachSpot's panel at most and no taller than a goal line needs, centred over
 *   the trick where the room lets it, else as near it as the room lets it.
 * - **Where not everything fits** (Ruling R15), the arrangements are compared in this order, the first difference
 *   deciding: (1) upright, at least one stacked bubble row in the strip (else one compact line, R54, before none); (2)
 *   the lesson takes no seat (`covers` null); (3) the
 *   deck at its full size; (4) the strip's second row; (5) the larger deck. A seat is the spec's fallback (Rulings
 *   87/89/92): upright my partner's place, in play and at the result only (never while bidding, Ruling 89); sideways the
 *   right seat's place, from its fan's top. Where the deck can't be whole, the goal and its strip take their least room
 *   and the deck the room that shows the most of it.
 * - **Where no room of 200 × 44 is left** for the goal, free or on the seat's place (the R14 tier, Task 4c: the sideways
 *   phones' result, the sheet over most of the board), the same order decides with the goal down to 110 wide. Where not
 *   even that is (667×323's result), there is no goal room (0 × 0) and the deck room is the largest that holds Exit, free
 *   before on the seat's place: Exit stays tappable, beside the sheet.
 * - **`result`** (Ruling R16) is the hand's result with its sheet docked (`sheet`, board coordinates, measured once
 *   docked and again when it resizes; without it the rooms only keep off the board). The trick is swept and the declared
 *   cards are gone by then (Seats: until the first trick is down), so the rooms keep off what the board shows while
 *   bidding, and off the sheet. The deck, full by then, sits in a top corner, else beside the sheet (Task 4c: sideways
 *   the sheet leaves the bottom corners). The same order decides.
 * - **`panels`** (Task 10f) are the board's panels over the felt while they show (the bela prompt, the challenge banner;
 *   board coordinates, CoachLayer measures them): the rooms keep off them too, for as long as they show (the banner
 *   3.2 s). The deck stays in the room it has without them where that is free of them, a goal room is left beside it
 *   (at least the R14 tier's 110) and it takes no seat that moving the deck would leave free: only the goal and its strip
 *   move (375×553's banner: the goal room 175.5 wide on my partner's place, the full deck where it was). Else it moves as
 *   the rooms do, and where no room is left for it, it shows what its room holds down to Exit alone (R37), whose hit area
 *   keeps off them as off every control.
 * - **`offFans`** (fix round 1, R68): where the goal takes a seat's place, it keeps off that seat's fan where a room as
 *   tall (its density) and as wide (up to SUB_W) is left there. Off (false), the rooms over the fan: R71's second choice,
 *   which CoachLayer takes where a bubble the fan-free rooms would cut reads whole there (fix round 2).
 */
export function coachRooms(layout: Layout, at: LessonAt, sheet?: Rect, panels: readonly Rect[] = [], { offFans = true, deckPanels = [] }: RoomOptions = {}): LessonRooms {
    const steady = steadyDeck(layout);
    const prefer = at === 'bidding' ? steady.bidding : steady.deck;
    const without = arrange(layout, at, sheet, prefer, steady.kept && at !== 'result', NO_PANELS, offFans);
    if (!panels.length && !deckPanels.length) return without;
    const stays = arrange(layout, at, sheet, without.deck, 'kept', { all: panels, deck: deckPanels }, offFans);
    const moved = arrange(layout, at, sheet, prefer, false, { all: panels, deck: deckPanels }, offFans);
    const keeps = sameRect(stays.deck, without.deck) && stays.goal.w >= GOAL.least && (stays.covers === null || moved.covers !== null);
    return keeps ? stays : moved;
}

/** The moments from the deal through the last trick, play's first: the deck keeps one room through them (S4). */
const DEAL: readonly CoachAt[] = ['play', 'bidding', 'myBid'];
/** Each layout's steady deck room, worked out once (a few dozen arrangements; a layout changes only with the window). */
const steadyDecks = new WeakMap<Layout, Steady>();
/** The deck room the deal keeps (`kept`: at no cost to the rest, R52), else play's; and the one offered while someone else bids. */
interface Steady {
    deck: Rect;
    kept: boolean;
    bidding: Rect;
}
/** How many of the rooms free at every moment of the deal steadyDeck tries after the moments' own (each costs three arrangements). */
const STEADY_TRIES = 6;

/**
 * The deck's room from the deal through the last trick (Task 10d, S4, R52). Of the rooms play, someone else's bid and my
 * bid turn would each take (play's first), then of the rooms free at all three (by the deck's corner order), the first
 * that each of the three keeps at no cost to anything else (`kept`): with the deck there, the same seat taken (or none),
 * the strip as tall (its rows), and the goal as wide and as tall (its density, and the room under it for bubbles). Where
 * none is, play's (S4: "use play's room from the deal on"), which each moment takes where it is whole and free and
 * leaves it a goal, else its own. Where my bid turn can't take it (375×812: my bid panel over it; 812×375@2), someone
 * else's bid offers my bid turn's room instead, as before Task 10d, so the deck moves once in the deal, when play opens,
 * not twice.
 */
function steadyDeck(layout: Layout): Steady {
    const known = steadyDecks.get(layout);
    if (known) return known;
    const own = DEAL.map((at) => arrange(layout, at));
    const { w: W, h: H } = layout.board;
    const everywhere = deckSpots(layout, { x0: EDGE, x1: W - EDGE, y0: 0, y1: H - EDGE }, DEAL.flatMap((at) => lessonObstacles(layout, at)),
        ['top-left', 'top-right', 'bottom-left', 'bottom-right'], DECK_ROOM[lessonScale(layout)]).slice(0, STEADY_TRIES);
    const offered = [...own.map((rooms) => rooms.deck), ...everywhere].filter((deck, i, list) => list.findIndex((one) => sameRect(one, deck)) === i);
    const keeps = (deck: Rect) => DEAL.every((at, i) => {
        const rooms = arrange(layout, at, undefined, deck, true);
        const was = own[i];
        return sameRect(rooms.deck, deck) && rooms.covers === was.covers && (rooms.strip?.h ?? 0) >= (was.strip?.h ?? 0)
            && rooms.goal.w >= was.goal.w - 0.01 && rooms.goal.h >= was.goal.h - 0.01;
    });
    const kept = offered.find(keeps);
    const myBid = kept ? kept : arrange(layout, 'myBid', undefined, own[0].deck).deck;
    const steady = kept ? { deck: kept, kept: true, bidding: kept } : { deck: own[0].deck, kept: false, bidding: sameRect(myBid, own[0].deck) ? own[0].deck : myBid };
    steadyDecks.set(layout, steady);
    return steady;
}

/** The goal's densities, least first (R53 compares them). */
const DENSITIES: readonly GoalDensity[] = ['tight', 'short', 'compact', 'roomy'];

/**
 * The rooms at `at` (see coachRooms). On desktop in play (S2, R53) the goal takes a room over or under the trick only
 * where it holds the goal at the density of the room it takes without them, or better: it never moves nearer at a lower
 * density (1440×900: the 48.5 px over the trick don't hold it at all, the room without them holds it roomy).
 */
function arrange(layout: Layout, at: LessonAt, sheet?: Rect, prefer?: Rect, only: Only = false, panels: Panels = NO_PANELS, offFans = true): LessonRooms {
    const near = arrangeIn(layout, at, sheet, prefer, only, true, panels, offFans);
    if (lessonScale(layout) !== 'desktop' || at !== 'play') return near;
    const today = arrangeIn(layout, at, sheet, prefer, only, false, panels, offFans);
    const rank = (rooms: LessonRooms) => DENSITIES.indexOf(goalDensity(rooms.goal.h, 'desktop'));
    return rank(near) >= rank(today) ? near : today;
}

/**
 * Where the deck may go: anywhere, `prefer` first (false); in `prefer` and nowhere else (true); or there whatever its
 * size, the room it has without the board's panels (`kept`, Task 10f).
 */
type Only = boolean | 'kept';
/** The board's panels the rooms keep off (`all`), and those only the deck room keeps off (`deck`). */
interface Panels {
    all: readonly Rect[];
    deck: readonly Rect[];
}
const NO_PANELS: Panels = { all: [], deck: [] };
/** coachRooms' options: `offFans` (R68, R71) and the panels only the deck room keeps off (`deckPanels`, fix round 2). */
export interface RoomOptions {
    offFans?: boolean;
    deckPanels?: readonly Rect[];
}

/**
 * The rooms at `at`, with `prefer` (the steady deck) offered first for the deck where it is whole and free; with `only`,
 * the deck there and nowhere else (where no goal fits beside it, the rooms of last resort, which steadyDeck turns down);
 * with `nearTrick`, on desktop in play the rooms over and under the trick first (S2); off the board's `panels` too; with
 * `offFans`, where the goal takes a seat's place, off its fan where a room as tall is left (R68).
 */
function arrangeIn(layout: Layout, at: LessonAt, sheet: Rect | undefined, prefer: Rect | undefined, only: Only, nearTrick: boolean, panels: Panels, offFans: boolean): LessonRooms {
    const { w: W, h: H } = layout.board;
    const bounds: Box = { x0: EDGE, x1: W - EDGE, y0: 0, y1: H - EDGE };
    const result = at === 'result';
    const scale = lessonScale(layout);
    const DECK = DECK_ROOM[scale];
    const goalTall = goalH(scale);
    // coachSpot's obstacles (hand 2's panel keeps them as they are), my partner's busy cards aside, and the piles (R22)
    const all = lessonObstacles(layout, at, sheet, panels.all);
    const seat: Seat = layout.kind === 'landscape' ? 'right' : 'partner';
    const rest = all.filter((b) => b.of !== seat);
    // what the deck room keeps off besides: the board's panels for it alone (the declaration moment's bubbles)
    const allD = panels.deck.length ? [...all, ...panels.deck.map(boxOf)] : all;
    const restD = panels.deck.length ? [...rest, ...panels.deck.map(boxOf)] : rest;
    // sideways from the right seat's top (its fan's), as coachSpot's
    const area = seat === 'right' ? { ...bounds, y0: Math.min(...all.filter((b) => b.of === 'right').map((b) => b.y0)) } : bounds;
    // the seat's fan at its widest (eight backs): where the goal takes the seat's place, it keeps off the fan where a room
    // of the same density is left there (R68: lesson text over a fan reads on a backing, the fallback)
    const fanBacks = fanPlaces(layout, seat, 8).map((back) => boundsOf(back));
    const fan: Box = { x0: Math.min(...fanBacks.map((b) => b.x0)), x1: Math.max(...fanBacks.map((b) => b.x1)), y0: Math.min(...fanBacks.map((b) => b.y0)), y1: Math.max(...fanBacks.map((b) => b.y1)) };
    // a seat may be covered in play (Ruling 87) and at its result (R16), and sideways while bidding too (Ruling 89)
    const mayCover = at === 'play' || result || layout.kind === 'landscape';
    const upright = layout.kind === 'portrait';
    const centre = trickCentre(layout);

    // the band between my partner's column and the trick's slots (where the trick goes while bidding), across the board,
    // and its part under the trick's middle
    const partnerBottom = Math.max(...all.filter((b) => b.of === 'partner').map((b) => b.y1));
    const slots = Object.values(trickSlots(layout)).map((slot) => boundsOf({ ...slot, rotate: 4.8 }));
    const trickTop = boundsOf({ ...trickSlots(layout).partner, rotate: 4.8 }).y0;
    const band: Box | null = trickTop > partnerBottom ? { ...bounds, y0: partnerBottom, y1: trickTop } : null;
    const span = { x0: Math.max(bounds.x0, centre.x - GOAL.maxW / 2), x1: Math.min(bounds.x1, centre.x + GOAL.maxW / 2) };
    const under: Box | null = band && { ...band, ...span };
    // in play over the trick's slots (§5.7); while bidding and at the result the trick's place is free and the goal may take it
    const above: Box | null = at === 'play' ? { ...bounds, y1: trickTop } : null;
    // on desktop in play (S2): the felt over the trick's top slot by the trick's middle, then the band under its lowest
    // slot, over my hand and "Your turn"
    const s2 = nearTrick && scale === 'desktop' && at === 'play';
    const overTrick: Box | null = s2 ? { ...bounds, ...span, y1: trickTop } : null;
    const underTrick: Box | null = s2
        ? { ...span, y0: Math.max(...slots.map((s) => s.y1)), y1: Math.min(yourTurnBox(layout).y, ...handPlaces(layout, 8).map((card) => boundsOf(card).y0)) }
        : null;
    const tiers = [overTrick, underTrick, under, band, above, bounds].filter((tier): tier is Box => tier !== null && tier.y1 > tier.y0);

    // the deck's whole rooms, best first: the steady one, then free in the corners' quarters (the top ones first: at the
    // result the sheet is at the bottom, sideways between the bottom corners), then over the seat
    const corners: Corner[] = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
    // (where the moment may take the seat, the steady deck may be on its place: R34's sideways phones)
    // (sideways while someone else bids, my bid turn's room even where it isn't whole: I4 makes it a counter-and-Exit one)
    const lowOk = at === 'bidding' && layout.kind === 'landscape' && prefer !== undefined && prefer.w >= DECK.w && prefer.h >= EXIT.h;
    const offered = prefer && (whole(prefer, DECK) || lowOk || only === 'kept') ? prefer : null;
    const steady = offered && inside(boxOf(offered), bounds) && free(boxOf(offered), allD) ? [offered] : [];
    const steadyOver = offered && mayCover && inside(boxOf(offered), area) && free(boxOf(offered), restD) ? [offered] : [];
    const freeDecks = only ? steady : [...steady, ...deckSpots(layout, bounds, allD, corners, DECK)];
    const seen = new Set(freeDecks.map((d) => `${d.x},${d.y}`));
    // (a deck kept from the rooms without the board's panels, where the goal takes the seat: on its place or free)
    const coverDecks = only === 'kept' ? (mayCover ? [...steadyOver, ...steady.filter((d) => !steadyOver.includes(d))] : [])
        : only ? steadyOver
        : mayCover ? [...steadyOver, ...freeDecks.filter((d) => !steadyOver.includes(d)), ...deckSpots(layout, area, restD, corners, DECK).filter((d) => !seen.has(`${d.x},${d.y}`))] : [];
    // R15: by rows (upright: a stacked row, then one compact line, then none), then free before over the seat
    const groups: { rows: number[]; cover: boolean }[] = (upright ? [[ROWS, 1], [ONE_LINE], [0]] : [[0]])
        .flatMap((rows) => (mayCover ? [false, true] : [false]).map((cover) => ({ rows, cover })));

    // the goal at least 200 wide; where no room holds that, at least 110 (the R14 tier, Task 4c)
    for (const goalW of [GOAL.w, GOAL.least]) {
        const found = search(goalW);
        if (found) return widened(found);
    }
    // no room holds even that (667×323's result): no goal, and the deck room the largest that holds Exit, free first
    const exitRoom = largest(bounds, allD, EXIT.w, EXIT.h) ?? (mayCover ? largest(area, restD, EXIT.w, EXIT.h) : null);
    if (exitRoom) {
        const deck = deckAt(exitRoom, DECK);
        return placed({ goal: { x: deck.x, y: deck.y, w: 0, h: 0 }, strip: null, deck });
    }
    // a window too small for the table (board-fit §7's known misses): under the HUD, whatever it meets
    const top = layout.hud + CLEAR;
    return placed({ goal: { x: EDGE, y: top, w: W - 2 * EDGE, h: GOAL.h }, strip: null, deck: { x: EDGE, y: top + GOAL.h + CLEAR, w: DECK.w, h: DECK.h } });

    /**
     * R15 with the goal at least `goalW` wide: within each group, a whole deck by the deck's order with the most rows
     * first, else the goal at its least and the deck the most of it shows. Null where no group holds the goal.
     * At the result sideways (R40), where R34 lets the lesson take the right seat's place, a deck that shows (its counter
     * at least) comes before the seat left free: a free arrangement whose deck room holds Exit alone waits for the group
     * over the seat, and stands only where that has no deck that shows either (844×340 and 851×329 beside the sheet).
     */
    function search(goalW: number): LessonRooms | null {
        const shows = (rooms: LessonRooms) => rooms.deck.w >= COUNTER_W;
        let held: LessonRooms | null = null;
        // the goal's room with `rows` bubble rows under it, off `taken`; over the seat's place only with `cover`. Where no
        // free room holds it with nothing taken, none does with something taken: only the seat's place is searched then
        const freeAtAll = new Map<number, boolean>();
        const goalRoom = (taken: Box[], rows: number, cover: boolean): Box | null => {
            const tall = goalTall.least + stripHeight(rows);
            if (!freeAtAll.has(rows)) freeAtAll.set(rows, largest(bounds, all, goalW, tall) !== null);
            const boxes = [...all, ...taken];
            return (freeAtAll.get(rows) ? tiers.reduce<Box | null>((found, within) => found ?? largest(within, boxes, goalW, tall), null) : null)
                ?? (cover ? offFan(largest(area, [...rest, fan, ...taken], goalW, tall), largest(area, [...rest, ...taken], goalW, tall), rows) : null);
        };
        for (const { rows: tried, cover } of groups) {
            for (const rows of tried) {
                if (!goalRoom([], rows, cover)) continue;
                for (const deck of cover ? coverDecks : freeDecks) {
                    const room = goalRoom([boxOf(deck)], rows, cover);
                    if (room) return placed({ ...fewerRows(room, rows), deck });
                }
            }
            if (only) continue;
            let best: { rooms: LessonRooms; rows: number } | null = null;
            for (const rows of tried) {
                for (const rooms of leastGoals(rows, cover, goalW)) {
                    if (best === null || rank(rooms, rows) > rank(best.rooms, best.rows)) best = { rooms, rows };
                }
            }
            if (best && result && seat === 'right' && !cover && !shows(best.rooms)) {
                held = best.rooms;
                continue;
            }
            if (best && (held === null || shows(best.rooms))) return best.rooms;
            if (held) return held;
        }
        return null;
    }

    /**
     * Within a group: a seat left free, a whole deck, the second row (R15's 2–4); then a deck that shows its grid (stacked
     * or side by side, R69), the goal off the seat's fan (R68), and the larger deck (R15's 5).
     */
    function rank(rooms: LessonRooms, rows: number): number {
        return (rooms.covers === null ? 8 : 0) + (whole(rooms.deck, DECK) ? 4 : 0) + (rows >= ROWS ? 2 : 0)
            + (deckForm(rooms.deck, gridOf(SLOT.compact)).grid ? 1 : 0) + (offFans && !meets(boxOf(rooms.goal), fan) ? 0.5 : 0)
            + (rooms.deck.w * rooms.deck.h) / (4 * (SIDE.w * DECK.h + 1));
    }

    /**
     * Of the seat's place's goal rooms, the one off its fan (`clear`) where it holds the goal block as tall as the one over
     * it (`over`: the same density and strip, cut's cap) and as wide, up to a short goal's sub-line (SUB_W, R56); else
     * `over` (R68: the backing is the fallback).
     */
    function offFan(clear: Box | null, over: Box | null, rows: number): Box | null {
        if (!offFans) return over ?? clear;
        if (!clear || !over) return clear ?? over;
        const most = goalTall.most + (upright ? stripHeight(rows) : 0);
        const tall = (room: Box) => Math.min(room.y1 - room.y0, most);
        const wide = (room: Box) => Math.min(room.x1 - room.x0, SUB_W);
        return tall(clear) >= tall(over) && wide(clear) >= wide(over) ? clear : over;
    }

    /**
     * The goal and its strip at their least (`goalW` or the room's width, at most 420; the goal's least height and the
     * rows) in each goal room, as near the trick or as near a room's edge as it goes, each with the deck where the most of
     * it shows, never less than Exit needs.
     */
    function leastGoals(rows: number, cover: boolean, goalW: number): LessonRooms[] {
        const tall = goalTall.least + stripHeight(rows);
        const rooms = [...tiers.map((within) => largest(within, all, goalW, tall)), ...(cover ? [largest(area, [...rest, fan], goalW, tall), largest(area, rest, goalW, tall)] : [])]
            .filter((room): room is Box => room !== null);
        const out: LessonRooms[] = [];
        const seenGoals = new Set<string>();
        for (const room of rooms) {
            for (const w of [Math.min(room.x1 - room.x0, GOAL.maxW), goalW]) {
                for (const x of [clamp(centre.x - w / 2, room.x0, room.x1 - w), room.x0, room.x1 - w]) {
                    for (const y of [clamp(centre.y - tall / 2, room.y0, room.y1 - tall), room.y0, room.y1 - tall]) {
                        if (seenGoals.has(`${x},${y},${w}`)) continue;
                        seenGoals.add(`${x},${y},${w}`);
                        const goal: Rect = { x, y, w, h: goalTall.least };
                        const strip: Rect | null = rows > 0 ? { x, y: y + goalTall.least, w, h: stripHeight(rows) } : null;
                        const taken = [boxOf(goal), ...(strip ? [boxOf(strip)] : [])];
                        const deck = [{ within: bounds, boxes: allD }, ...(cover ? [{ within: area, boxes: restD }] : [])]
                            // (R69: where no stacked room is left, a side-by-side one, the grid beside the counter and Exit)
                            .flatMap(({ within, boxes }) => [[DECK.w, EXIT.h, DECK.w], [EXIT.w, DECK.h, DECK.w], [EXIT.w, EXIT.h, DECK.w], [SIDE.w, SIDE.h, SIDE.w]]
                                .map(([dw, dh, most]) => {
                                    const one = largest(within, [...boxes, ...taken], dw, dh);
                                    return one && deckAt(one, { w: most, h: DECK.h });
                                }))
                            .filter((one): one is Rect => one !== null)
                            .reduce<Rect | null>((most, one) => (most === null || one.w * one.h > most.w * most.h ? one : most), null);
                        if (deck) out.push(placed({ goal, strip, deck }));
                    }
                }
            }
        }
        return out;
    }

    /**
     * The goal and, upright, its strip of `rows` bubble rows right under it, cut from `room`: as tall as a goal line needs
     * at most, centred over the trick where the room lets them, else as near it as it lets them.
     */
    function cut(room: Box, rows: number): { goal: Rect; strip: Rect | null } {
        const stripH = upright ? stripHeight(rows) : 0;
        const w = Math.min(room.x1 - room.x0, GOAL.maxW);
        const h = Math.min(room.y1 - room.y0, goalTall.most + stripH);
        const x = clamp(centre.x - w / 2, room.x0, room.x1 - w);
        const y = clamp(centre.y - h / 2, room.y0, room.y1 - h);
        return { goal: { x, y, w, h: h - stripH }, strip: stripH > 0 ? { x, y: y + (h - stripH), w, h: stripH } : null };
    }

    /**
     * The goal and, upright, its strip cut from `room` (Task 10d item 8, R54): the goal as tall as the best density it keeps
     * over the least row (one compact line), and the strip the rest, two stacked rows at most (375×812's 148-px room: the
     * goal compact, 60, and the strip 88.1; on my bid turn there, 93.5 under my bid panel, where no stacked row fits beside
     * the goal: 60 and 33.5). A bubble that needs more takes it from the goal while it shows (CoachLayer, R55).
     */
    function fewerRows(room: Box, rows: number): { goal: Rect; strip: Rect | null } {
        const all = cut(room, rows);
        if (!all.strip) return all;
        const total = all.goal.h + all.strip.h;
        const keep = Math.max(goalHeights(scale)[goalDensity(total - stripHeight(ONE_LINE), scale)], total - stripHeight(2));
        return { goal: { ...all.goal, h: keep }, strip: { ...all.strip, y: all.goal.y + keep, h: total - keep } };
    }

    /**
     * Sideways while bidding (I4, R56): a goal of the short density narrower than its widest sub-line (SUB_W) cuts it. The
     * deck is empty then, so a deck room of its counter and Exit (no grid) beside a goal room that wide comes first, at the
     * same seat taken and the same density or better (812×375@2 on my bid turn: the goal 332 wide, not 216).
     */
    function widened(found: LessonRooms): LessonRooms {
        if (layout.kind !== 'landscape' || (at !== 'bidding' && at !== 'myBid') || found.goal.w >= SUB_W || found.goal.w === 0) return found;
        const rank = (rooms: LessonRooms) => DENSITIES.indexOf(goalDensity(rooms.goal.h, scale));
        if (rank(found) > DENSITIES.indexOf('short')) return found;
        const low = deckSpots(layout, bounds, allD, corners, { w: DECK.w, h: EXIT.h });
        for (const deck of [...freeDecks, ...low]) {
            const room = tiers.reduce<Box | null>((one, within) => one ?? largest(within, [...all, boxOf(deck)], SUB_W, goalTall.least), null);
            if (!room) continue;
            const { goal } = cut(room, 0);
            // the deck as tall as the felt over it lets it, up to its whole room
            const over = [...all, boxOf(goal)].filter((b) => b.x0 - CLEAR < deck.x + deck.w && deck.x < b.x1 + CLEAR && b.y1 + CLEAR <= deck.y + deck.h);
            const top = Math.max(deck.y + deck.h - DECK.h, ...over.map((b) => b.y1 + CLEAR));
            const rooms = placed({ goal, strip: null, deck: { ...deck, y: Math.min(deck.y, top), h: deck.y + deck.h - Math.min(deck.y, top) } });
            if (rooms.covers === found.covers && rank(rooms) >= rank(found)) return rooms;
        }
        return found;
    }

    /** The rooms, and the seat any of them meets. */
    function placed(rooms: Omit<LessonRooms, 'covers'>): LessonRooms {
        const boxes = [rooms.goal, rooms.strip, rooms.deck].filter((one): one is Rect => one !== null).map(boxOf);
        const covers = all.some((b) => b.of === seat && boxes.some((one) => meets(one, b))) ? seat : null;
        return { ...rooms, covers };
    }
}
