import { CLEAR, EDGE, largest, obstacles, type Box, type CoachAt } from './coachSpot';
import { boundsOf, trickCentre, trickSlots, type Layout, type Rect } from './model/cardTargets';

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
type Corner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

const boxOf = (r: Rect): Box => ({ x0: r.x, x1: r.x + r.w, y0: r.y, y1: r.y + r.h });
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(n, hi));
const meets = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const inside = (room: Box, bounds: Box) => room.x0 >= bounds.x0 && room.x1 <= bounds.x1 && room.y0 >= bounds.y0 && room.y1 <= bounds.y1;
/** A room keeps 6 px from every box (coachSpot's CLEAR). */
const free = (room: Box, boxes: Box[]) => !boxes.some((b) => meets(room, { x0: b.x0 - CLEAR, x1: b.x1 + CLEAR, y0: b.y0 - CLEAR, y1: b.y1 + CLEAR }));
/** A deck's room at a free room's top-left corner, at most the deck's size. */
const deckAt = (room: Box): Rect => ({ x: room.x0, y: room.y0, w: Math.min(room.x1 - room.x0, DECK.w), h: Math.min(room.y1 - room.y0, DECK.h) });
/** How much of the deck a room shows. */
const shown = (room: Rect) => room.w * room.h;

/**
 * The deck's room in a corner of `bounds`, as near that corner as it can be while it keeps 6 px from every box, and in
 * that corner's quarter of the board (its middle on the corner's side of the board's middle). Null where none is.
 */
function cornerRoom(layout: Layout, bounds: Box, boxes: Box[], corner: Corner): Rect | null {
    const left = corner.endsWith('left');
    const top = corner.startsWith('top');
    const cornerX = left ? bounds.x0 : bounds.x1 - DECK.w;
    const cornerY = top ? bounds.y0 : bounds.y1 - DECK.h;
    // where its edges can be: at the corner, or 6 px past a box
    const xs = [cornerX, ...boxes.map((b) => (left ? b.x1 + CLEAR : b.x0 - CLEAR - DECK.w))];
    const ys = [cornerY, ...boxes.map((b) => (top ? b.y1 + CLEAR : b.y0 - CLEAR - DECK.h))];
    let best: Rect | null = null;
    let distance = Infinity;
    for (const x of xs) {
        for (const y of ys) {
            const room: Rect = { x, y, w: DECK.w, h: DECK.h };
            const box = boxOf(room);
            if (!inside(box, bounds) || left !== x + DECK.w / 2 < layout.board.w / 2 || top !== y + DECK.h / 2 < layout.board.h / 2) continue;
            if (!free(box, boxes)) continue;
            const d = Math.abs(x - cornerX) + Math.abs(y - cornerY);
            if (best === null || d < distance || (d === distance && (y < best.y || (y === best.y && x < best.x)))) {
                best = room;
                distance = d;
            }
        }
    }
    return best;
}

/**
 * Where Škola bele's hand 1 draws (spec §7.3): the goal line's room, upright the lesson strip for bubbles under it, and the
 * deck's room with Exit, from the layout and `at` alone, so nothing moves during play. Each keeps 6 px from coachSpot's
 * obstacles (board-fit G1, G2) and from the others.
 * - The deck first, in a corner free at every moment of `at`: top-left, top-right, then bottom-left above my hand and
 *   bottom-right beside it; where no corner is, the biggest free room's corner. While someone else bids it stays where my
 *   bid turn has it, so it doesn't move when my bid panel comes and goes; at the result where play had it, if that's a
 *   top corner. Where a deck's room leaves the goal none, the next one.
 * - Then the goal: the largest free room of at least 200 × 44 (upright with the strip's two bubble rows of 40 under it),
 *   beside the deck, preferring the band between my partner's column and the trick's slots, under the trick's middle
 *   first, then in play a room over the trick's slots (§5.7). As wide as coachSpot's panel at most and no taller than a
 *   goal line needs; centred over the trick where the room lets it, else as near it as the room lets it.
 * - Where none fits, coachSpot's fallback (Rulings 87/89/92), with `covers` set: in play upright my partner's place,
 *   sideways the right seat's, also while bidding. Upright the strip gives up a bubble row before the lesson takes a seat,
 *   then the other (no strip). Where the goal and the deck can't both have their least room (the smallest windows), the
 *   goal and its strip come first, at their least, and the deck takes the room that shows the most of it.
 * - `result`: the hand's result with its sheet docked (`sheet`, board coordinates, measured once docked; without it the
 *   rooms only keep off the board). The trick is swept and the declared cards are gone by then (Seats: until the first
 *   trick is down), so the rooms keep off what the board shows while bidding, and off the sheet; the deck, full by then,
 *   in a top corner.
 */
