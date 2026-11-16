import { describe, test, expect } from 'vitest'
import { coachRooms, pileBoxes, type LessonAt, type LessonRooms } from './coachRooms'
import { EDGE, largest, obstacles, type Box } from './coachSpot'
import { declaredStep, seatSpot } from './seatSpot'
import { layoutFor } from './model/fit'
import { pilePlaces, type Layout, type Rect, type Targets } from './model/cardTargets'
import type { SeatModel } from './model/boardModel'

// the redesign's checked windows (spec §7.3, §8): desktop, upright and sideways phones at the visual scenes' sizes,
// board-fit's tightest upright, sideways and short-desktop windows, its mid-size upright phones and 812×375 at @2
// (Task 4c) and f0's fit-check's sideways phones and short desktops, where the lesson met plates, declared cards and
// piles: 844×340, 851×329, 915×332, 1366×500 and 1280×600 at their DPRs
const SIZES: [number, number, number][] = [
    [1440, 900, 1], [375, 812, 3], [812, 375, 3], [375, 553, 2], [667, 323, 2], [1280, 480, 1.5], [390, 664, 3], [430, 739, 3], [812, 375, 2],
    [844, 340, 3], [851, 329, 2.75], [915, 332, 2.625], [1366, 500, 1.75], [1280, 600, 1.5],
]
const layouts = SIZES.map(([width, height, dpr]) => layoutFor({ width, height, dpr }))
const name = (layout: Layout) => `${layout.viewport.width}x${layout.viewport.height}@${layout.viewport.dpr}`
const layoutOf = (size: string) => layouts.find((layout) => name(layout) === size)!
const AT: LessonAt[] = ['play', 'bidding', 'myBid', 'result']

const boxOf = (r: Rect): Box => ({ x0: r.x, x1: r.x + r.w, y0: r.y, y1: r.y + r.h })
/** Two boxes share some area (touching edges don't count). */
const overlap = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1
const show = (b: Box) => `[${[b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0].map((n) => n.toFixed(1)).join(', ')}]${b.of ? ` of ${b.of}` : ''}`
const size = (r: Rect) => [r.w, r.h].map((n) => +n.toFixed(1))
/** The docked hand-result sheet, as the tests stand it in: over the board's bottom 40 %. */
const sheetOf = (layout: Layout): Rect => ({ x: 0, y: 0.6 * layout.board.h, w: layout.board.w, h: 0.4 * layout.board.h })
const roomsAt = (layout: Layout, at: LessonAt) => coachRooms(layout, at, at === 'result' ? sheetOf(layout) : undefined)
/**
 * Each pile as Piles.tsx draws it and takes taps, at every hand size (my pile drops as my hand shrinks): its box, 8 px
 * of tap target round it (Ruling R22).
 */
const piles = (layout: Layout): Box[] => Array.from({ length: 9 }, (_, n) => pilePlaces(layout, n, 'A')).flatMap((places) => (['A', 'B'] as const).map((team) => {
    const t = places[team]
    const w = t.width * t.scale
    const h = t.height * t.scale
    const left = t.left + (t.width - w) / 2
    const top = t.top + (t.height - h) / 2
    return { x0: left - 8, x1: left + w + 8, y0: top - 8, y1: top + h + 8 }
}))
/**
 * My partner's declared cards aside (seatSpot's `aside`: sideways, and on wide windows, where its row has no room for
 * them) as the busy column draws them (Seats): six, each `declaredStep` past the last within the aside's room, ending
 * where four would. seatBoxes models a common column's four; f0's busy-alice draws six, further from the fan (Task 4c).
 */
function busyAside(layout: Layout): Box[] {
    const spot = seatSpot({ position: 'partner', isMe: false } as SeatModel, {} as Targets, layout)
    if (!spot.aside) return []
    const { w, h } = layout.declared
    const x1 = spot.left - spot.aside.offset
    const y0 = spot.top + (spot.aside.drop ?? 0)
    return [{ x0: x1 - (w + 5 * declaredStep(w, 6, spot.aside.room)), x1, y0, y1: y0 + h, of: 'partner' }]
}
/**
 * What the rooms leave alone: coachSpot's obstacles, in play with my partner's busy declared cards aside; at the result
 * (the trick swept, the declared cards gone: Seats, "until the first trick is down") the seats, fans, hand and HUD as
 * while bidding, and the sheet; and the piles (R22).
 */
