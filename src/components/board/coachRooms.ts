import { CLEAR, EDGE, largest, obstacles, type Box, type CoachAt } from './coachSpot';
import { boundsOf, pilePlaces, trickCentre, trickSlots, type Layout, type Rect } from './model/cardTargets';

/** Where the board is for the lesson: coachSpot's three moments, and the hand's result with its sheet docked (spec §7.3). */
export type LessonAt = CoachAt | 'result';

/** Where Škola bele's hand 1 draws on the board (spec §7.3). */
export interface LessonRooms {
    /** Board coordinates. The goal line's room: ≥ 200 × 44, centred over the trick where it can be. */
    goal: Rect;
    /** Upright phones, and whenever bubbles can't anchor at seats: up to two bubbles under the goal. Else null. */
    strip: Rect | null;
    /** ≥ 110 × 72: the compact deck and Exit beside it, in a corner free at every moment of `at`. */
    deck: Rect;
    /** The seat the lesson takes where no room fits (Rulings 87/89/92 fallback), else null. */
    covers: 'partner' | 'right' | null;
}

/**
 * The goal line (§5.7): at least its pixel title line and its sub-line, 200 wide (spec §7.3). It grows no wider than
 * coachSpot's panel, nor taller than a title of two lines (2 × 29.4), a sub-line of two (2 × 18.2) and "Zašto?" (24).
 */
const GOAL = { w: 200, h: 44, maxW: 420, maxH: 120 };
/** The compact deck (9 × 12 slots, gap 2: about 86 × 54 and its counter) with the quiet Exit beside or under it (§5.8). */
const DECK = { w: 110, h: 72 };
/** A bubble in the lesson strip (§5.6): its speaker's caption over one footnote line. The strip holds two at most. */
const ROW = 40;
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
type Corner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

const boxOf = (r: Rect): Box => ({ x0: r.x, x1: r.x + r.w, y0: r.y, y1: r.y + r.h });
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(n, hi));
const meets = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const inside = (room: Box, bounds: Box) => room.x0 >= bounds.x0 && room.x1 <= bounds.x1 && room.y0 >= bounds.y0 && room.y1 <= bounds.y1;
/** A room keeps 6 px from every box (coachSpot's CLEAR). */
const free = (room: Box, boxes: Box[]) => !boxes.some((b) => meets(room, { x0: b.x0 - CLEAR, x1: b.x1 + CLEAR, y0: b.y0 - CLEAR, y1: b.y1 + CLEAR }));
/** A deck's room at a free room's top-left corner, at most the deck's size. */
const deckAt = (room: Box): Rect => ({ x: room.x0, y: room.y0, w: Math.min(room.x1 - room.x0, DECK.w), h: Math.min(room.y1 - room.y0, DECK.h) });
const whole = (deck: Rect) => deck.w >= DECK.w && deck.h >= DECK.h;

/**
 * Every free room of the deck's size in `within` that keeps 6 px from every box, with its edges at `within`'s or 6 px
 * past a box's, and its middle in one of `corners`' quarters of the board: by those corners in order, then the nearer
 * the board's corner first (then the higher, then the further left).
 */
function deckSpots(layout: Layout, within: Box, boxes: Box[], corners: Corner[]): Rect[] {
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
 * coachSpot's obstacles (board-fit G1, G2), from the piles, which take taps (pileBoxes, Ruling R22; coachSpot leaves them
 * out for hand 2's panel), and from the others.
 * - **The deck** is a free room of its size with its middle in a corner's quarter of the board (the middle lines count
 *   with the right and the bottom): top-left, top-right, then bottom-left above my hand and bottom-right beside it, the
 *   nearer the corner the better, every such room a candidate. While someone else bids it stays where my
 *   bid turn has it, so it doesn't move when my bid panel comes and goes; at the result where play had it, if that's a
 *   top corner.
 * - **The goal** takes the largest free room of at least 200 × 44 (upright with the strip's two bubble rows of 40 under
 *   it) beside the deck, preferring the band between my partner's column and the trick's slots, under the trick's middle
 *   first, then in play a room over the trick's slots (§5.7). It is as wide as coachSpot's panel at most and no taller
 *   than a goal line needs, centred over the trick where the room lets it, else as near it as the room lets it.
 * - **Where not everything fits** (Ruling R15), the arrangements are compared in this order, the first difference
 *   deciding: (1) upright, at least one bubble row in the strip; (2) the lesson takes no seat (`covers` null); (3) the
 *   deck at its full 110 × 72; (4) the strip's second row; (5) the larger deck. A seat is the spec's fallback (Rulings
 *   87/89/92): upright my partner's place, in play and at the result only (never while bidding, Ruling 89); sideways the
 *   right seat's place, from its fan's top. Where the deck can't be whole, the goal and its strip take their least room
 *   and the deck the room that shows the most of it.
 * - **`result`** (Ruling R16) is the hand's result with its sheet docked (`sheet`, board coordinates, measured once
 *   docked; without it the rooms only keep off the board). The trick is swept and the declared cards are gone by then
 *   (Seats: until the first trick is down), so the rooms keep off what the board shows while bidding, and off the sheet.
 *   The deck, full by then, sits in a top corner. The same order decides.
 */
