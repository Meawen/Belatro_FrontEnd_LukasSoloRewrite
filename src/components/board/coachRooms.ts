/*
 * Where this file's comments cite a reason (final review I4): the IDs resolve in Škola bele redesign's record, in the
 * owner's notes (the stiglja-notes repository, sdd/2026-11-13-skola-bele-redesign/):
 * - "R1"–"R99" (also written "Ruling R22") are the redesign's rulings, one line each in rulings.md;
 * - "§" numbers, and "spec", are the design spec there (2026-11-13-skola-bele-redesign-design.md);
 * - "editor N" are the editor reviews' findings, and task IDs ("Task 11.7c", "fix round 1", "item 8", "C1", "M4a", "S3")
 *   the plan's tasks (plan.md) and their reviews' findings; the rulings name them where they decided something.
 * That R-namespace is the redesign's own. It is not the board-fit spec's ("Ruling R…", "R-31" in board-fit's comments),
 * nor the open beta's: its rulings are written here without the R ("Ruling 69", "Rulings 87/89/92"), as the design spec
 * cites the ones it keeps.
 */
import { SLOT } from '../guide/deck';
import { goalDensity, goalHeights, type GoalDensity, type LessonScale } from './coach';
import { CLEAR, EDGE, largest, obstacles, type Box, type CoachAt } from './coachSpot';
import { declaredStep, seatBoxes, seatSpot } from './seatSpot';
import { boundsOf, fanPlaces, handPlaces, hudBoxes, pilePlaces, tableTargets, trickCentre, trickSlots, yourTurnBox, type Layout, type Rect, type Size, type Targets } from './model/cardTargets';
import type { BoardModel, SeatModel, SeatPosition } from './model/boardModel';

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
     * The deck's tray (R76) in one of deckKit's forms, its grid, its counter and Exit in it: whole, 116 × 80 (on desktop
     * 212 × 115, deckRoom), else the form that shows the most of it (R37 at the least: Exit alone, 39 × 38); one room from
     * the deal through the last trick where one holds every moment, else moved once, when play opens (deckPlan).
     */
    deck: Rect;
    /** The seat the lesson takes where no room fits (Rulings 87/89/92 fallback), else null. */
    covers: 'partner' | 'right' | null;
    /**
     * The goal's room meets a plate or a chip as the board draws them (final review I3, ledger C1): no room beside the deck
     * holds the goal off them (R75), so it takes the room the deck's rules give it, a marked cut (the goal says so,
     * `data-truncated`, for fit-check), rather than none. Absent where the goal's room keeps off them.
     */
    goalCut?: true;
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
/**
 * The deck's tray (Ruling R76): the deck is one object, its grid, its counter and Exit on one opaque --ink tray with the
 * bubbles' pixel border, 4 px in from its edge all round. A deck room is the tray's outer box.
 */
export const TRAY = 4;
const trayed = ({ w, h }: Size): Size => ({ w: w + 2 * TRAY, h: h + 2 * TRAY });
/**
 * The deck's counter (the pixel face) at its widest ("Deck 32 / 32": 69.4 px in Chromium, "Špil 32 / 32" 64.8), on its
 * line 2 px under the grid: on phones 16 px, on desktop 20 (editor 14: 86.8 wide at its widest).
 */
const COUNTER: Record<LessonScale, Size> = { phone: { w: 70, h: 2 + 16 }, desktop: { w: 87, h: 2 + 20 } };
/**
 * Exit's chip (38.8 × 18, "Izađi"; "Exit" 32) in the counter's row: on a phone the row of the two is 108 wide and holds
 * hr's (64.8 and 38.8, 4.4 px apart) and en's (69.4 and 32, 6.6 apart).
 */
const EXIT_CHIP = 38;
/**
 * Off a phone (Board's `phone`: upright, or sideways narrower than 1024), Exit's destination is a tag beside its chip in
 * the same row (R76, editor 14: one tag row, not two stacked tags), 2 px on: its short form at its widest, "na početnu"
 * (76.5 px in Chromium; "to start" 52.3, "Doma" 43.6).
 */
const DEST = 2 + 77;
/** Whether Exit's destination shows beside it (Board.tsx's `phone`: on a phone it is for screen readers only). */
const exitLineShows = (layout: Layout) => !(layout.kind === 'portrait' || (layout.kind === 'landscape' && layout.viewport.width < 1024));
/** Exit's row under the counter, where the two can't sit side by side: 2 px and its chip's 18. */
const EXIT_ROW = 2 + 18;
/**
 * Exit's 44-px hit area reaches 20 px over its chip (R20): in a tray of the counter and Exit's row alone, 16 px over the
 * tray, so that room is as much taller, the tray at its bottom (deckForm's `trayTop`).
 */
const REACH = 20 - TRAY;
/**
 * Between the grid and the counter's column beside it (R69's side-by-side form: the compact grid, 86 × 54, with the counter
 * over Exit beside it, 160 × 54 in its 168 × 62 tray).
 */
const SIDE_GAP = 4;

/** What a deck shows in each room it may take (deckKit): its grid, its counter and the row of the counter and Exit. */
export interface DeckKit {
    /** The grid it fills: compact on phones (86 × 54), large on desktop (133 × 85, S1). */
    grid: Size;
    counter: Size;
    /** The counter and Exit side by side, with Exit's destination where it shows. */
    row: number;
    /** Exit's chip with its destination where it shows. */
    exit: number;
    /** The rooms it may take (each a tray's outer box but Exit alone's), most shown first (deckPlan, R76). */
    forms: readonly Size[];
}
const kits = new WeakMap<Layout, DeckKit>();
/**
 * A layout's deck (R76): its rooms, most shown first, each its tray's outer box (TRAY round it):
 * - the grid over the row of the counter and Exit: on a phone 116 × 80, on desktop as wide as that row with Exit's
 *   destination, 212 × 115 (deckRoom);
 * - on a phone window the side-by-side form (R69, inside the tray now): the grid beside the counter over Exit, 168 × 62;
 * - the grid over the counter over Exit (94 × 100: 800×300's result, in the column the sheet leaves);
 * - the counter and Exit in their row, no grid (116 × 26, under the 16 px Exit's hit area reaches over it: 116 × 42);
 * - the counter over Exit (78 × 46);
 * - Exit alone, no tray (39 × 38: its chip and its hit area over it, Task 4c): R37's last resort.
 */
export function deckKit(layout: Layout): DeckKit {
    const known = kits.get(layout);
    if (known) return known;
    const scale = lessonScale(layout);
    const grid = gridOf(scale === 'desktop' ? SLOT.large : SLOT.compact);
    const counter = COUNTER[scale];
    const line = exitLineShows(layout);
    const exit = EXIT_CHIP + (line ? DEST : 0);
    const row = counter.w + exit;
    const forms = [
        trayed({ w: Math.max(grid.w, row), h: grid.h + counter.h }),
        ...(line ? [] : [trayed({ w: grid.w + SIDE_GAP + counter.w, h: grid.h })]),
        trayed({ w: Math.max(grid.w, counter.w, exit), h: grid.h + counter.h + EXIT_ROW }),
        { ...trayed({ w: row, h: counter.h }), h: trayed({ w: row, h: counter.h }).h + REACH },
        trayed({ w: Math.max(counter.w, exit), h: counter.h + EXIT_ROW }),
        EXIT,
    ];
    const kit = { grid, counter, row, exit, forms };
    kits.set(layout, kit);
    return kit;
}
/**
 * The deck room that shows it all, the grid over its row (deckKit's first): on a phone window 118 × 80; on desktop, the
 * large grid over the 20-px counter and Exit with its destination, 214 × 115.
 */