const blocking = (layout: Layout, at: LessonAt, sheet: Rect = sheetOf(layout)): Box[] => [
    ...(at === 'result' ? [...obstacles(layout, 'bidding'), boxOf(sheet)] : obstacles(layout, at)),
    ...(at === 'play' ? busyAside(layout) : []),
    ...piles(layout),
]
/**
 * Exit's 44-px hit area (R20) at the deck room's bottom right: up to 56 wide (its chip and the 12 px left of it), or 44
 * from the room's right where the room is narrower than the chip and its padding (Task 4c: the padding goes there),
 * from 38 over the room's bottom (its chip's 18 and 20 more) to 6 under it.
 */
const exitHit = (deck: Rect): Box => {
    const w = deck.w < 51 ? 44 : 56
    return { x0: deck.x + deck.w - w, x1: deck.x + deck.w, y0: deck.y + deck.h - 38, y1: deck.y + deck.h + 6 }
}
/** Exit's chip (38.8 × 18, "Izađi") and its hit area's 20 px over it: the least deck room that holds Exit tappably. */
const EXIT = { w: 38.8, h: 38 }
/**
 * The docked sheets as the dev board draws them (Task 4c, measured in Chromium; board coordinates): the hand result
 * (560 × 253.6) and the end sheet with its actions, at the bottom middle of the sideways phones f0's fit-check failed.
 */
const DOCKED: Record<string, { result: Rect; end: Rect }> = {
    '667x323@2': { result: { x: 53.5, y: 69.4, w: 560, h: 253.6 }, end: { x: 53.5, y: 32.3, w: 560, h: 290.7 } },
    '844x340@3': { result: { x: 142, y: 86.4, w: 560, h: 253.6 }, end: { x: 142, y: 34, w: 560, h: 306 } },
    '812x375@2': { result: { x: 126, y: 121.4, w: 560, h: 253.6 }, end: { x: 126, y: 65.8, w: 560, h: 309.2 } },
    '915x332@2.625': { result: { x: 177.5, y: 78.4, w: 560, h: 253.6 }, end: { x: 177.5, y: 33.2, w: 560, h: 298.8 } },
    '851x329@2.75': { result: { x: 145.5, y: 75.4, w: 560, h: 253.6 }, end: { x: 145.5, y: 32.9, w: 560, h: 296.1 } },
}
/**
 * What those sheets leave the lesson (Task 4c: pinned as measured, reported to the owner, not loosened): the goal's and
 * the deck's [x, y, w, h] to 0.1 px, and the seat taken. No room of 200 × 44 is left anywhere, free or on the right
 * seat's place (its column is 112–131.5 wide beside the sheet), so the goal takes what is left down to 110 (the R14
 * tier): its title gives way, "Zašto?" stays.
 * - 667×323: the sheet leaves a column 39.5 wide at the right edge and nothing else: no goal (0 × 0), and the deck room
 *   holds Exit alone, beside the sheet (R37).
 * - 844×340, 851×329 (R40, fix round 1): free, the goal fits beside the sheet only with a deck room of Exit alone (42.6
 *   wide); the deck must show at the result, and R34 lets the lesson take the right seat's place, so it does. Its
 *   column beside the sheet, [708, 130.6]–[836, 332] at 844×340 and [711.5, 127]–[843, 321] at 851×329 (the sheet's
 *   edge and 6, the right seat's top under my partner's row, the board's edges), holds both. At 844×340 the deck whole
 *   at its top right, on the seat's place, and the goal free under the right seat's column (71.1 tall: no whole deck
 *   fits there); at 851×329 the deck whole and free at the bottom right (where play has it: 81.4 tall there), and the
 *   goal over it on the seat's place.
 * - 812×375: at the hand result the goal 173.6 wide over the sheet, between the HUD's second line and my partner's fan,
 *   the deck whole beside the sheet at the bottom right; the end sheet, taller, leaves only that column (112): the goal
 *   and under it the deck, 54.4 tall (the counter and Exit).
 * - 915×332: the goal 163.5 wide at the top left, the deck whole beside the sheet at the bottom right.
 */