export function coachRooms(layout: Layout, at: LessonAt, sheet?: Rect): LessonRooms {
    const { w: W, h: H } = layout.board;
    const bounds: Box = { x0: EDGE, x1: W - EDGE, y0: 0, y1: H - EDGE };
    const result = at === 'result';
    // coachSpot's obstacles (hand 2's panel keeps them as they are), and the piles, which take taps (Ruling R22)
    const all = [...(result ? [...obstacles(layout, 'bidding'), ...(sheet ? [boxOf(sheet)] : [])] : obstacles(layout, at)), ...pileBoxes(layout)];
    const seat: Seat = layout.kind === 'landscape' ? 'right' : 'partner';
    const rest = all.filter((b) => b.of !== seat);
    // sideways from the right seat's top (its fan's), as coachSpot's
    const area = seat === 'right' ? { ...bounds, y0: Math.min(...all.filter((b) => b.of === 'right').map((b) => b.y0)) } : bounds;
    // a seat may be covered in play (Ruling 87) and at its result (R16), and sideways while bidding too (Ruling 89)
    const mayCover = at === 'play' || result || layout.kind === 'landscape';
    const upright = layout.kind === 'portrait';
    const centre = trickCentre(layout);

    // the band between my partner's column and the trick's slots (where the trick goes while bidding), across the board,
    // and its part under the trick's middle
    const partnerBottom = Math.max(...all.filter((b) => b.of === 'partner').map((b) => b.y1));
    const trickTop = boundsOf({ ...trickSlots(layout).partner, rotate: 4.8 }).y0;
    const band: Box | null = trickTop > partnerBottom ? { ...bounds, y0: partnerBottom, y1: trickTop } : null;
    const under: Box | null = band && { ...band, x0: Math.max(band.x0, centre.x - GOAL.maxW / 2), x1: Math.min(band.x1, centre.x + GOAL.maxW / 2) };
    // in play over the trick's slots (§5.7); while bidding and at the result the trick's place is free and the goal may take it
    const above: Box | null = at === 'play' ? { ...bounds, y1: trickTop } : null;
    const tiers = [under, band, above, bounds].filter((tier): tier is Box => tier !== null);

    // the deck's whole rooms, best first: where it stays, then free in the corners' quarters, then over the seat
    const corners: Corner[] = result ? ['top-left', 'top-right'] : ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
    const atTop = (room: Rect) => !result || room.y + room.h / 2 < H / 2;
    const stays = at === 'bidding' ? coachRooms(layout, 'myBid').deck : result ? coachRooms(layout, 'play').deck : null;
    const steady = stays && whole(stays) && inside(boxOf(stays), bounds) && free(boxOf(stays), all) && atTop(stays) ? [stays] : [];
    const freeDecks = [...steady, ...deckSpots(layout, bounds, all, corners)];
    const seen = new Set(freeDecks.map((d) => `${d.x},${d.y}`));
    const coverDecks = mayCover ? [...freeDecks, ...deckSpots(layout, area, rest, corners).filter((d) => !seen.has(`${d.x},${d.y}`))] : [];

    // the goal's room with `rows` bubble rows under it, off `taken`; over the seat's place only with `cover`. Where no free
    // room holds it with nothing taken, none does with something taken: only the seat's place is searched then
    const freeAtAll = new Map<number, boolean>();
    const goalRoom = (taken: Box[], rows: number, cover: boolean): Box | null => {
        const tall = GOAL.h + rows * ROW;
        if (!freeAtAll.has(rows)) freeAtAll.set(rows, largest(bounds, all, GOAL.w, tall) !== null);
        const boxes = [...all, ...taken];
        return (freeAtAll.get(rows) ? tiers.reduce<Box | null>((found, within) => found ?? largest(within, boxes, GOAL.w, tall), null) : null)
            ?? (cover ? largest(area, [...rest, ...taken], GOAL.w, tall) : null);
    };

    // R15: by rows (upright: a strip row, then none), then free before over the seat; within each, a whole deck by the
    // deck's order with the most rows first, else the goal at its least and the deck the most of it shows
    const groups: { rows: number[]; cover: boolean }[] = (upright ? [[ROWS, 1], [0]] : [[0]])
        .flatMap((rows) => (mayCover ? [false, true] : [false]).map((cover) => ({ rows, cover })));
    for (const { rows: tried, cover } of groups) {
        for (const rows of tried) {
            if (!goalRoom([], rows, cover)) continue;
            for (const deck of cover ? coverDecks : freeDecks) {
                const room = goalRoom([boxOf(deck)], rows, cover);
                if (room) return placed({ ...cut(room, rows), deck });
            }
        }
        let best: { rooms: LessonRooms; rows: number } | null = null;
        for (const rows of tried) {
            for (const rooms of leastGoals(rows, cover)) {
                if (best === null || rank(rooms, rows) > rank(best.rooms, best.rows)) best = { rooms, rows };
            }
        }
        if (best) return best.rooms;
    }
    // a window too small for the table (board-fit §7's known misses): under the HUD, whatever it meets
    const top = layout.hud + CLEAR;
    return placed({ goal: { x: EDGE, y: top, w: W - 2 * EDGE, h: GOAL.h }, strip: null, deck: { x: EDGE, y: top + GOAL.h + CLEAR, w: DECK.w, h: DECK.h } });

    /** Within a group: a seat left free, a whole deck, the second row, then the larger deck (R15's 2–5). */
    function rank(rooms: LessonRooms, rows: number): number {
        return (rooms.covers === null ? 8 : 0) + (whole(rooms.deck) ? 4 : 0) + (rows >= ROWS ? 2 : 0) + (rooms.deck.w * rooms.deck.h) / (DECK.w * DECK.h + 1);
    }

    /**
     * The goal and its strip at their least (200 or the room's width, at most 420; 44 and the rows) in each goal room, as
     * near the trick or as near a room's edge as it goes, each with the deck where the most of it shows.
     */
    function leastGoals(rows: number, cover: boolean): LessonRooms[] {
        const tall = GOAL.h + rows * ROW;
        const rooms = [...tiers.map((within) => largest(within, all, GOAL.w, tall)), cover ? largest(area, rest, GOAL.w, tall) : null]
            .filter((room): room is Box => room !== null);
        const out: LessonRooms[] = [];
        const seenGoals = new Set<string>();
        for (const room of rooms) {
            for (const w of [Math.min(room.x1 - room.x0, GOAL.maxW), GOAL.w]) {
                for (const x of [clamp(centre.x - w / 2, room.x0, room.x1 - w), room.x0, room.x1 - w]) {
                    for (const y of [clamp(centre.y - tall / 2, room.y0, room.y1 - tall), room.y0, room.y1 - tall]) {
                        if (seenGoals.has(`${x},${y},${w}`)) continue;
                        seenGoals.add(`${x},${y},${w}`);
                        const goal: Rect = { x, y, w, h: GOAL.h };
                        const strip: Rect | null = rows > 0 ? { x, y: y + GOAL.h, w, h: rows * ROW } : null;
                        const taken = [boxOf(goal), ...(strip ? [boxOf(strip)] : [])];
                        const deck = [{ within: bounds, boxes: all }, ...(cover ? [{ within: area, boxes: rest }] : [])]
                            .flatMap(({ within, boxes }) => [[DECK.w, 1], [1, DECK.h], [1, 1]].map(([dw, dh]) => largest(within, [...boxes, ...taken], dw, dh)))
                            .filter((one): one is Box => one !== null)
                            .map(deckAt)
                            .filter(atTop)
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
        const stripH = upright ? rows * ROW : 0;
        const w = Math.min(room.x1 - room.x0, GOAL.maxW);
        const h = Math.min(room.y1 - room.y0, GOAL.maxH + stripH);
        const x = clamp(centre.x - w / 2, room.x0, room.x1 - w);
        const y = clamp(centre.y - h / 2, room.y0, room.y1 - h);
        return { goal: { x, y, w, h: h - stripH }, strip: stripH > 0 ? { x, y: y + (h - stripH), w, h: stripH } : null };
    }

    /** The rooms, and the seat any of them meets. */
    function placed(rooms: Omit<LessonRooms, 'covers'>): LessonRooms {
        const boxes = [rooms.goal, rooms.strip, rooms.deck].filter((one): one is Rect => one !== null).map(boxOf);
        const covers = all.some((b) => b.of === seat && boxes.some((one) => meets(one, b))) ? seat : null;
        return { ...rooms, covers };
    }
}