export const deckRoom = (layout: Layout): Size => deckKit(layout).forms[0];
/**
 * Exit alone (§5.1, R20): its chip (38.8 × 18, "Izađi") and its 44-px hit area's 20 px over it; the hit area's other 6 px
 * reach into the room's clearance. A deck room is never smaller (Task 4c): Exit in it stays tappable.
 */
const EXIT = { w: 39, h: 38 };
/**
 * What a deck room of `room`'s size shows (R76; CoachLayer lays it out), its parts never meeting (Task 10f): inside the
 * tray (`tray`, 4 px in), the grid over the row of the counter and Exit; where the tray is narrower than that row, the
 * counter over Exit's row under the grid; where it is too low for the grid over them, the grid beside the counter over
 * Exit (`side`, R69); else, no grid, the counter and Exit in their row or the counter over Exit. A room too small for
 * the counter in its tray shows Exit alone, no tray (R37's last resort). On desktop the large grid where the tray holds
 * it, else the compact one (`size`).
 */
export function deckForm(room: Size, kit: DeckKit): { tray: boolean; trayTop: number; counter: boolean; row: boolean; grid: boolean; side: boolean; size: 'large' | 'compact' } {
    const inner = { w: room.w - 2 * TRAY, h: room.h - 2 * TRAY };
    const { counter } = kit;
    const row = inner.w >= kit.row;
    const rows = counter.h + (row ? 0 : EXIT_ROW);
    const shows = inner.w >= Math.max(counter.w, kit.exit) && inner.h >= rows;
    const fits = (grid: Size) => shows && inner.w >= grid.w && inner.h >= grid.h + rows;
    const large = kit.grid.w > gridOf(SLOT.compact).w && fits(kit.grid);
    const grid = large ? kit.grid : gridOf(SLOT.compact);
    const stacked = fits(grid);
    const side = !stacked && kit.exit === EXIT_CHIP && inner.w >= grid.w + SIDE_GAP + counter.w && inner.h >= grid.h;
    // the counter and Exit's row alone: the tray at the room's bottom, Exit's hit area over it
    const trayTop = !stacked && !side && shows && row ? Math.max(0, room.h - (counter.h + 2 * TRAY)) : 0;
    return { tray: shows || side, trayTop, counter: shows || side, row: row && !side, grid: stacked || side, side, size: large ? 'large' : 'compact' };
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

/** The deck's tray keeps 8 px from every plate and chip (R76): 2 more than every room's 6 (coachSpot's CLEAR). */
const PLATE_CLEAR = 8;
/** My partner's row sideways wraps a busy column (a long name) onto a second line (coachSpot): the plate's 26 and 4 px. */
const SECOND_LINE = 30;

/**
 * Each seat's plate with its timer bar, and its row of chips, as Seats draws them at their widest (a long name: as far as
 * the seat's maxWidth lets it run, my partner's row sideways a line taller, as coachSpot's obstacles have them), without
 * their declared cards. The deck's tray keeps 8 px from them (R76), its own seat's too where the lesson takes a seat's
 * place: the tray may lie over that seat's fan and declared cards (R87, R89), never its plate or its chips.
 */
function plateBoxes(layout: Layout): Box[] {
    const targets = tableTargets(layout);
    // a seat's declared cards come with one team's boxes: none for me and my partner in 'theirs', none for the side seats in 'mine'
    const bare = [
        ...seatBoxes(layout, targets, 'theirs').filter(({ id }) => id === 'me' || id === 'partner'),
        ...seatBoxes(layout, targets, 'mine').filter(({ id }) => id === 'left' || id === 'right'),
    ];
    return bare.map(({ id, box }) => {
        const position = id as SeatPosition;
        const b: Box = { ...boxOf(box), of: position };
        if (position === 'me') return b;
        const { left, maxWidth, transform } = seatSpot(TABLE_SEATS[position], targets, layout);
        const wide = maxWidth === undefined ? b : transform ? { ...b, x0: Math.min(b.x0, left - maxWidth) } : { ...b, x1: Math.max(b.x1, left + maxWidth) };
        return position === 'partner' && layout.kind === 'landscape' ? { ...wide, y1: wide.y1 + SECOND_LINE } : wide;
    });
}

/**
 * The HUD's Challenge column as coachSpot keeps it (hudBoxes: upright Challenge over its info button under the first line,
 * sideways Challenge's line under the left group's): the HUD shows it only while a trump is called, until the docked hand
 * result holds it (Hud.tsx). While someone else bids, on my bid turn and at the result the deck may take its place.
 */
function challengeBox(layout: Layout): Box | null {
    const parts = hudBoxes(layout).slice(1);
    const column = layout.kind === 'portrait' ? parts.find((one) => one.h > 50) : layout.kind === 'landscape' ? parts.find((one) => one.y > 50) : undefined;
    return column ? boxOf(column) : null;
}

/**
 * What a seat's bubble keeps off (CoachLayer, R33): lessonObstacles, its own seat's fan too (R33 lets it cover its own
 * plate, chips and declared cards only: the fans' boxes are no seat's here). While bidding and at the result, when no
 * seat shows declared cards (they come with play and go with its first trick: Seats), the side seats' columns under
 * their plates are a chip row, not coachSpot's reserve for their declared cards (Task 10d, M4b: the felt over my plate
 * is free until play). The rooms keep that reserve. The board's panels (`panels`, Task 10f) are no seat's: every bubble
 * keeps off them. While bidding my hand holds six cards (the talon comes with the call) and no trick is won yet: the piles
 * are where the board draws them by a hand of six, empty (their box, no backs): a bubble by its plate grows over the
 * felt beside them toward the table's middle (editor 6: 812×375's handover).
 */
export function bubbleObstacles(layout: Layout, at: LessonAt, sheet?: Rect, panels: readonly Rect[] = []): Box[] {
    const fan = fanOf(layout);
    const bidding = at === 'bidding' || at === 'myBid';
    const piles = pileBoxes(layout);
    const hand = (n: number) => boxesHull(handPlaces(layout, n).map((card) => boundsOf(card)));
    const [eight, six] = [hand(8), hand(BID_HAND)];
    const all = lessonObstacles(layout, at, sheet, panels)
        .filter((b) => !bidding || !piles.some((pile) => sameBox(pile, b)))
        .map((b) => (fan(b) ? { ...b, of: undefined } : bidding && sameBox(b, eight) ? six : b));
    return at === 'play' ? all : chipRows(layout, bidding ? [...all, ...emptyPiles(layout)] : all);
}
/** The piles as the board draws them while bidding: by my hand of six, empty (Piles.tsx: their box, no backs). */
function emptyPiles(layout: Layout): Box[] {
    const places = pilePlaces(layout, BID_HAND, 'A');
    return (['A', 'B'] as const).map((team) => {
        const { left, top, width, height, scale } = places[team];
        const x0 = left + (width - width * scale) / 2;
        const y0 = top + (height - height * scale) / 2;
        return { x0, x1: x0 + width * scale, y0, y1: y0 + height * scale };
    });
}
/** My hand while bidding: six cards (Bela deals two more with the call). */
const BID_HAND = 6;
const boxesHull = (boxes: Box[]): Box => ({ x0: Math.min(...boxes.map((b) => b.x0)), x1: Math.max(...boxes.map((b) => b.x1)), y0: Math.min(...boxes.map((b) => b.y0)), y1: Math.max(...boxes.map((b) => b.y1)) });

/** Whether a box is a seat's fan (coachSpot's hull of its eight backs). */
function fanOf(layout: Layout): (b: Box) => boolean {
    const near = (a: number, b: number) => Math.abs(a - b) < 0.01;
    const fans = (['partner', 'left', 'right'] as const).map((position) => {
        const backs = fanPlaces(layout, position, 8).map((back) => boundsOf(back));
        return { position, x0: Math.min(...backs.map((b) => b.x0)), y0: Math.min(...backs.map((b) => b.y0)) };
    });
    return (b) => fans.some((fan) => fan.position === b.of && near(fan.x0, b.x0) && near(fan.y0, b.y0));
}

/**
 * `boxes` with the side seats' columns under their plates as their chip row (Task 10d, M4b): while bidding and at the
 * result no seat shows declared cards (they come with play and go with its first trick: Seats).
 */
function chipRows(layout: Layout, boxes: Box[]): Box[] {
    const targets = tableTargets(layout);
    const rows = (['left', 'right'] as const).map((position) => {
        const { top, under } = seatSpot(TABLE_SEATS[position], targets, layout);
        return { position, y0: top + (under ?? 0) };
    });
    return boxes.map((b) => (rows.some((one) => one.position === b.of && Math.abs(b.y0 - one.y0) < 0.01) ? { ...b, y1: Math.min(b.y1, b.y0 + COLUMN.chip) } : b));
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
 * - **The deck** (R76) is one object: its grid, its counter and Exit on one opaque tray, its room the tray's outer box in
 *   one of deckKit's forms (the whole deck 116 × 80, on desktop 212 × 115; the grid beside its counter and Exit; the
 *   grid over the counter over Exit; the counter and Exit's row; the counter over Exit; Exit alone, R37), 8 px off every
 *   plate and chip (plateBoxes), its own seat's too where the lesson takes it (it may lie over that seat's fan and
 *   declared cards), and over the HUD's Challenge column where the HUD doesn't show it (bidding, the result). Its rooms
 *   are corner rooms (deckSpots): top-left, top-right, then bottom-left above my hand and bottom-right beside it, the
 *   nearer the corner the better. From the deal through the last trick it keeps one form and moves once at most, when
 *   play opens (deckPlan). At the result it stays in play's room where that is free of the sheet and shows the grid,
 *   else it takes the form that shows the most of it (its grid first). A deck room is never smaller than Exit needs
 *   (39 × 38: its chip and its hit area over it, Task 4c).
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
 *   (at least the R14 tier's 110, and 200 where moving the deck aside keeps that: 667×323's declaration moment) and it
 *   takes no seat that moving the deck would leave free: only the goal and its strip move (375×553's banner). Else it
 *   moves as the rooms do, and where no room is left for it, it shows what its room holds down to Exit alone (R37),
 *   whose hit area keeps off them as off every control.
 * - **`offFans`** (fix round 1, R68): where the goal takes a seat's place, it keeps off that seat's fan where a room as
 *   tall (its density) and as wide (up to SUB_W) is left there. Off (false), the rooms over the fan: R71's second choice,
 *   which CoachLayer takes where a bubble the fan-free rooms would cut reads whole there (fix round 2).
 * - **The goal beside the deck** (Task 11.7c): the deck's room decided so (R76, the arrangements above), the goal and its
 *   strip then take their room beside it by their own rules (goalBeside): never over a plate or chip (R75), by the
 *   HUD's controls as drawn (editor 1), above the sheet upright (editor 9).
 */
export function coachRooms(layout: Layout, at: LessonAt, sheet?: Rect, panels: readonly Rect[] = [], { offFans = true, deckPanels = [], plates, seats, bubbles }: RoomOptions = {}): LessonRooms {
    const shown: Panels = panels.length || deckPanels.length ? { all: panels, deck: deckPanels } : NO_PANELS;
    const [rooms, made] = deckRoomsOnce(layout, at, sheet, shown, offFans);
    return bubbles ? rooms : goalBeside(layout, at, sheet, rooms, made, shown, offFans, plates, seats);
}

/**
 * deckRooms, worked out once for the same layout, moment, sheet, panels and fan preference (final review I1): the
 * bubbles' rooms (`bubbles`) are the very rooms the goal's are decided from, and a change of the plates alone leaves
 * them as they were. Pure, so the same inputs give the same rooms: the last few of each layout are kept, by their exact
 * values.
 */
function deckRoomsOnce(layout: Layout, at: LessonAt, sheet: Rect | undefined, panels: Panels, offFans: boolean): [LessonRooms, Only] {
    const key = `${at}|${sheet ? rectKey(sheet) : ''}|${panels.all.map(rectKey).join(';')}|${panels.deck.map(rectKey).join(';')}|${offFans}`;
    let known = decided.get(layout);
    if (!known) decided.set(layout, (known = new Map()));
    const kept = known.get(key);
    if (kept) return kept;
    const made = deckRooms(layout, at, sheet, panels, offFans);
    known.set(key, made);
    if (known.size > DECIDED_KEPT) known.delete(known.keys().next().value!);
    return made;
}
const decided = new WeakMap<Layout, Map<string, [LessonRooms, Only]>>();
/** How many deck rooms a layout keeps (a hand's panels: the declaration moment's four bubbles, the prompt, the banner). */
const DECIDED_KEPT = 16;
const rectKey = (r: Rect) => `${r.x},${r.y},${r.w},${r.h}`;

/**
 * The goal and its strip beside the deck's room (Task 11.7c), by the goal's rules (GoalRules). Where they leave no room,
 * its room as the deck's rooms had it (667×323's result: none, R37). Where that meets a plate or chip drawn, the goal
 * takes it all the same, marked (`goalCut`: final review I3, ledger C1): R75 keeps it off them where any room allows,
 * but a goal that vanishes takes the move's instruction and its "Zašto?" with it, and fit-check could not see it.
 */
function goalBeside(layout: Layout, at: LessonAt, sheet: Rect | undefined, rooms: LessonRooms, made: Only, panels: Panels, offFans: boolean, plates?: readonly Rect[], seats?: readonly Rect[]): LessonRooms {
    // (a deck the rooms moved and made smaller than whole stood beside the goal at its least, as there: `least`)
    const only = made === false && !whole(rooms.deck, deckRoom(layout)) ? 'least' : 'kept';
    const kept = arrange(layout, at, sheet, rooms.deck, only, panels, offFans, { plates });
    // (sideways while bidding, where it has no room of 110, the felt of the HUD's Challenge column too: none is drawn then)
    const bare = kept.goal.w < GOAL.least && layout.kind === 'landscape' && (at === 'bidding' || at === 'myBid')
        ? arrange(layout, at, sheet, rooms.deck, only, panels, offFans, { plates, bare: true }) : kept;
    // (R95: in play sideways, where beside the deck it has no room of 200, the seats as the board draws them, not their
    // columns as coachSpot keeps them: 667×323, the felt under Ana's plate)
    const wider = bare.goal.w > kept.goal.w ? bare : kept;
    const asDrawn = wider.goal.w < GOAL.w && layout.kind === 'landscape' && at === 'play' && plates && seats
        ? arrange(layout, at, sheet, rooms.deck, only, panels, offFans, { plates, seats }) : wider;
    const beside = asDrawn.goal.w > wider.goal.w ? asDrawn : wider;
    // (the seat the deck takes as the deck's rooms have it: at the result the side seats' declared cards are gone, but the
    // deck on that seat's place still takes it, R40)
    const seat = seatOf(layout);
    const deckOn = lessonObstacles(layout, at, sheet, panels.all).some((b) => b.of === seat && meets(boxOf(rooms.deck), b)) ? seat : null;
    const drawn = (plates ?? []).map((b) => ({ x0: b.x - PLATE_CLEAR, x1: b.x + b.w + PLATE_CLEAR, y0: b.y - PLATE_CLEAR, y1: b.y + b.h + PLATE_CLEAR }));
    // (final review item 8a) sideways at the result, where beside the deck the goal has only the R14 tier's room (under
    // 200 wide), the room the deck's rules give it, ended 8 px over the first plate or chip under it (R75), where that is
    // wider and holds the goal at the compact density at least, on no other seat: 915×332's challenge, the felt over Ana's
    // plate, 164 wide as at dc473be, where beside the deck and the sheet it had 115 and was cut
    const ended = at === 'result' && layout.kind === 'landscape' && plates && beside.goal.w > 0 && beside.goal.w < GOAL.w && sameRect(beside.deck, rooms.deck)
        ? endedOver(rooms.goal, drawn) : null;
    if (ended && ended.w > beside.goal.w && ended.h >= goalHeights(lessonScale(layout)).compact && (rooms.covers === null || rooms.covers === beside.covers)) {
        return { ...rooms, goal: ended, strip: null, covers: rooms.covers ?? deckOn };
    }
    if (sameRect(beside.deck, rooms.deck) && beside.goal.w > 0) return { ...beside, covers: beside.covers ?? deckOn };
    const block = [rooms.goal, rooms.strip].filter((one): one is Rect => one !== null && one.w > 0).map(boxOf);
    if (!block.some((one) => drawn.some((b) => meets(one, b)))) return rooms;
    return { ...rooms, goalCut: true };
}

/** `room` ended over the first of `boxes` it meets (at that box's top), or null where one meets it at its own top. */
function endedOver(room: Rect, boxes: Box[]): Rect | null {
    const box = boxOf(room);
    let bottom = box.y1;
    for (const b of boxes) {
        if (!meets(box, b)) continue;
        if (b.y0 <= box.y0) return null;
        bottom = Math.min(bottom, b.y0);
    }
    return { ...room, h: bottom - room.y };
}

/** The rooms as the deck's room is decided (R76, Task 11.7b): see coachRooms; and how (`Only`: false where moved). */
function deckRooms(layout: Layout, at: LessonAt, sheet: Rect | undefined, panels: Panels, offFans: boolean): [LessonRooms, Only] {
    const plan = deckPlan(layout);
    const prefer = at === 'result' ? plan.play : plan[at];
    const [without, made] = at === 'result' ? atResult(layout, sheet, prefer, offFans) : [arrange(layout, at, sheet, prefer, true, NO_PANELS, offFans), true];
    if (panels === NO_PANELS) return [without, made];
    const stays = arrange(layout, at, sheet, without.deck, 'kept', panels, offFans);
    const moved = arrange(layout, at, sheet, prefer, false, panels, offFans);
    // (a panel never squeezes the goal into the R14 tier where moving the deck aside keeps it whole: 667×323's declaration
    // moment, R76: the coach's line keeps its band, the deck steps aside while the moment shows)
    const least = moved.goal.w >= GOAL.w ? GOAL.w : GOAL.least;
    // (at the result the seat play's rooms take may stay taken, R40: 844×340's challenge banner over the grid's corner's
    // column leaves the grid where it is)
    const taken = at === 'result' && stays.covers !== null && arrange(layout, 'play', undefined, plan.play, true).covers === stays.covers;
    const keeps = sameRect(stays.deck, without.deck) && stays.goal.w >= least && (stays.covers === null || moved.covers !== null || taken);
    return keeps ? [stays, 'kept'] : [moved, false];
}

/**
 * The result (R76): the deck stays in play's room where that is free of the sheet, shows its grid there and costs the rest
 * little (costsLittle; the seat play's rooms take may stay taken, R40: 844×340 and 800×300, the bottom-right corner
 * beside the sheet, the goal taking what is left); else
 * the rooms as R15 has them, the deck where the most of it shows (its grid first: never the bare counter where a room
 * holds the grid).
 */
function atResult(layout: Layout, sheet: Rect | undefined, play: Rect, offFans: boolean): [LessonRooms, Only] {
    const moved = arrange(layout, 'result', sheet, play, false, NO_PANELS, offFans);
    if (!deckForm(play, deckKit(layout)).grid) return [moved, false];
    const stays = arrange(layout, 'result', sheet, play, true, NO_PANELS, offFans);
    // (the seat play's rooms take may stay taken: R40, where R34 lets the lesson take the right seat's place)
    const taken = arrange(layout, 'play', undefined, play, true).covers;
    return sameRect(stays.deck, play) && costsLittle(stays, { ...moved, covers: moved.covers ?? taken }, lessonScale(layout)) ? [stays, true] : [moved, false];
}

/** The moments from the deal through the last trick, play's first. */
const DEAL: readonly CoachAt[] = ['play', 'bidding', 'myBid'];
/** Each layout's deck plan, worked out once (a few dozen arrangements; a layout changes only with the window). */
const plans = new WeakMap<Layout, Record<CoachAt, Rect>>();
/** How many free rooms of a form deckPlan tries for a set of moments (each costs an arrangement a moment). */
const PLAN_TRIES = 6;
/**
 * The widest a goal line of each density needs, so that its first line reads whole (hand 1's widest, in Chromium): short
 * and tight set the title and "Zašto?" on one row (hr mustTrump, 288.9 at 20 px), compact the title alone (239.9); roomy
 * wraps it. On desktop the title is a type step up (1.4 ×).
 */
const GOAL_NEEDS: Record<GoalDensity, number> = { tight: 290, short: 290, compact: 240, roomy: 0 };

/**
 * Whether `rooms` (the deck where deckPlan offers it) cost the rest little against `today` (the deck where the rooms put it
 * freely, R15): no seat taken that today leaves free (R15 (2)), the goal 200 wide at least (or as wide as today's, where
 * that is less: the R14 tier) and as wide as its first line needs at its density (GOAL_NEEDS) where today's is, and
 * upright the goal and its strip as tall as the goal at its least over a stacked row, where today's are (R15 (1)). R76
 * amends R52 here: the deck's steadiness may take the goal's spare room (its density, while its first line reads whole)
 * and the strip's second row; f0's fit-check gates what that costs. R83: the seat may be taken where the deck takes it in
 * its tray (`deckOnSeat`: deckTakesSeat).
 */
function costsLittle(rooms: LessonRooms, today: LessonRooms, scale: LessonScale, deckOnSeat = false): boolean {
    if (rooms.covers !== null && rooms.covers !== today.covers && !deckOnSeat) return false;
    const need = Math.max(GOAL.w, GOAL_NEEDS[goalDensity(rooms.goal.h, scale)] * (scale === 'desktop' ? 1.4 : 1));
    if (rooms.goal.w < Math.min(today.goal.w, need) - 0.01) return false;
    // (the goal and its strip as one block: the goal gives a bubble under it what it needs, R54, R55)
    const block = (one: LessonRooms) => one.goal.h + (one.strip?.h ?? 0);
    return !today.strip || (rooms.strip !== null && block(rooms) >= Math.min(block(today), goalH(scale).least + stripHeight(1)) - 0.01);
}

/**
 * Whether the deck takes the ruled seat's place in `rooms`, in its tray (R83: for the deck, R76's steadiness ranks above
 * R15 (2)'s no-seat preference on the ruled fan; deckBlocks keeps the tray 8 px off every plate and chip and off my bid
 * panel). The seat taken, the goal may take its place too, as wherever the lesson takes it (R34). 740×300 on my bid turn:
 * the deck keeps play's room over Ivo's fan, and the goal its band over it.
 */
function deckTakesSeat(layout: Layout, at: LessonAt, rooms: LessonRooms): boolean {
    // (the ruled seats only, upright and sideways: on desktop the lesson takes no seat, the spec's goal)
    if (layout.kind === 'desktop' || rooms.covers === null || !deckForm(rooms.deck, deckKit(layout)).tray) return false;
    return lessonObstacles(layout, at).some((b) => b.of === rooms.covers && meets(boxOf(rooms.deck), b));
}

/**
 * The deck's rooms from the deal through the last trick (R76: one object, one form, moved once at most, from bidding to
 * play, where the room allows). Of the forms deckKit offers, most shown first, play takes the first it holds a room for at
 * little cost to the rest (costsLittle). The deal keeps that room where someone else's bid and my bid turn hold it too,
 * else a room of that form that all three hold. Else, where play's room shows the grid and someone else's bid holds it
 * but no room of its form is left on my bid turn (667×323: my bid panel over it), the deck is in play's room while
 * someone else bids, and on my bid turn in the room that shows the most (R37). Else the deal keeps one form, the most
 * both show: someone else's bid and my bid turn share a room of it, and play has its own (one move, when play opens; R37
 * where that form shows less than play could: 375×553 and 360×640, the counter over Exit).
 */
function deckPlan(layout: Layout): Record<CoachAt, Rect> {
    const known = plans.get(layout);
    if (known) return known;
    const kit = deckKit(layout);
    const scale = lessonScale(layout);
    const { w: W, h: H } = layout.board;
    const bounds: Box = { x0: EDGE, x1: W - EDGE, y0: 0, y1: H - EDGE };
    const today = { play: arrange(layout, 'play'), bidding: arrange(layout, 'bidding'), myBid: arrange(layout, 'myBid') };
    const tried = new Map<string, boolean>();
    const holds = (at: CoachAt, deck: Rect) => {
        const key = `${at}:${deck.x},${deck.y},${deck.w},${deck.h}`;
        if (!tried.has(key)) {
            const rooms = arrange(layout, at, undefined, deck, true);
            tried.set(key, sameRect(rooms.deck, deck) && costsLittle(rooms, today[at], scale, deckTakesSeat(layout, at, rooms)));
        }
        return tried.get(key)!;
    };
    const rank = (deck: Rect) => kit.forms.findIndex((form) => deck.w >= form.w && deck.h >= form.h);
    const shows = (deck: Rect) => deckForm(deck, kit).grid;
    // the rooms of `form` free at every moment of `ats` (on the seat's place where each may take it): today's first
    const spots = (ats: readonly CoachAt[], form: Size): Rect[] => {
        const own = ats.map((at) => today[at].deck).filter((deck) => deck.w === form.w && deck.h === form.h);
        const free = deckSpots(layout, bounds, ats.flatMap((at) => deckBlocks(layout, at).near), CORNERS, form).slice(0, PLAN_TRIES);
        return [...own, ...free].filter((deck, i, list) => list.findIndex((one) => sameRect(one, deck)) === i);
    };
    // of the forms, most shown first, the first room (by its corner, deckSpots) every moment of `ats` holds
    const best = (ats: readonly CoachAt[]): Rect | null => {
        for (const form of kit.forms) {
            const room = spots(ats, form).find((deck) => ats.every((at) => holds(at, deck)));
            if (room) return room;
        }
        return null;
    };
    const play = best(['play']) ?? today.play.deck;
    const of = (ats: readonly CoachAt[], form: Size) => spots(ats, form).find((deck) => ats.every((at) => holds(at, deck))) ?? null;
    const form = kit.forms[Math.max(0, rank(play))];
    let plan: Record<CoachAt, Rect> | null = null;
    if (holds('bidding', play) && holds('myBid', play)) plan = { play, bidding: play, myBid: play };
    else {
        const all = of(DEAL, form);
        if (all) plan = { play: all, bidding: all, myBid: all };
        else if (shows(play) && holds('bidding', play) && !of(['bidding', 'myBid'], form)) {
            // (667×323: my bid panel over play's room, and no room of its form beside it on my bid turn)
            plan = { play, bidding: play, myBid: best(['myBid']) ?? today.myBid.deck };
        } else {
            // one form for the deal, as much as both show: someone else's bid and my bid turn share its room, play has its own
            for (const one of kit.forms.slice(kit.forms.indexOf(form))) {
                const bid = of(['bidding', 'myBid'], one);
                const own = one === form ? play : of(['play'], one);
                if (bid && own) {
                    plan = { play: own, bidding: bid, myBid: bid };
                    break;
                }
            }
        }
    }
    plan ??= { play, bidding: best(['bidding']) ?? today.bidding.deck, myBid: best(['myBid']) ?? today.myBid.deck };
    plans.set(layout, plan);
    return plan;
}

/** The deck's corners, in the order its rooms are tried (deckSpots). */
const CORNERS: Corner[] = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
/** The seat the lesson may take (Rulings 87/89/92): sideways the right seat, else my partner. */
const seatOf = (layout: Layout): Seat => (layout.kind === 'landscape' ? 'right' : 'partner');
/** Whether the lesson may take that seat at `at`: in play (Ruling 87), at the result (R16), sideways while bidding too (Ruling 89). */
const mayCoverAt = (layout: Layout, at: LessonAt) => at === 'play' || at === 'result' || layout.kind === 'landscape';
const sameBox = (a: Box, b: Box) => a.x0 === b.x0 && a.x1 === b.x1 && a.y0 === b.y0 && a.y1 === b.y1;

/**
 * What the deck room keeps off at `at` (R76): lessonObstacles' boxes (the HUD's Challenge column only in play, where it
 * shows: challengeBox), the board's panels for it alone (`deck`: the declaration moment's bubbles), and every seat's plate
 * and chips, 8 px (plateBoxes). `free` keeps off every seat; `over` lies on the seat the lesson may take, over its fan and
 * declared cards only; `near` is `over` where `at` lets the lesson take that seat, else `free`.
 */
function deckBlocks(layout: Layout, at: LessonAt, sheet?: Rect, panels: Panels = NO_PANELS): { free: Box[]; over: Box[]; near: Box[] } {
    const challenge = at === 'play' ? null : challengeBox(layout);
    const all = lessonObstacles(layout, at, sheet, panels.all).filter((b) => challenge === null || !sameBox(b, challenge));
    const more = PLATE_CLEAR - CLEAR;
    const plates = plateBoxes(layout).map((b) => ({ ...b, x0: b.x0 - more, x1: b.x1 + more, y0: b.y0 - more, y1: b.y1 + more }));
    const moment = panels.deck.map(boxOf);
    const seat = seatOf(layout);
    const free = [...all, ...moment, ...plates];
    const over = [...all.filter((b) => b.of !== seat), ...moment, ...plates];
    return { free, over, near: mayCoverAt(layout, at) ? over : free };
}

/**
 * What the goal and its strip keep off beside the deck (Task 11.7c), lessonObstacles' boxes (`shown`) as the board draws
 * them for the goal:
 * - every seat's plate and chips as the board draws them (`plates`, CoachLayer measures them), 8 px (R75: the goal never
 *   lies on a plate or a chip, the seat the lesson takes too; it may still lie over that seat's fan), no seat's (`of`
 *   none); where nothing is laid out (jsdom) there are none;
 * - with `seats` (R95, goalBeside's last look in play sideways), the seats as the board draws them: their plates, chips,
 *   declared cards and timer bars 8 px, every fan, and none of coachSpot's reserve for them;
 * - the HUD's Challenge column as the HUD draws it (Hud.tsx: Challenge while playing, and at the hand's end until the
 *   sheet holds it): in play upright its two controls, Challenge on its line and its info button under it, the goal's
 *   room starting 8 px right of that (editor 1: not right of Challenge's width), sideways the column; while bidding too
 *   (where the HUD draws none, as the rooms had it), but sideways not where the goal has no room of 110 without its felt
 *   (`bare`: 740×300 on my mus, the felt under the HUD's score);
 * - at the result, the sheet docked, of the column only what lies beside the sheet, from its top down: the felt over
 *   the sheet is the goal's (editor 1, 9: 844×340's band left of Mara, upright the felt over the sheet), not the column
 *   beside it, no wider than the column (851×329, 800×300, 740×300: there the lesson keeps the right seat's place, R40);
 *   and no seat shows declared cards then (Seats), so of the seats' columns only what is drawn: their plates and chips
 *   as measured, else the side seats' columns under their plates as their chip row (chipRows, as for the bubbles).
 */
function goalObstacles(layout: Layout, at: LessonAt, shown: Box[], sheet?: Rect, plates?: readonly Rect[], bare = false, seats?: readonly Rect[]): Box[] {
    const fan = fanOf(layout);
    const all = at !== 'result' && !seats ? shown : plates ? shown.filter((b) => b.of === undefined || fan(b)) : chipRows(layout, shown);
    const column = challengeBox(layout);
    const more = PLATE_CLEAR - CLEAR;
    const pad = (b: Box): Box => ({ x0: b.x0 - more, x1: b.x1 + more, y0: b.y0 - more, y1: b.y1 + more });
    const hud: Box[] = column === null ? []
        : at === 'result' && sheet ? (sheet.y < column.y1 ? [{ ...column, y0: Math.max(column.y0, sheet.y) }] : [])
            : layout.kind === 'portrait' ? [
                { ...column, y1: column.y0 + HUD_LINE },
                { x0: column.x0, x1: column.x0 + HUD_LINE + more, y0: column.y1 - HUD_LINE, y1: column.y1 },
            ] : bare ? [] : [column];
    return [
        ...(column ? all.filter((b) => !sameBox(b, column)) : all),
        ...hud,
        ...[...(plates ?? []), ...(seats ?? [])].map((plate) => pad(boxOf(plate))),
    ];
}
/** A line of the HUD (cardTargets' HUD.line): upright, Challenge's, and its info button's 44 × 44 under it. */
const HUD_LINE = 44;

/** The goal's densities, least first (R53 compares them). */
const DENSITIES: readonly GoalDensity[] = ['tight', 'short', 'compact', 'roomy'];

/**
 * The rooms at `at` (see coachRooms). On desktop in play (S2, R53) the goal takes a room over or under the trick only
 * where it holds the goal at the density of the room it takes without them, or better: it never moves nearer at a lower
 * density (1440×900: the 48.5 px over the trick don't hold it at all, so it keeps the room without them, right of the
 * trick and compact since R76's 212-wide tray took the top left's felt; 1280×720: over the trick, compact both ways).
 */
function arrange(layout: Layout, at: LessonAt, sheet?: Rect, prefer?: Rect, only: Only = false, panels: Panels = NO_PANELS, offFans = true, rules: GoalRules = 'deck'): LessonRooms {
    const near = arrangeIn(layout, at, sheet, prefer, only, true, panels, offFans, rules);
    if (lessonScale(layout) !== 'desktop' || at !== 'play') return near;
    const today = arrangeIn(layout, at, sheet, prefer, only, false, panels, offFans, rules);
    const rank = (rooms: LessonRooms) => DENSITIES.indexOf(goalDensity(rooms.goal.h, 'desktop'));
    return rank(near) >= rank(today) ? near : today;
}

/**
 * Where the deck may go: anywhere, `prefer` first (false); in `prefer` and nowhere else (true); or there whatever its
 * size, the room it has without the board's panels (`kept`, Task 10f); or there beside the goal at its least only
 * (`least`, Task 11.7c: as a deck moved there and made smaller had it).
 */
type Only = boolean | 'kept' | 'least';
/** The board's panels the rooms keep off (`all`), and those only the deck room keeps off (`deck`). */
interface Panels {
    all: readonly Rect[];
    deck: readonly Rect[];
}
const NO_PANELS: Panels = { all: [], deck: [] };
/**
 * Which rules the goal takes its room by: `deck`, as the deck's room is decided (R76: lessonObstacles, the goal over a seat's
 * plate where the lesson takes it); else beside the deck once decided (Task 11.7c: goalObstacles off the seats' `plates`
 * and chips as drawn, SHEET_GAP).
 */
type GoalRules = 'deck' | { plates?: readonly Rect[]; bare?: boolean; seats?: readonly Rect[] };
/** Upright at the result the goal's block sits this far above the docked sheet's top (editor 9, spec §7.3). */
export const SHEET_GAP = 12;
/**
 * coachRooms' options: `offFans` (R68, R71), the panels only the deck room keeps off (`deckPanels`, fix round 2), the
 * seats' plates and chips as the board draws them (`plates`, board coordinates, CoachLayer measures them; R75): the goal
 * keeps 8 px off them; and `bubbles`, the rooms by the deck's rules alone (R75 binds the goal only: a bubble that takes
 * the goal's place keeps R71, Task 11.7c).
 */
export interface RoomOptions {
    offFans?: boolean;
    deckPanels?: readonly Rect[];
    plates?: readonly Rect[];
    /** The seats' declared cards and timer bars as the board draws them (CoachLayer measures them; R95). */
    seats?: readonly Rect[];
    bubbles?: boolean;
}

/**
 * The rooms at `at`, with `prefer` (the planned deck) offered first for the deck where it is whole and free; with `only`,
 * the deck there, whatever its form, and nowhere else (where no goal fits beside it, the rooms of last resort, which
 * deckPlan turns down);
 * with `nearTrick`, on desktop in play the rooms over and under the trick first (S2); off the board's `panels` too; with
 * `offFans`, where the goal takes a seat's place, off its fan where a room as tall is left (R68).
 */
function arrangeIn(layout: Layout, at: LessonAt, sheet: Rect | undefined, prefer: Rect | undefined, only: Only, nearTrick: boolean, panels: Panels, offFans: boolean, rules: GoalRules): LessonRooms {
    const { w: W, h: H } = layout.board;
    const bounds: Box = { x0: EDGE, x1: W - EDGE, y0: 0, y1: H - EDGE };
    const result = at === 'result';
    const scale = lessonScale(layout);
    const kit = deckKit(layout);
    const DECK = kit.forms[0];
    const goalTall = goalH(scale);
    // coachSpot's obstacles (hand 2's panel keeps them as they are), my partner's busy cards aside, and the piles (R22);
    // beside the deck, the goal's own (R75, editor 1)
    const shown = lessonObstacles(layout, at, sheet, panels.all);
    const all = rules === 'deck' ? shown : goalObstacles(layout, at, shown, sheet, rules.plates, rules.bare, rules.seats);
    const seat = seatOf(layout);
    const rest = all.filter((b) => b.of !== seat);
    // what the deck room keeps off (R76): every plate and chip 8 px, its own seat's too; the board's panels for it alone
    const { free: allD, over: restD } = deckBlocks(layout, at, sheet, panels);
    // sideways from the right seat's top (its fan's), as coachSpot's
    const area = seat === 'right' ? { ...bounds, y0: Math.min(...all.filter((b) => b.of === 'right').map((b) => b.y0)) } : bounds;
    // the seat's fan at its widest (eight backs): where the goal takes the seat's place, it keeps off the fan where a room
    // of the same density is left there (R68: lesson text over a fan reads on a backing, the fallback)
    const fanBacks = fanPlaces(layout, seat, 8).map((back) => boundsOf(back));
    const fan: Box = { x0: Math.min(...fanBacks.map((b) => b.x0)), x1: Math.max(...fanBacks.map((b) => b.x1)), y0: Math.min(...fanBacks.map((b) => b.y0)), y1: Math.max(...fanBacks.map((b) => b.y1)) };
    // a seat may be covered in play (Ruling 87) and at its result (R16), and sideways while bidding too (Ruling 89)
    const mayCover = mayCoverAt(layout, at);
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
    // upright at the result, beside the deck (editor 9, spec §7.3 "above the sheet"): first the band right over the docked
    // sheet, the goal's block (the goal and its strip) at its bottom, SHEET_GAP over the sheet's top (cut)
    const aboveSheet: Box | null = rules !== 'deck' && result && upright && sheet
        ? { ...bounds, y0: Math.max(bounds.y0, sheet.y - SHEET_GAP - goalTall.most - stripHeight(ROWS)), y1: sheet.y - SHEET_GAP }
        : null;
    // R95: in play sideways with the seats as the board draws them, first the felt under the left seat's plate, left of the
    // trick (667×323: about 182 × 86 there, where the room beside the deck and off Ivo's plate is 127 wide)
    const underLeft: Box | null = rules !== 'deck' && rules.seats
        ? { ...bounds, x1: Math.min(...slots.map((s) => s.x0)), y0: seatSpot(TABLE_SEATS.left, tableTargets(layout), layout).top }
        : null;
    const tiers = [underLeft, aboveSheet, overTrick, underTrick, under, band, above, bounds].filter((tier): tier is Box => tier !== null && tier.y1 > tier.y0);

    // the deck's whole rooms, best first: the planned one (deckPlan), then free in the corners' quarters (the top ones
    // first: at the result the sheet is at the bottom, sideways between the bottom corners), then over the seat
    const corners = CORNERS;
    // (where the moment may take the seat, the planned deck may be on its place: R34's sideways phones; with `only`, the
    // planned room whatever its form)
    const offered = prefer && (only || whole(prefer, DECK)) ? prefer : null;
    const steady = offered && inside(boxOf(offered), bounds) && free(boxOf(offered), allD) ? [offered] : [];
    const steadyOver = offered && mayCover && inside(boxOf(offered), area) && free(boxOf(offered), restD) ? [offered] : [];
    const freeDecks = only === 'least' ? [] : only ? steady : [...steady, ...deckSpots(layout, bounds, allD, corners, DECK)];
    const seen = new Set(freeDecks.map((d) => `${d.x},${d.y}`));
    // (a deck kept from the rooms without the board's panels, where the goal takes the seat: on its place or free)
    const coverDecks = only === 'least' ? [] : only ? (mayCover ? [...steadyOver, ...steady.filter((d) => !steadyOver.includes(d))] : [])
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
    // (R76: the form that shows the most of the deck, its grid first: 800×300's result, on the right seat's place)
    for (const form of only ? [] : kit.forms) {
        const one = largest(bounds, allD, form.w, form.h) ?? (mayCover ? largest(area, restD, form.w, form.h) : null);
        if (one) return placed({ goal: { x: one.x0, y: one.y0, w: 0, h: 0 }, strip: null, deck: { x: one.x0, y: one.y0, w: form.w, h: form.h } });
    }
    const exitRoom = largest(bounds, allD, EXIT.w, EXIT.h) ?? (mayCover ? largest(area, restD, EXIT.w, EXIT.h) : null);
    if (exitRoom) {
        const deck = formIn(exitRoom);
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
        const shows = (rooms: LessonRooms) => deckForm(rooms.deck, kit).counter;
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
            // (beside a decided deck, Task 11.7c: the goal at its least too, the deck where it is, where this group may have it:
            // free, or on the seat's place with `cover`)
            if (only && (rules === 'deck' || !(cover ? steady.length || steadyOver.length : steady.length))) continue;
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
     * Within a group: a seat left free, a whole deck, the second row (R15's 2–4); then a deck that shows its grid (R69,
     * R76), the goal off the seat's fan (R68), the deck's form that shows the most of it (R15's 5: deckKit's order, not its
     * area, 10f's M4), and of two alike the wider goal.
     */
    function rank(rooms: LessonRooms, rows: number): number {
        return (rooms.covers === null ? 8 : 0) + (whole(rooms.deck, DECK) ? 4 : 0) + (rows >= ROWS ? 2 : 0)
            + (deckForm(rooms.deck, kit).grid ? 1 : 0) + (offFans && !meets(boxOf(rooms.goal), fan) ? 0.5 : 0)
            + (kit.forms.length - kit.forms.findIndex((form) => rooms.deck.w >= form.w && rooms.deck.h >= form.h)) / (4 * (kit.forms.length + 1))
            // (of two that show the deck alike, the wider goal: its title reads whole the more, R74)
            + Math.min(rooms.goal.w, GOAL.maxW) / (100 * GOAL.maxW);
    }

    /**
     * Of the seat's place's goal rooms, the one off its fan (`clear`) where it holds the goal block as tall as the one over
     * it (`over`: the same density and strip, cut's cap) and as wide, up to a short goal's sub-line (SUB_W, R56); else
     * `over` (R68: the backing is the fallback). Beside the deck (R75) the fan-free band at title density on one line comes
     * before a backed spot: `clear` as wide as hand 1's widest title needs at its density (GOAL_NEEDS), or as `over`, is
     * enough.
     */
    function offFan(clear: Box | null, over: Box | null, rows: number): Box | null {
        if (!offFans) return over ?? clear;
        if (!clear || !over) return clear ?? over;
        const most = goalTall.most + (upright ? stripHeight(rows) : 0);
        const tall = (room: Box) => Math.min(room.y1 - room.y0, most);
        const wide = (room: Box) => Math.min(room.x1 - room.x0, SUB_W);
        const line = rules !== 'deck' && clear.x1 - clear.x0 >= Math.min(over.x1 - over.x0, needs(tall(clear) - (upright ? stripHeight(rows) : 0)));
        return (line || tall(clear) >= tall(over)) && wide(clear) >= wide(over) ? clear : over;
    }

    /**
     * How wide a goal `h` tall needs to be for hand 1's widest title on one line at its density (GOAL_NEEDS, R74; a roomy
     * one's title alone, as compact's, since it never wraps now).
     */
    function needs(h: number): number {
        return GOAL_NEEDS[goalDensity(h, scale)] * (scale === 'desktop' ? 1.4 : 1) || GOAL_NEEDS.compact;
    }

    /**
     * The goal and its strip at their least (`goalW` or the room's width, at most 420; the goal's least height and the
     * rows) in each goal room, as near the trick or as near a room's edge as it goes, each with the deck where the most of
     * it shows, never less than Exit needs.
     */
    function leastGoals(rows: number, cover: boolean, goalW: number): LessonRooms[] {
        const tall = goalTall.least + stripHeight(rows);
        // each tier's largest room, and the next largest beside it (812×375's end sheet: the felt over it as well as the
        // column beside it, where the deck's tray no longer fits)
        const twoIn = (within: Box, boxes: Box[]) => {
            const one = largest(within, boxes, goalW, tall);
            return one ? [one, largest(within, [...boxes, one], goalW, tall)] : [];
        };
        // (beside a decided deck, off it)
        const fixed = only && offered ? [boxOf(offered)] : [];
        const rooms = [...tiers.flatMap((within) => twoIn(within, [...all, ...fixed])), ...(cover ? [largest(area, [...rest, fan, ...fixed], goalW, tall), largest(area, [...rest, ...fixed], goalW, tall)] : [])]
            .filter((room): room is Box => room !== null);
        const out: LessonRooms[] = [];
        const seenGoals = new Set<string>();
        for (const room of rooms) {
            // (sideways beside a decided deck, as tall as the room lets it first, up to its most: a narrow goal's title on two
            // rows at callout, R74, 667×323 in play; upright the strip under it keeps the rest)
            const heights = new Set([rules === 'deck' || upright ? goalTall.least : clamp(room.y1 - room.y0, goalTall.least, goalTall.most), goalTall.least]);
            for (const [w, h] of [Math.min(room.x1 - room.x0, GOAL.maxW), goalW].flatMap((w) => [...heights].map((h) => [w, h]))) {
                const high = h + stripHeight(rows);
                for (const x of [clamp(centre.x - w / 2, room.x0, room.x1 - w), room.x0, room.x1 - w]) {
                    for (const y of [clamp(centre.y - high / 2, room.y0, room.y1 - high), room.y0, room.y1 - high]) {
                        if (seenGoals.has(`${x},${y},${w},${h}`)) continue;
                        seenGoals.add(`${x},${y},${w},${h}`);
                        const goal: Rect = { x, y, w, h };
                        const strip: Rect | null = rows > 0 ? { x, y: y + h, w, h: stripHeight(rows) } : null;
                        const taken = [boxOf(goal), ...(strip ? [boxOf(strip)] : [])];
                        // the deck in the form that shows the most of it (deckKit, R76), free before on the seat's place; beside a
                        // decided deck, that one where the goal and its strip leave it
                        const kept = only && offered && !taken.some((one) => meets(one, boxOf(offered))) ? offered : null;
                        const deck = only ? kept : mostShown([{ within: bounds, boxes: allD }, ...(cover ? [{ within: area, boxes: restD }] : [])], taken);
                        if (deck) out.push(placed({ goal, strip, deck }));
                    }
                }
            }
        }
        return out;
    }

    /**
     * The deck's room in the form that shows the most of it (deckKit's order), off `taken`: the first form any of `places`
     * holds, the earlier place where two hold the same form. Each place tries only the forms before the best one found so
     * far (final review I1: the same room as trying them all, without the rest of `largest`'s searches, about six of seven
     * on a phone held sideways as the declaration moment's bubbles come).
     */
    function mostShown(places: { within: Box; boxes: Box[] }[], taken: Box[]): Rect | undefined {
        let best: { i: number; deck: Rect } | null = null;
        for (const { within, boxes } of places) {
            for (let i = 0; i < (best?.i ?? kit.forms.length); i++) {
                const form = kit.forms[i];
                const one = largest(within, [...boxes, ...taken], form.w, form.h);
                if (one) {
                    best = { i, deck: { x: one.x0, y: one.y0, w: form.w, h: form.h } };
                    break;
                }
            }
        }
        return best?.deck;
    }

    /**
     * The goal and, upright, its strip of `rows` bubble rows right under it, cut from `room`: as tall as a goal line needs
     * at most, centred over the trick where the room lets them, else as near it as it lets them; in the band over the
     * sheet (aboveSheet), at its bottom.
     */
    function cut(room: Box, rows: number): { goal: Rect; strip: Rect | null } {
        const stripH = upright ? stripHeight(rows) : 0;
        const w = Math.min(room.x1 - room.x0, GOAL.maxW);
        const h = Math.min(room.y1 - room.y0, goalTall.most + stripH);
        const x = clamp(centre.x - w / 2, room.x0, room.x1 - w);
        const y = aboveSheet && Math.abs(room.y1 - aboveSheet.y1) < 0.01 ? room.y1 - h : clamp(centre.y - h / 2, room.y0, room.y1 - h);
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
        // (only: the planned deck alone)
        const low = only ? [] : deckSpots(layout, bounds, allD, corners, kit.forms[kit.forms.length - 3]);
        // (the row form: deckKit's third from last)
        for (const deck of [...freeDecks, ...low]) {
            const room = tiers.reduce<Box | null>((one, within) => one ?? largest(within, [...all, boxOf(deck)], SUB_W, goalTall.least), null);
            if (!room) continue;
            const rooms = placed({ goal: cut(room, 0).goal, strip: null, deck });
            if (rooms.covers === found.covers && rank(rooms) >= rank(found)) return rooms;
        }
        return found;
    }

    /** The deck's form that shows the most of it (deckKit) in `room`, at its top-left corner: Exit alone at the least. */
    function formIn(room: Box): Rect {
        const form = kit.forms.find((one) => room.x1 - room.x0 >= one.w && room.y1 - room.y0 >= one.h) ?? EXIT;
        return { x: room.x0, y: room.y0, w: form.w, h: form.h };
    }

    /** The rooms, and the seat any of them meets. */
    function placed(rooms: Omit<LessonRooms, 'covers'>): LessonRooms {
        const boxes = [rooms.goal, rooms.strip, rooms.deck].filter((one): one is Rect => one !== null).map(boxOf);
        const covers = all.some((b) => b.of === seat && boxes.some((one) => meets(one, b))) ? seat : null;
        return { ...rooms, covers };
    }
}