type Docked = { goal: number[]; deck: number[]; covers: LessonRooms['covers'] }
const DOCKED_ROOMS: Record<string, { result: Docked; end: Docked }> = {
    '667x323@2': {
        result: { goal: [619.5, 216.9, 0, 0], deck: [619.5, 216.9, 39.5, 72], covers: null },
        end: { goal: [619.5, 216.9, 0, 0], deck: [619.5, 216.9, 39.5, 72], covers: null },
    },
    '844x340@3': {
        result: { goal: [708, 260.9, 128, 71.1], deck: [726, 130.6, 110, 72], covers: 'right' },
        end: { goal: [708, 260.9, 128, 71.1], deck: [726, 130.6, 110, 72], covers: 'right' },
    },
    '812x375@2': {
        result: { goal: [182, 58, 173.6, 57.4], deck: [694, 295, 110, 72], covers: null },
        end: { goal: [692, 262.6, 112, 44], deck: [692, 312.6, 110, 54.4], covers: null },
    },
    '915x332@2.625': {
        result: { goal: [8, 58, 163.5, 62.6], deck: [797, 252, 110, 72], covers: null },
        end: { goal: [8, 58, 163.5, 62.6], deck: [797, 252, 110, 72], covers: null },
    },
    '851x329@2.75': {
        result: { goal: [711.5, 127, 131.5, 116], deck: [733, 249, 110, 72], covers: 'right' },
        end: { goal: [711.5, 127, 131.5, 116], deck: [733, 249, 110, 72], covers: 'right' },
    },
}
/** The rooms a lesson draws in, named. */
const placed = (rooms: LessonRooms): [string, Box][] =>
    ([['goal', rooms.goal], ['strip', rooms.strip], ['deck', rooms.deck]] as const)
        .filter((one): one is ['goal' | 'strip' | 'deck', Rect] => one[1] !== null)
        .map(([what, rect]) => [what, boxOf(rect)])

/** Everything a room meets: the board's edges, `boxes` (but the seat it is ruled to cover) and the other rooms. */
function meetings(layout: Layout, rooms: LessonRooms, boxes: Box[]): string[] {
    const met: string[] = []
    const { w: W, h: H } = layout.board
    const all = placed(rooms)
    all.forEach(([what, room], i) => {
        if (room.x0 < EDGE || room.x1 > W - EDGE || room.y0 < 0 || room.y1 > H - EDGE) met.push(`${name(layout)}: ${what} ${show(room)} off the board`)
        for (const box of boxes) {
            if (box.of !== undefined && box.of === rooms.covers) continue
            if (overlap(room, box)) met.push(`${name(layout)}: ${what} ${show(room)} meets ${show(box)}`)
        }
        for (const [other, box] of all.slice(i + 1)) if (overlap(room, box)) met.push(`${name(layout)}: ${what} meets ${other}`)
    })
    return met
}

/**
 * Where a size can't give the lesson all it asks for (Rulings R5, R16: pinned as measured, reported to the owner, not
 * loosened): the seat it takes (Rulings 87/89/92), and, where a room falls short of its minimum, the room it has
 * ([w, h], to 0.1 px; a strip of one bubble row, or none). R15 decides which falls short: (1) upright a strip row,
 * (2) no seat taken, (3) the deck whole, (4) the strip's second row, (5) the larger deck.
 */