export function coachRooms(layout: Layout, at: LessonAt, sheet?: Rect): LessonRooms {
    const { w: W, h: H } = layout.board;
    const bounds: Box = { x0: EDGE, x1: W - EDGE, y0: 0, y1: H - EDGE };
    const result = at === 'result';
    const all = result ? [...obstacles(layout, 'bidding'), ...(sheet ? [boxOf(sheet)] : [])] : obstacles(layout, at);
    const seat: Seat = layout.kind === 'landscape' ? 'right' : 'partner';
    const rest = all.filter((b) => b.of !== seat);
    // sideways from the right seat's top (its fan's), as coachSpot's
    const area = seat === 'right' ? { ...bounds, y0: Math.min(...all.filter((b) => b.of === 'right').map((b) => b.y0)) } : bounds;
    // a seat may be covered in play (Ruling 87) and at its result, and sideways while bidding too (Ruling 89)
    const mayCover = at === 'play' || result || layout.kind === 'landscape';
    const covering = mayCover ? [false, true] : [false];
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

    // the deck's rooms, best first: where it stays, the corners and the biggest room's corner free, then over the seat
    const corners: Corner[] = result ? ['top-left', 'top-right'] : ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
    const atTop = (room: Rect) => !result || room.y + room.h / 2 < H / 2;
    const deckRooms = (within: Box, boxes: Box[]): Rect[] => {
        const biggest = largest(within, boxes, DECK.w, DECK.h);
        return [...corners.map((corner) => cornerRoom(layout, within, boxes, corner)), biggest && deckAt(biggest)]
            .filter((room): room is Rect => room !== null && atTop(room));
    };
    const stays = at === 'bidding' ? coachRooms(layout, 'myBid').deck : result ? coachRooms(layout, 'play').deck : null;
    const steady = stays && stays.w >= DECK.w && stays.h >= DECK.h && inside(boxOf(stays), bounds) && free(boxOf(stays), all) && atTop(stays) ? [stays] : [];
    const freeDecks = [...steady, ...deckRooms(bounds, all)];
    const coverDecks = mayCover ? deckRooms(area, rest) : [];

    // the goal's room with `rows` bubble rows under it, off `taken`
    const goalRoom = (taken: Box[], rows: number, cover: boolean): Box | null => {
        const tall = GOAL.h + rows * ROW;
        const boxes = [...all, ...taken];
        return [under, band, above, bounds].reduce<Box | null>((found, within) => found ?? (within && largest(within, boxes, GOAL.w, tall)), null)
            ?? (cover ? largest(area, [...rest, ...taken], GOAL.w, tall) : null);
    };

    const tried = upright ? [ROWS, 1, 0] : [0];
    for (const rows of tried) {
        for (const cover of covering) {
            for (const deck of cover ? [...freeDecks, ...coverDecks] : freeDecks) {
                const room = goalRoom([boxOf(deck)], rows, cover);
                if (room) return rooms(room, rows, deck, false);
            }
        }
    }
    // the goal and the deck can't both have their least room: the goal and its strip first, at their least, as near the
    // trick as the room lets them, and the deck where the most of it shows
    for (const rows of tried) {
        for (const cover of covering) {
            const room = goalRoom([], rows, cover);
            if (!room) continue;
            const { goal, strip } = cut(room, rows, true);
            const taken = [boxOf(goal), ...(strip ? [boxOf(strip)] : [])];
            const spots = [{ within: bounds, boxes: all }, ...(mayCover ? [{ within: area, boxes: rest }] : [])]
                .flatMap(({ within, boxes }) => [[DECK.w, 1], [1, DECK.h], [1, 1]].map(([w, h]) => largest(within, [...boxes, ...taken], w, h)))
                .filter((one): one is Box => one !== null)
                .map(deckAt);
            const deck = spots.reduce<Rect | null>((best, one) => (best === null || shown(one) > shown(best) ? one : best), null);
            if (deck) return rooms(room, rows, deck, true);
        }
    }
    // a window too small for the table (board-fit §7's known misses): under the HUD, whatever it meets
    const top = layout.hud + CLEAR;
    return rooms({ x0: EDGE, x1: W - EDGE, y0: top, y1: top + GOAL.h }, 0, { x: EDGE, y: top + GOAL.h + CLEAR, w: DECK.w, h: DECK.h }, true);

    /**
     * The goal and, upright, its strip of `rows` bubble rows right under it, cut from `room`: at their least, or as tall as
     * a goal line needs; centred over the trick where the room lets them, else as near it as it lets them.
     */
    function cut(room: Box, rows: number, least: boolean): { goal: Rect; strip: Rect | null } {
        const stripH = upright ? rows * ROW : 0;
        const w = Math.min(room.x1 - room.x0, GOAL.maxW);
        const h = least ? GOAL.h + stripH : Math.min(room.y1 - room.y0, GOAL.maxH + stripH);
        const x = clamp(centre.x - w / 2, room.x0, room.x1 - w);
        const y = clamp(centre.y - h / 2, room.y0, room.y1 - h);
        return { goal: { x, y, w, h: h - stripH }, strip: stripH > 0 ? { x, y: y + (h - stripH), w, h: stripH } : null };
    }

    /** The rooms, and the seat any of them meets. */
    function rooms(room: Box, rows: number, deck: Rect, least: boolean): LessonRooms {
        const { goal, strip } = cut(room, rows, least);
        const placed = [goal, strip, deck].filter((one): one is Rect => one !== null).map(boxOf);
        const covers = all.some((b) => b.of === seat && placed.some((one) => meets(one, b))) ? seat : null;
        return { goal, strip, deck, covers };
    }
}