const SHORT: Record<string, Partial<Record<LessonAt, { covers?: LessonRooms['covers']; deck?: [number, number]; strip?: [number, number] | null }>>> = {
    // on my bid turn the only room of 200 wide that holds the goal is the felt under my bid panel, 251.5 × 93.5 from 374.3
    // to the side seats' chips: the goal (53.5) and one bubble row; over the panel only 52 px (two rooms, not one strip)
    '375x812@3': { myBid: { strip: [251.5, 40] } },
    // sideways no free room of 200 × 44 in play or on my bid turn: my partner's row with its declared cards (worst case,
    // a second line) spans x 228–800 from 58 to 151.3, the HUD's second line x 8–176 to 102, the side seats' columns
    // start at 148.1 and my hand at 314.8, and the trick (in play) or my bid panel fills the middle.
    // The spec's fallback (Rulings 87/89): the goal in the right seat's place, in play [501.1, 157.3] 302.9 × 120 right
    // of the trick, on my bid turn [577, 148.1] 227 × 120 right of my bid panel; the deck free, bottom-right [694, 295].
    // While someone else bids and at the result none is taken: the goal [182, 83.6] over the left seat's column (at the
    // result 57.4 tall, over the deck [316.9, 147] between the side seats' columns, above the sheet).
    '812x375@3': { play: { covers: 'right' }, myBid: { covers: 'right' } },
    // the smallest upright window (board-fit's 375×553). In play no free room holds the goal, and with the piles kept
    // clear (R22) the opponents' pile, top-right, takes my partner's place's right end at its top (x 315.5 on), so no room
    // of 200 wide holds the goal and a bubble row at all: R15 (1) can't be met. My partner's place holds the goal (44)
    // under the pile, from 132.6, and over it the most of the deck: 110 × 68.6 (R15 (5)). While bidding no seat is taken (Ruling 89): the trick's place holds the goal and one row, the deck 78.7
    // between the side seats' plates; on my bid turn the felt under my bid panel holds the goal alone (57.2 tall: no
    // strip), the deck 78.7 between the side seats' chips. At the result the trick's place over the sheet holds the goal
    // and one row free, the deck as while bidding, at the top's middle between the side seats' plates (the corner quarters
    // hold less of it): R15 (2) before (3), over a whole deck beside a goal on my partner's place.
    '375x553@2': {
        play: { deck: [110, 68.6], strip: null },
        bidding: { deck: [78.7, 72], strip: [251.5, 40] },
        myBid: { deck: [78.7, 72], strip: null },
        result: { deck: [78.7, 72], strip: [251.5, 40] },
    },
    // the smallest sideways window: in play the right seat's place (230.4 × 115.3) holds the goal (44) and, under it, the
    // most of the deck: 110 × 65.3 (R15 (5): more than the 96 × 72 free beside my hand)
    '667x323@2': { play: { deck: [110, 65.3] } },
    // upright mid-size phones in play: no free room of 200 × 44 (the partner's column with its declared cards, the trick
    // and the side seats' columns). My partner's place holds the goal and one bubble row beside a whole deck; two rows fit
    // there only beside a smaller deck (R15 (3) before (4)).
    // On my bid turn: at 390×664 the felt under my bid panel is 76.8 tall, the goal alone (no seat while bidding, Ruling
    // 89), the deck 98 between the side seats' chips; at 430×739 it is 87.3 tall, the goal and one row, the deck 104.9
    // between the side seats' chips under it (R15 (1) before (3): a whole deck there leaves no row)
    // 390×664 in play with the piles kept clear (R22): the opponents' pile (x 318.7 to 387.4, down to 131.3) takes my
    // partner's place's right end at its top, so no room of 200 wide holds the goal and a bubble row: R15 (1) can't be
    // met. The goal (46.9) on my partner's place under the pile, from 137.3, a whole deck over it (R15 (3))
    '390x664@3': { play: { covers: 'partner', strip: null }, myBid: { deck: [98, 72], strip: null } },
    // 430×739 in play, the piles kept clear (R22): the goal and its row narrow to 218.7, left of the opponents' pile (x 358.7)
    '430x739@3': { play: { covers: 'partner', strip: [218.7, 40] }, myBid: { deck: [104.9, 72], strip: [306.5, 40] } },
    // R34 (Rulings 87/89/92): 844×340 and 851×329 sideways take the right seat's place at every moment, as 812×375@3 does in
    // play (as before Task 4c): my partner's row, the side seats' columns and the trick or my bid panel leave no free room
    // of 200 × 44 (the result here: the tests' sheet over the bottom 40 %)
    '844x340@3': { play: { covers: 'right' }, bidding: { covers: 'right' }, myBid: { covers: 'right' }, result: { covers: 'right' } },
    '851x329@2.75': { play: { covers: 'right' }, bidding: { covers: 'right' }, myBid: { covers: 'right' }, result: { covers: 'right' } },
    // R34 named 915×332 (the right seat) and 1280×600@1.5 (my partner in play) too: f0 counted bubbles over their own seat
    // and over the right seat's busy plate there; the rooms take no seat at either, at any moment
    '915x332@2.625': { play: { covers: null }, bidding: { covers: null }, myBid: { covers: null }, result: { covers: null } },
    '1280x600@1.5': { play: { covers: null }, bidding: { covers: null }, myBid: { covers: null }, result: { covers: null } },
}

describe('coachRooms: the lesson\'s goal line, bubble strip and deck on board-fit\'s layout (redesign spec §7.3)', () => {
    test.each(AT)('no room overlaps an obstacle (%s): goal, strip and deck stay inside the board, off coachSpot\'s obstacles (at the result off what the board shows then and the sheet) but the seat they are ruled to cover, and off each other', (at) => {
        const met: string[] = []
        for (const layout of layouts) met.push(...meetings(layout, roomsAt(layout, at), blocking(layout, at)))
        expect(met).toEqual([])
    })

    test('goal and deck meet their minimums: the goal ≥ 200 × 44, the deck ≥ 110 × 72', () => {
        const short: string[] = []
        for (const layout of layouts) {
            for (const at of AT) {
                const { goal, deck } = roomsAt(layout, at)
                if (goal.w < 200 || goal.h < 44) short.push(`${name(layout)} ${at}: goal ${size(goal).join(' × ')}`)
                const pinned = SHORT[name(layout)]?.[at]?.deck
                if (pinned) expect(size(deck), `${name(layout)} ${at} deck`).toEqual(pinned)
                else if (deck.w < 110 || deck.h < 72) short.push(`${name(layout)} ${at}: deck ${size(deck).join(' × ')}`)
            }
        }
        expect(short).toEqual([])
    })

    test('upright phones get a strip of two bubble rows (2 × 40) right under the goal, the goal\'s width; desktops and sideways phones don\'t', () => {
        for (const layout of layouts) {
            for (const at of AT) {
                const { goal, strip } = roomsAt(layout, at)
                const where = `${name(layout)} ${at}`
                if (layout.kind !== 'portrait') {
                    expect(strip, where).toBeNull()
                    continue
                }
                const pinned = SHORT[name(layout)]?.[at]
                if (pinned && 'strip' in pinned) {
                    expect(strip && size(strip), where).toEqual(pinned.strip)
                    if (strip === null) continue
                } else {
                    expect(strip, where).not.toBeNull()
                    expect(strip!.h, where).toBe(80)
                }
                expect([strip!.x, strip!.w, strip!.y], where).toEqual([goal.x, goal.w, goal.y + goal.h])
            }
        }
    })

    test('covers is null at 1440x900, 375x812 and 812x375 (the spec\'s goal: the lesson takes no seat there), at the result too', () => {
        for (const layout of layouts.filter((one) => ['1440x900@1', '375x812@3', '812x375@3', '812x375@2'].includes(name(one)))) {
            for (const at of AT) expect(roomsAt(layout, at).covers, `${name(layout)} ${at}`).toBe(SHORT[name(layout)]?.[at]?.covers ?? null)
        }
    })

    test('elsewhere it takes a seat only as the spec\'s fallback allows: upright my partner\'s, in play and at the result only; sideways the right seat\'s', () => {
        for (const layout of layouts) {
            for (const at of AT) {
                const { covers } = roomsAt(layout, at)
                const allowed = layout.kind === 'landscape' ? 'right' : layout.kind === 'portrait' && (at === 'play' || at === 'result') ? 'partner' : null
                const where = `${name(layout)} ${at}`
                expect([null, allowed], where).toContain(covers)
                const pinned = SHORT[name(layout)]?.[at]
                if (pinned && 'covers' in pinned) expect(covers, where).toBe(pinned.covers)
            }
        }
    })

    test('result keeps everything off the sheet: with the sheet over the bottom 40 %, the deck sits whole in a top corner', () => {
        for (const layout of layouts) {
            const { deck } = roomsAt(layout, 'result')
            // a top corner: its middle in the board's top-left or top-right quarter (the middle line counts with the right)
            expect(deck.y + deck.h / 2, `${name(layout)}: the deck in the board's top half`).toBeLessThan(layout.board.h / 2)
            const pinned = SHORT[name(layout)]?.result?.deck
            expect(size(deck), name(layout)).toEqual(pinned ?? [110, 72])
        }
    })

    describe('where not everything fits, R15 decides: (1) upright a strip row, (2) no seat taken, (3) the deck whole, (4) the second row, (5) the larger deck', () => {
        test.each(['430x739@3'])('%s in play: no free room holds the goal, so the strip (1) takes my partner\'s place (2); the deck stays whole (3) and the strip has one row (4)', (which) => {
            const layout = layoutOf(which)
            const { w: W, h: H } = layout.board
            // no free goal room at all, even with nothing else placed
            expect(largest({ x0: EDGE, x1: W - EDGE, y0: 0, y1: H - EDGE }, obstacles(layout, 'play'), 200, 44)).toBeNull()
            const { strip, deck, covers } = roomsAt(layout, 'play')
            expect(strip).not.toBeNull()
            expect(strip!.h).toBe(40)
            expect(covers).toBe('partner')
            expect([deck.w, deck.h]).toEqual([110, 72])
        })

        test.each(['390x664@3', '375x553@2'])('%s in play, the piles kept clear (R22): no room of 200 wide holds the goal and a row even on my partner\'s place, so (1) goes; the goal takes my partner\'s place (2 can\'t be met either)', (which) => {
            const layout = layoutOf(which)
            const { w: W, h: H } = layout.board
            const bounds = { x0: EDGE, x1: W - EDGE, y0: 0, y1: H - EDGE }
            const kept = [...obstacles(layout, 'play'), ...pileBoxes(layout)]
            expect(largest(bounds, kept, 200, 44)).toBeNull()
            expect(largest(bounds, kept.filter((b) => b.of !== 'partner'), 200, 84)).toBeNull()
            const { strip, covers } = roomsAt(layout, 'play')
            expect(strip).toBeNull()
            expect(covers).toBe('partner')
        })

        test('375x553 at the result: the goal and one row free over the sheet (2) rather than on my partner\'s place beside a whole deck (3)', () => {
            const rooms = roomsAt(layoutOf('375x553@2'), 'result')
            expect(rooms.covers).toBeNull()
            expect(rooms.strip?.h).toBe(40)
            expect(rooms.deck.w).toBeLessThan(110)
        })

        test('430x739 on my bid turn: a strip row (1) rather than a whole deck (3)', () => {
            const rooms = roomsAt(layoutOf('430x739@3'), 'myBid')
            expect(rooms.strip?.h).toBe(40)
            expect(rooms.covers).toBeNull()
            expect(rooms.deck.w).toBeLessThan(110)
        })

        test('812x375 at the result takes no seat (2): the deck between the side seats\' columns, the goal over the left seat\'s', () => {
            for (const which of ['812x375@3', '812x375@2']) {
                const rooms = roomsAt(layoutOf(which), 'result')
                expect(rooms.covers, which).toBeNull()
                expect([rooms.deck.x, rooms.deck.y, rooms.deck.w, rooms.deck.h].map((n) => +n.toFixed(1)), which).toEqual([316.9, 147, 110, 72])
            }
        })
    })

    test.each(['360x640@2', '399x700@2'])('no lesson room, nor Exit\'s hit area, meets a pile (R22): %s, at every moment', (which) => {
        const [width, height, dpr] = which.split(/[x@]/).map(Number)
        const layout = layoutFor({ width, height, dpr })
        const met: string[] = []
        for (const at of AT) {
            const rooms = roomsAt(layout, at)
            const { deck } = rooms
            // Exit's 44-px hit area (R20): the deck room's bottom right, up to 56 wide (its chip, the 12 px left of it), from 20
            // over the chip's 18 down to 6 under the room
            const exit: Box = { x0: deck.x + deck.w - 56, x1: deck.x + deck.w, y0: deck.y + deck.h - 38, y1: deck.y + deck.h + 6 }
            for (const [what, box] of [...placed(rooms), ['exit', exit] as [string, Box]]) {
                for (const pile of piles(layout)) if (overlap(box, pile)) met.push(`${at}: ${what} ${show(box)} meets the pile at ${show(pile)}`)
            }
        }
        expect(met).toEqual([])
    })

    test.each(['915x332@2.625', '1280x480@1.5', '1366x500@1.75'])('in play no room meets my partner\'s six declared cards aside, as the busy column draws them (f0: the goal over them at %s)', (which) => {
        const layout = layoutOf(which)
        const [aside] = busyAside(layout)
        expect(aside, 'my partner\'s cards go aside here').toBeDefined()
        const rooms = roomsAt(layout, 'play')
        for (const [what, room] of placed(rooms)) expect(overlap(room, aside), `${what} ${show(room)} meets ${show(aside)}`).toBe(false)
    })

    test.each(Object.keys(DOCKED))('at the result with the sheets docked as the dev board draws them (%s), every room and Exit\'s hit area keep off the sheet, every plate, chip and declared card, the piles and the HUD; the deck room holds Exit', (which) => {
        const [width, height, dpr] = which.split(/[x@]/).map(Number)
        const layout = layoutFor({ width, height, dpr })
        for (const docked of ['result', 'end'] as const) {
            const sheet = DOCKED[which][docked]
            const rooms = coachRooms(layout, 'result', sheet)
            const at = (r: Rect) => [r.x, r.y, r.w, r.h].map((n) => +n.toFixed(1))
            expect({ goal: at(rooms.goal), deck: at(rooms.deck), covers: rooms.covers }, docked).toEqual(DOCKED_ROOMS[which][docked])
            const boxes = blocking(layout, 'result', sheet)
            expect(meetings(layout, rooms, boxes), `sheet ${JSON.stringify(sheet)}`).toEqual([])
            const hit = exitHit(rooms.deck)
            const met = boxes.filter((box) => !(box.of !== undefined && box.of === rooms.covers) && overlap(hit, box)).map(show)
            expect(met, `Exit ${show(hit)}, sheet ${JSON.stringify(sheet)}`).toEqual([])
            expect(rooms.deck.w, 'Exit\'s chip fits the deck room').toBeGreaterThanOrEqual(EXIT.w)
            expect(rooms.deck.h, 'Exit\'s hit area over its chip fits the deck room').toBeGreaterThanOrEqual(EXIT.h)
            // R40: the deck shows, its counter at least (the widest, "Deck 32 / 32", 69.4 px in Chromium), but at 667×323 (R37)
            if (which !== '667x323@2') expect(rooms.deck.w, `${docked}: the deck shows`).toBeGreaterThanOrEqual(70)
        }
    })

    test.each(['844x340@3', '915x332@2.625', '851x329@2.75', '812x375@2'])('Exit\'s hit area never meets my hand, the HUD, a pile or a seat it isn\'t ruled to cover (%s, at every moment)', (which) => {
        const layout = layoutOf(which)
        for (const at of AT) {
            const rooms = roomsAt(layout, at)
            const hit = exitHit(rooms.deck)
            const met = blocking(layout, at).filter((box) => !(box.of !== undefined && box.of === rooms.covers) && overlap(hit, box)).map(show)
            expect(met, `${at}: Exit ${show(hit)}`).toEqual([])
        }
    })

    test('it is pure: the same layout and moment give the same rooms', () => {
        for (const layout of layouts) {
            for (const at of AT) expect(roomsAt(layout, at), `${name(layout)} ${at}`).toEqual(roomsAt(layoutFor(layout.viewport), at))
        }
    })
})
