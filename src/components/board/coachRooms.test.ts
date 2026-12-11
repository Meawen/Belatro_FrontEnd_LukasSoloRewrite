import { describe, test, expect, vi } from 'vitest'
import { LEAST_ROW, STRIP_ROW, SUB_W, UNDER_GOAL, coachRooms, deckForm, deckKit, deckRoom, lessonScale, pileBoxes, type LessonAt, type LessonRooms } from './coachRooms'
import { CLEAR, EDGE, largest, obstacles, type Box } from './coachSpot'
import { declaredStep, seatBoxes, seatSpot } from './seatSpot'
import { layoutFor } from './model/fit'
import { boundsOf, fanPlaces, hudBoxes, pilePlaces, tableTargets, trickCentre, trickSlots, type Layout, type Rect, type Targets } from './model/cardTargets'
import { BID } from './coachSpot'
import { DESKTOP_GOAL_HEIGHT, goalDensity } from './coach'
import type { SeatModel } from './model/boardModel'

// each test works out the lesson's rooms at many windows and moments, a deck plan each (tens of ms at the smallest): slower
// than a 5-s default on a busy machine, and on CI's slower runners with the files in parallel (final review I2) 30 s a test
vi.setConfig({ testTimeout: 30_000 })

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
/** The upright strip (Task 10d item 8): 8 px under the goal block, rows of one stacked line with its tail (45.4), 2 px apart. */
const ONE_ROW = +(UNDER_GOAL + STRIP_ROW).toFixed(1)
/** The least strip (R54): one compact line, 8 + 25.2. */
const ONE_LINE = +(UNDER_GOAL + LEAST_ROW).toFixed(1)
const TWO_ROWS = +(UNDER_GOAL + 2 * STRIP_ROW + 2).toFixed(1)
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
 * Exit's 44-px hit area (R20) at the deck room's bottom right, 4 px in where its tray is (R76: a room that holds the
 * counter in it, 78 wide at least): up to 56 wide (its chip and the 12 px left of it), or 44 from the room's right where
 * the room is narrower than the chip and its padding (Task 4c: the padding goes there), from 38 over the chip's bottom (its
 * 18 and 20 more) to 6 under it.
 */
const exitHit = (deck: Rect): Box => {
    const w = deck.w < 51 ? 44 : 56
    const inset = deck.w >= 78 ? 4 : 0
    const right = deck.x + deck.w - inset
    const bottom = deck.y + deck.h - inset
    return { x0: right - w, x1: right, y0: bottom - 38, y1: bottom + 6 }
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
 *   edge and 6, the right seat's top under my partner's row, the board's edges), holds both. At 844×340 the deck stays
 *   whole where it was from the deal on (Task 10d, S4: play's room, on the seat's place at the bottom right), the goal
 *   over it on the seat's place, 120 tall (before Task 10d the deck moved to the column's top and left the goal 71.1);
 *   at 851×329 the deck whole and free at the bottom right (where play has it: 81.4 tall there), and the goal over it
 *   on the seat's place.
 * - 812×375: at the hand result the goal 173.6 wide over the sheet, between the HUD's second line and my partner's fan,
 *   the deck whole beside the sheet at the bottom right; the end sheet, taller, leaves only that column (112): the goal
 *   and under it the deck, 54.4 tall (the counter and Exit).
 * - 915×332: the goal 163.5 wide at the top left, the deck whole beside the sheet at the bottom right.
 */
type Docked = { goal: number[]; deck: number[]; covers: LessonRooms['covers'] }
// Task 11.7b (R76): the deck room is its tray's outer box (116 × 80 whole), 8 px off every plate and chip; at the
// result it stays in play's room where that is free of the sheet (844×340, 851×329, 915×332: the bottom right), else it
// takes the form that shows the most of it (812×375: beside the hand result the grid over its counter over Exit, 94 × 100,
// the goal over the sheet; beside the end sheet the counter over Exit at the top left, the HUD's Challenge column being
// the sheet's then); 667×323 keeps Exit alone (R37)
const DOCKED_ROOMS: Record<string, { result: Docked; end: Docked }> = {
    '667x323@2': {
        result: { goal: [619.5, 216.9, 0, 0], deck: [619.5, 216.9, 39, 38], covers: null },
        end: { goal: [619.5, 216.9, 0, 0], deck: [619.5, 216.9, 39, 38], covers: null },
    },
    '844x340@3': {
        result: { goal: [708, 130.6, 128, 115.4], deck: [720, 252, 116, 80], covers: 'right' },
        end: { goal: [708, 130.6, 128, 115.4], deck: [720, 252, 116, 80], covers: 'right' },
    },
    // Task 11.7c: the HUD's Challenge column is the sheet's at the result: the felt over the sheet is the goal's from the
    // board's edge (editor 1), and beside the deck the goal is as tall as its room lets it (R74)
    '812x375@2': {
        result: { goal: [8, 58, 347.6, 57.4], deck: [692, 262.6, 94, 100], covers: null },
        end: { goal: [692, 242.9, 112, 120], deck: [8, 58, 78, 46], covers: null },
    },
    '915x332@2.625': {
        result: { goal: [8, 58, 163.5, 62.6], deck: [791, 244, 116, 80], covers: null },
        end: { goal: [8, 58, 163.5, 62.6], deck: [791, 244, 116, 80], covers: null },
    },
    '851x329@2.75': {
        result: { goal: [711.5, 127, 131.5, 108], deck: [727, 241, 116, 80], covers: 'right' },
        end: { goal: [711.5, 127, 131.5, 108], deck: [727, 241, 116, 80], covers: 'right' },
    },
}
/**
 * The HUD's Challenge column (hudBoxes: upright Challenge over its info button, sideways its line under the left group's):
 * the HUD shows it only while a trump is called and no hand result holds it (Hud.tsx), so while someone else bids, on my
 * bid turn and at the result the deck and Exit may take its place (R76).
 */
const challengeColumn = (layout: Layout): Box | null => {
    const parts = hudBoxes(layout).slice(1)
    const column = layout.kind === 'portrait' ? parts.find((one) => one.h > 50) : layout.kind === 'landscape' ? parts.find((one) => one.y > 50) : undefined
    return column ? boxOf(column) : null
}
const sameBox = (a: Box, b: Box) => a.x0 === b.x0 && a.x1 === b.x1 && a.y0 === b.y0 && a.y1 === b.y1
/** `boxes` but the HUD's Challenge column where it doesn't show (`at` not play): what the deck and Exit keep off. */
const deckBlocking = (layout: Layout, at: LessonAt, boxes: Box[]): Box[] => {
    const column = at === 'play' ? null : challengeColumn(layout)
    return column ? boxes.filter((box) => !sameBox(box, column)) : boxes
}
/**
 * `boxes` as the goal and its strip keep off them (Task 11.7c): upright, the HUD's Challenge column as its two controls,
 * Challenge on its line (44) and its info button under it (44 × 44, 8 px kept right of it: editor 1); at the result
 * neither (the sheet holds Challenge: the rooms keep its part beside the sheet, a stricter rule than this), and the side
 * seats' columns under their plates only their chip row (no declared cards then).
 */
const goalBlocking = (layout: Layout, at: LessonAt, boxes: Box[]): Box[] => {
    const column = challengeColumn(layout)
    if (at === 'result') {
        const rows = (['left', 'right'] as const).map((position) => {
            const spot = seatSpot({ position, isMe: false } as SeatModel, tableTargets(layout), layout)
            return { position, y0: spot.top + (spot.under ?? 0) }
        })
        return boxes
            .filter((box) => column === null || !sameBox(box, column))
            .map((box) => (rows.some((row) => row.position === box.of && Math.abs(box.y0 - row.y0) < 0.01) ? { ...box, y1: Math.min(box.y1, box.y0 + 20) } : box))
    }
    if (column === null || layout.kind !== 'portrait') return boxes
    return [...boxes.filter((box) => !sameBox(box, column)), { ...column, y1: column.y0 + 44 }, { ...column, x1: column.x0 + 44 + 2, y0: column.y1 - 44 }]
}
/** The rooms a lesson draws in, named. */
const placed = (rooms: LessonRooms): [string, Box][] =>
    ([['goal', rooms.goal], ['strip', rooms.strip], ['deck', rooms.deck]] as const)
        .filter((one): one is ['goal' | 'strip' | 'deck', Rect] => one[1] !== null)
        .map(([what, rect]) => [what, boxOf(rect)])

/**
 * Everything a room meets: the board's edges, `boxes` (but the seat it is ruled to cover) and the other rooms; the deck
 * room may take the HUD's Challenge column where it doesn't show (`at` not play, R76), the goal and its strip as
 * goalBlocking has it (Task 11.7c).
 */
function meetings(layout: Layout, rooms: LessonRooms, boxes: Box[], at: LessonAt = 'play'): string[] {
    const met: string[] = []
    const { w: W, h: H } = layout.board
    const all = placed(rooms)
    all.forEach(([what, room], i) => {
        if (room.x0 < EDGE || room.x1 > W - EDGE || room.y0 < 0 || room.y1 > H - EDGE) met.push(`${name(layout)}: ${what} ${show(room)} off the board`)
        for (const box of what === 'deck' ? deckBlocking(layout, at, boxes) : goalBlocking(layout, at, boxes)) {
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
    // on my bid turn the felt under my bid panel is 251.5 × 93.5 from 374.3 to the side seats' chips: no stacked row fits
    // beside the goal there (44 + 53.4), one compact line does (R54: 44 + 33.2), and the goal keeps compact (60) over it
    '375x812@3': { myBid: { strip: [251.5, 33.5] } },
    // R76: while bidding the whole deck (its empty grid) at the top left, where the HUD's Challenge column shows in play, the
    // goal's room 332 wide all the same (I4, R56: its sub-line whole on one row)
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
    // under the pile, from 132.6, and over it the deck side by side (R69, Task 10f fix round 1): 160 × 68.6, the grid
    // beside its counter and Exit (110 × 68.6 is too low for the grid over them). While bidding no seat is taken (Ruling 89): the trick's place holds the goal and one
    // row, the deck 78.7 between the side seats' plates, as tall as its counter over Exit's row and the grid over them
    // take (92, Task 10f: narrower than the two side by side); on my bid turn the felt under my bid panel holds the goal
    // alone (57.2 tall: no strip), the deck 78.7 between the side seats' chips, 82.7 down to "Your turn" (its counter over
    // Exit). At the result the trick's place over the sheet holds the goal and one row free, the deck as while bidding, at
    // the top's middle between the side seats' plates (the corner quarters hold less of it): R15 (2) before (3), over a
    // whole deck beside a goal on my partner's place.
    // R76 (Task 11.7b): the deck's tray keeps 8 px off my partner's plate, so in play the room left of it on her fan is
    // 109 wide, under her fan the goal's: no tray of the grid fits there (116 × 80, the side form 168 × 62), nor one of the
    // counter and Exit side by side (116); the counter over Exit (78 × 46, R37) is the deck's one form from the deal to the
    // last trick, at the top left while bidding (the HUD's Challenge column, not shown then) and over my partner's fan in
    // play. At the result the grid shows again at the top left (the sheet holds Challenge)
    '375x553@2': {
        play: { deck: [78, 46], strip: null },
        bidding: { deck: [78, 46], strip: [251.5, 55.8] },
        myBid: { deck: [78, 46], strip: null },
        result: { strip: [251.5, 43.3] },
    },
    // the smallest sideways window: in play the right seat's place holds the goal and, 8 px under the right seat's chip
    // row (R76), the deck side by side in its tray (R69: 168 × 62); while someone else bids the deck is there too, on my bid
    // turn (my bid panel over it) its counter and Exit in their row at the top left (R37)
    '667x323@2': { play: { deck: [168, 62] }, bidding: { deck: [168, 62] }, myBid: { deck: [116, 42] } },
    // upright mid-size phones in play: no free room of 200 × 44 (the partner's column with its declared cards, the trick
    // and the side seats' columns). My partner's place holds the goal and one bubble row beside a whole deck; two rows fit
    // there only beside a smaller deck (R15 (3) before (4)).
    // On my bid turn: at 390×664 the felt under my bid panel is 76.8 tall, the goal alone (no seat while bidding, Ruling
    // 89), the deck 98 between the side seats' chips; at 430×739 it is 87.3 tall, the goal and one row, the deck 104.9
    // between the side seats' chips under it (R15 (1) before (3): a whole deck there leaves no row). Each is narrower than
    // the counter and Exit side by side, so as tall as its grid, its counter and Exit's row under it take (92, Task 10f)
    // 390×664 in play with the piles kept clear (R22): the opponents' pile (x 318.7 to 387.4, down to 131.3) takes my
    // partner's place's right end at its top, so no room of 200 wide holds the goal and a bubble row: R15 (1) can't be
    // met. The goal (46.9) on my partner's place under the pile, from 137.3, a whole deck over it (R15 (3))
    // While someone else bids and at the result the trick's place holds the goal compact (60) and the strip the rest (R54:
    // 72.6 and 67.1), not two stacked rows (100.8)
    // R76: in play the room left of my partner's plate (8 px off it) is 116.5 wide, 3.7 px too low for the grid's tray
    // over the goal: the counter and Exit in their row (116 × 42), the deal's form too (one form, one move: R37)
    '390x664@3': {
        play: { covers: 'partner', strip: null, deck: [116, 42] }, bidding: { strip: [266.5, 72.6], deck: [116, 42] }, myBid: { deck: [116, 42], strip: null },
        // (Task 11.7c, editor 9: at the result the goal's block sits 12 px over the sheet, 6 more than before)
        result: { strip: [266.5, 61.1] },
    },
    // 430×739 in play, the piles kept clear (R22): the goal and its row narrow to 218.7, left of the opponents' pile (x 358.7).
    // On my bid turn the felt under my bid panel (87.3) holds the goal and one compact line (R54: 44 + 33.2, not a stacked
    // row's 53.4), beside a deck of 104.9 (R15 (1) before (3), as before Task 10d)
    // R76: on my bid turn my bid panel over play's room leaves the counter and Exit in their row (R37), beside the goal and
    // one line under it
    '430x739@3': {
        play: { covers: 'partner', strip: [218.7, 51.8] }, bidding: { strip: [306.5, 72.6] }, myBid: { deck: [116, 42], strip: [306.5, 43.3] },
        // (Task 11.7c, editor 9: 12 px over the sheet)
        result: { strip: [306.5, 68.6] },
    },
    // R34 (Rulings 87/89/92): 844×340 and 851×329 sideways take the right seat's place at every moment, as 812×375@3 does in
    // play (as before Task 4c): my partner's row, the side seats' columns and the trick or my bid panel leave no free room
    // of 200 × 44 (the result here: the tests' sheet over the bottom 40 %)
    // (Task 11.7c: at the result, the HUD's Challenge column the sheet's, the goal has the free band over this sheet and
    // the deck its room at the top's middle: no seat taken)
    '844x340@3': { play: { covers: 'right' }, bidding: { covers: 'right' }, myBid: { covers: 'right' }, result: { covers: null } },
    '851x329@2.75': { play: { covers: 'right' }, bidding: { covers: 'right' }, myBid: { covers: 'right' }, result: { covers: null } },
    // R34 named 915×332 (the right seat) and 1280×600@1.5 (my partner in play) too: f0 counted bubbles over their own seat
    // and over the right seat's busy plate there; the rooms take no seat at either, at any moment
    '915x332@2.625': { play: { covers: null }, bidding: { covers: null }, myBid: { covers: null }, result: { covers: null } },
    '1280x600@1.5': { play: { covers: null }, bidding: { covers: null }, myBid: { covers: null }, result: { covers: null } },
}

describe('coachRooms: the lesson\'s goal line, bubble strip and deck on board-fit\'s layout (redesign spec §7.3)', () => {
    test.each(AT)('no room overlaps an obstacle (%s): goal, strip and deck stay inside the board, off coachSpot\'s obstacles (at the result off what the board shows then and the sheet) but the seat they are ruled to cover, and off each other', (at) => {
        const met: string[] = []
        for (const layout of layouts) met.push(...meetings(layout, roomsAt(layout, at), blocking(layout, at), at))
        expect(met).toEqual([])
    })

    test('goal and deck meet their minimums: the goal ≥ 200 × 44, the deck its whole tray (R76: on a phone 116 × 80; on desktop the large grid over the counter and Exit with where it goes, 212 × 115), where not pinned', () => {
        const short: string[] = []
        for (const layout of layouts) {
            const least = deckRoom(layout)
            for (const at of AT) {
                const { goal, deck } = roomsAt(layout, at)
                if (goal.w < 200 || goal.h < 44) short.push(`${name(layout)} ${at}: goal ${size(goal).join(' × ')}`)
                const pinned = SHORT[name(layout)]?.[at]?.deck
                if (pinned) expect(size(deck), `${name(layout)} ${at} deck`).toEqual(pinned)
                else if (deck.w < least.w || deck.h < least.h) short.push(`${name(layout)} ${at}: deck ${size(deck).join(' × ')}`)
            }
        }
        expect(short).toEqual([])
    })

    test('upright phones get a strip right under the goal, the goal\'s width: at least one compact line (8 + 25.2, R54), at most two stacked rows (8 + 2 × 45.4 + 2), the goal keeping the best density it has over the least (Task 10d item 8); desktops and sideways phones get none', () => {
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
                    const h = +strip!.h.toFixed(1)
                    expect(h, where).toBeGreaterThanOrEqual(ONE_LINE)
                    expect(h, where).toBeLessThanOrEqual(TWO_ROWS)
                    // the goal at the best density it keeps over one compact line (R54), the strip the rest
                    expect(goalDensity(goal.h), where).toBe(goalDensity(goal.h + h - ONE_LINE))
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
            const whole = deckRoom(layout)
            expect(size(deck), name(layout)).toEqual(pinned ?? [whole.w, whole.h])
        }
    })

    describe('where not everything fits, R15 decides: (1) upright a strip row, (2) no seat taken, (3) the deck whole, (4) the second row, (5) the larger deck', () => {
        test.each(['430x739@3'])('%s in play: no free room holds the goal, so the strip (1) takes my partner\'s place (2); the deck stays whole (3) and the strip has one row (4)', (which) => {
            const layout = layoutOf(which)
            const { w: W, h: H } = layout.board
            // no free goal room at all, even with nothing else placed
            expect(largest({ x0: EDGE, x1: W - EDGE, y0: 0, y1: H - EDGE }, obstacles(layout, 'play'), 200, 44)).toBeNull()
            const { goal, strip, deck, covers } = roomsAt(layout, 'play')
            expect(strip).not.toBeNull()
            // a stacked row (1): the goal compact over one compact line and the strip the rest (R54: 51.8), the goal giving
            // a stacked bubble the room it needs while it shows (R55: the goal at its least, 44, over 67.8)
            expect(+strip!.h.toFixed(1)).toBe(51.8)
            expect(goal.h + strip!.h).toBeGreaterThanOrEqual(44 + ONE_ROW)
            expect(covers).toBe('partner')
            expect([deck.w, deck.h]).toEqual([116, 80])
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

        test('375x553 at the result: the goal and one row free over the sheet (2), the deck whole at the top left (R76: the HUD\'s Challenge column is the sheet\'s then)', () => {
            const rooms = roomsAt(layoutOf('375x553@2'), 'result')
            expect(rooms.covers).toBeNull()
            expect(rooms.goal.h + rooms.strip!.h).toBeGreaterThanOrEqual(44 + ONE_ROW)
            expect(size(rooms.deck)).toEqual([116, 80])
            expect([rooms.deck.x, rooms.deck.y]).toEqual([EDGE, 58])
        })

        test('430x739 on my bid turn: no room holds the goal and a stacked row (44 + 53.4), so the strip is one compact line at least (R54: 44 + 33.2) rather than none, beside a smaller deck (R15 (1) before (3): the counter and Exit in their row, R37)', () => {
            const layout = layoutOf('430x739@3')
            const { w: W, h: H } = layout.board
            expect(largest({ x0: EDGE, x1: W - EDGE, y0: 0, y1: H - EDGE }, [...obstacles(layout, 'myBid'), ...pileBoxes(layout)], 200, 44 + ONE_ROW)).toBeNull()
            const rooms = roomsAt(layout, 'myBid')
            expect(rooms.strip!.h).toBeGreaterThanOrEqual(ONE_LINE)
            expect(rooms.strip!.h).toBeLessThan(ONE_ROW)
            expect(rooms.covers).toBeNull()
            expect(deckForm(rooms.deck, deckKit(layout))).toMatchObject({ counter: true, row: true, grid: false })
        })

        test('812x375 at the result takes no seat (2): the deck whole at the top left (R76: the HUD\'s Challenge column is the sheet\'s then), the goal over the left seat\'s column', () => {
            for (const which of ['812x375@3', '812x375@2']) {
                const rooms = roomsAt(layoutOf(which), 'result')
                expect(rooms.covers, which).toBeNull()
                expect([rooms.deck.x, rooms.deck.y, rooms.deck.w, rooms.deck.h].map((n) => +n.toFixed(1)), which).toEqual([8, 58, 116, 80])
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
            expect(meetings(layout, rooms, boxes, 'result'), `sheet ${JSON.stringify(sheet)}`).toEqual([])
            const hit = exitHit(rooms.deck)
            const met = deckBlocking(layout, 'result', boxes).filter((box) => !(box.of !== undefined && box.of === rooms.covers) && overlap(hit, box)).map(show)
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
            const met = deckBlocking(layout, at, blocking(layout, at)).filter((box) => !(box.of !== undefined && box.of === rooms.covers) && overlap(hit, box)).map(show)
            expect(met, `${at}: Exit ${show(hit)}`).toEqual([])
        }
    })

    test('it is pure: the same layout and moment give the same rooms, worked out afresh or kept', () => {
        // (final review I2) a warm call, its deck plan and its rooms kept, against a cold one on a new layout of the same
        // window: one new layout a window, not one a moment, so a window's deck plan is worked out once more, not four times
        for (const layout of layouts) {
            const cold = layoutFor(layout.viewport)
            roomsAt(layout, 'play')
            for (const at of AT) expect(roomsAt(layout, at), `${name(layout)} ${at}`).toEqual(roomsAt(cold, at))
        }
    })
})

describe('Task 10d: the lesson\'s scale, the goal where the eye is, a deck that keeps its place (editor review S1, S2, S4; R44, R52, R53)', () => {
    const at = (w: number, h: number, dpr: number) => layoutFor({ width: w, height: h, dpr })
    const DESKTOPS: [number, number, number][] = [[1440, 900, 1], [1280, 720, 1], [1024, 768, 1], [1920, 1080, 1], [1366, 641, 1], [1536, 730, 1.25], [1440, 789, 2], [2560, 1300, 1]]

    test('S1: desktop scale where the hand card is 100 px or more (1440x900, 1280x720), the large deck\'s tray 212 × 115 (R76: its counter at 20 px, Exit and where it goes in its row); phone windows keep the compact one, 116 × 80, and wide windows at phone scale the compact one with where Exit goes, 195 × 80', () => {
        for (const [w, h, dpr] of [[1440, 900, 1], [1280, 720, 1]] as const) {
            const layout = at(w, h, dpr)
            expect(lessonScale(layout), `${w}x${h}`).toBe('desktop')
            for (const moment of AT) expect(size(roomsAt(layout, moment).deck), `${w}x${h} ${moment}`).toEqual([212, 115])
        }
        for (const [w, h, dpr, room] of [[375, 812, 3, [116, 80]], [812, 375, 3, [116, 80]], [1280, 600, 1.5, [195, 80]], [1280, 480, 1.5, [195, 80]]] as const) {
            const layout = at(w, h, dpr)
            expect(lessonScale(layout), `${w}x${h}`).toBe('phone')
            expect(size({ x: 0, y: 0, ...deckRoom(layout) }), `${w}x${h}`).toEqual(room)
        }
    })

    /** The trick's slots at their widest tilt: its top and its lowest edge. */
    const trickSpan = (layout: Layout) => {
        const slots = Object.values(trickSlots(layout)).map((slot) => boundsOf({ ...slot, rotate: 4.8 }))
        return { top: Math.min(...slots.map((b) => b.y0)), bottom: Math.max(...slots.map((b) => b.y1)) }
    }
    const ORDER = ['tight', 'short', 'compact', 'roomy']
    /** The goal's density at desktop scale, ranked. */
    const rank = (h: number) => ORDER.indexOf(goalDensity(h, 'desktop'))

    test.each(DESKTOPS)('S2, R53: on desktop in play (%dx%d@%d) the goal sits over or under the trick, holding its middle, wherever that holds it at today\'s density or better; else in today\'s room, at a density no near-trick room matches', (w, h, dpr) => {
        const layout = at(w, h, dpr)
        const { goal } = roomsAt(layout, 'play')
        const centre = trickCentre(layout)
        const { top, bottom } = trickSpan(layout)
        const near = (goal.y + goal.h <= top || goal.y >= bottom) && goal.x <= centre.x && centre.x <= goal.x + goal.w
        const span = { x0: Math.max(EDGE, centre.x - 210), x1: Math.min(layout.board.w - EDGE, centre.x + 210) }
        const blocks = [...blocking(layout, 'play'), boxOf(roomsAt(layout, 'play').deck)]
        // the rooms over and under the trick, by its middle, that hold a desktop goal at its least (short)
        const over = largest({ ...span, y0: 0, y1: top }, blocks, 200, DESKTOP_GOAL_HEIGHT.short)
        const handTop = Math.min(...blocking(layout, 'play').filter((b) => b.y0 > bottom).map((b) => b.y0))
        const under = largest({ ...span, y0: bottom, y1: handTop }, blocks, 200, DESKTOP_GOAL_HEIGHT.short)
        const best = Math.max(...[over, under].map((room) => (room ? rank(Math.min(room.y1 - room.y0, DESKTOP_GOAL_HEIGHT.roomy)) : -1)))
        if (near) expect(rank(goal.h), `${w}x${h}: near the trick at ${goalDensity(goal.h, 'desktop')}`).toBeGreaterThanOrEqual(best)
        else expect(rank(goal.h), `${w}x${h}: today's room ${goalDensity(goal.h, 'desktop')}, a room by the trick ${best}`).toBeGreaterThan(best)
    })

    test('S2, R53: the pinned desktops in play: 1024x768 and 1920x1080 over the trick (compact both ways); 1280x720 over it too and 1440x900 in today\'s room right of the trick, compact both (R76: the deck\'s tray, 212 wide, leaves the room beside it no roomier)', () => {
        const where = (w: number, h: number, dpr: number) => {
            const layout = at(w, h, dpr)
            const { goal } = roomsAt(layout, 'play')
            const { top, bottom } = trickSpan(layout)
            const middle = goal.x <= trickCentre(layout).x && trickCentre(layout).x <= goal.x + goal.w
            return [middle && goal.y + goal.h <= top ? 'over' : middle && goal.y >= bottom ? 'under' : 'today', goalDensity(goal.h, 'desktop')]
        }
        expect(where(1024, 768, 1)).toEqual(['over', 'compact'])
        expect(where(1920, 1080, 1)).toEqual(['over', 'compact'])
        expect(where(1440, 900, 1)).toEqual(['today', 'compact'])
        expect(where(1280, 720, 1)).toEqual(['over', 'compact'])
    })

    test.each([['812x375@3'], ['1440x900@1'], ['844x340@3']])('S4: the deck is the same box while someone else bids, on my bid turn and in play (%s)', (which) => {
        const [w, h, dpr] = which.split(/[x@]/).map(Number)
        const layout = at(w, h, dpr)
        const decks = (['bidding', 'myBid', 'play'] as const).map((moment) => roomsAt(layout, moment).deck)
        expect(decks[0], 'bidding').toEqual(decks[2])
        expect(decks[1], 'my bid').toEqual(decks[2])
    })

    test('S4: 1280x720 keeps the deck in one box from the deal to the last trick', () => {
        const layout = at(1280, 720, 1)
        const decks = (['bidding', 'myBid', 'play'] as const).map((moment) => roomsAt(layout, moment).deck)
        expect(decks[0]).toEqual(decks[2])
        expect(decks[1]).toEqual(decks[2])
    })

    test('R76 (amends R52): at 375x812 no deck room is free at every moment of the deal (my bid panel over play\'s, my partner\'s declared cards over the top left\'s in play), so the deal shares one room, the whole deck at the top left (the HUD\'s Challenge column, not shown while bidding), and it moves once, when play opens; the goal stays compact', () => {
        const layout = layoutOf('375x812@3')
        const [bidding, myBid, play] = (['bidding', 'myBid', 'play'] as const).map((moment) => roomsAt(layout, moment))
        expect([goalDensity(play.goal.h), goalDensity(bidding.goal.h)]).toEqual(['compact', 'compact'])
        const { w: W, h: H } = layout.board
        const panel = { x0: (W - BID.portrait.w) / 2, x1: (W + BID.portrait.w) / 2, y0: BID.portrait.at * H - BID.portrait.h / 2, y1: BID.portrait.at * H + BID.portrait.h / 2 }
        expect(overlap(boxOf(play.deck), panel), 'play\'s room under my bid panel').toBe(true)
        expect(bidding.deck).toEqual(myBid.deck)
        expect(size(bidding.deck)).toEqual(size(play.deck))
        expect([bidding.deck.x, bidding.deck.y]).toEqual([EDGE, 58])
    })

    test('R76 (amends R52): at 812x375@2 the goal keeps its 332-px room at every moment of the deal; my bid panel is over play\'s deck room, so the deal shares the whole deck at the top left and it moves once, when play opens', () => {
        const layout = layoutOf('812x375@2')
        const [bidding, myBid, play] = (['bidding', 'myBid', 'play'] as const).map((moment) => roomsAt(layout, moment))
        for (const rooms of [bidding, myBid, play]) expect(size(rooms.goal)).toEqual([332, 46.2])
        expect(myBid.deck).toEqual(bidding.deck)
        expect(myBid.deck).not.toEqual(play.deck)
        expect(size(bidding.deck)).toEqual(size(play.deck))
    })
})

describe('Task 10f: the rooms keep off the board\'s panels while they show; Exit never meets the deck\'s counter or grid', () => {
    /** `b` with coachSpot's 6 px round it: what a room keeps clear of. */
    const clear = (b: Box): Box => ({ x0: b.x0 - CLEAR, x1: b.x1 + CLEAR, y0: b.y0 - CLEAR, y1: b.y1 + CLEAR })
    /**
     * The bela prompt over my trump Kralj as Chromium lays it out at 984166c (board coordinates, probed on /learn hand 1's
     * bela step): hr "Kralj Herc: zoveš belu?" 171 × 90, en "Declare bela with Kralj Herc?" 196 × 90, centred on the card.
     */
    const PROMPT: Record<string, Record<'hr' | 'en', Rect>> = {
        '812x375@2': { hr: { x: 424.3, y: 230.1, w: 171, h: 90 }, en: { x: 412.2, y: 230.1, w: 196, h: 90 } },
        '667x323@2': { hr: { x: 351.8, y: 178.1, w: 171, h: 90 }, en: { x: 339.7, y: 178.1, w: 196, h: 90 } },
    }
    const LANGS = ['hr', 'en'] as const

    test.each(LANGS)('812x375 in play with the bela prompt up (%s): the goal room and the deck room keep 6 px off it, the deck where it is without it (S4)', (lang) => {
        const layout = layoutOf('812x375@2')
        const prompt = PROMPT['812x375@2'][lang]
        const rooms = coachRooms(layout, 'play', undefined, [prompt])
        offPrompt(rooms, prompt)
        expect(rooms.goal.w).toBeGreaterThanOrEqual(200)
        expect(rooms.deck).toEqual(coachRooms(layout, 'play').deck)
    })

    /** The goal and deck rooms keep 6 px off `prompt`, and Exit's hit area (reaching 6 px under its room) never meets it. */
    function offPrompt(rooms: LessonRooms, prompt: Rect) {
        for (const [what, room] of [['goal', rooms.goal], ['deck', rooms.deck]] as const) {
            expect(overlap(boxOf(room), clear(boxOf(prompt))), `${what} ${show(boxOf(room))}`).toBe(false)
        }
        expect(overlap(exitHit(rooms.deck), boxOf(prompt)), `Exit ${show(exitHit(rooms.deck))}`).toBe(false)
    }

    test.each(LANGS)('667x323 in play with the bela prompt up (%s): the deck room and Exit\'s hit area keep 6 px off it, as does the goal room', (lang) => {
        const layout = layoutOf('667x323@2')
        const prompt = PROMPT['667x323@2'][lang]
        const without = coachRooms(layout, 'play')
        expect([without.goal, without.deck].some((room) => overlap(boxOf(room), boxOf(prompt))), 'without it, a room is under the prompt').toBe(true)
        const rooms = coachRooms(layout, 'play', undefined, [prompt])
        offPrompt(rooms, prompt)
        // still a deck room Exit's chip and hit area fit in, on the board
        expect(rooms.deck.w).toBeGreaterThanOrEqual(EXIT.w)
        expect(rooms.deck.h).toBeGreaterThanOrEqual(EXIT.h)
        expect(rooms.deck.y + rooms.deck.h + 6).toBeLessThanOrEqual(layout.board.h)
    })

    test('375x553 at the result with the challenge banner up (its outcome, 247 × 66 where the trick goes, as Chromium lays it out): the goal room and its strip, where the bubbles go, keep 6 px off it', () => {
        const layout = layoutOf('375x553@2')
        const sheet = { x: 0, y: 321, w: 375, h: 232 }
        const banner = { x: 64, y: 255, w: 247, h: 66 }
        const without = coachRooms(layout, 'result', sheet)
        expect(overlap(boxOf({ ...without.goal, h: without.strip!.y + without.strip!.h - without.goal.y }), boxOf(banner)), 'without it, the strip is under the banner').toBe(true)
        const rooms = coachRooms(layout, 'result', sheet, [banner])
        for (const [what, room] of [['goal', rooms.goal], ['strip', rooms.strip], ['deck', rooms.deck]] as const) {
            if (room) expect(overlap(boxOf(room), clear(boxOf(banner))), `${what} ${show(boxOf(room))}`).toBe(false)
        }
        expect(rooms.goal.w).toBeGreaterThan(0)
    })

    /** `seat`'s fan at its widest, eight backs (fanPlaces), as the board may draw it. */
    const fanOf = (layout: Layout, seat: 'partner' | 'right'): Box => {
        const backs = fanPlaces(layout, seat, 8).map((back) => boundsOf(back))
        return { x0: Math.min(...backs.map((b) => b.x0)), x1: Math.max(...backs.map((b) => b.x1)), y0: Math.min(...backs.map((b) => b.y0)), y1: Math.max(...backs.map((b) => b.y1)) }
    }

    test('fix round 1 (R68): 812x375 en with the bela prompt up, the goal takes the right seat\'s place off Ivo\'s fan, where a room as tall (its density) is left there', () => {
        const layout = layoutOf('812x375@2')
        const rooms = coachRooms(layout, 'play', undefined, [PROMPT['812x375@2'].en])
        expect(rooms.covers).toBe('right')
        expect(overlap(boxOf(rooms.goal), fanOf(layout, 'right')), `goal ${show(boxOf(rooms.goal))}`).toBe(false)
        // as tall as the room over the fan held it (75.6: compact), and wide enough for a short goal's sub-line
        expect([+rooms.goal.y.toFixed(1), +rooms.goal.h.toFixed(1)]).toEqual([148.5, 75.6])
        expect(rooms.goal.w).toBeGreaterThanOrEqual(SUB_W)
        offPrompt(rooms, PROMPT['812x375@2'].en)
    })

    test.each([['360x640@3'], ['360x640@2'], ['375x553@2']])('R76 (amends R69): %s in play no tray of the grid fits beside the goal, 8 px off my partner\'s plate, so the deck is its counter over Exit in their tray (R37), off every obstacle but my partner\'s fan (R87) and off the goal and strip', (which) => {
        const [w, h, dpr] = which.split(/[x@]/).map(Number)
        const layout = layoutFor({ width: w, height: h, dpr })
        const rooms = roomsAt(layout, 'play')
        expect(deckForm(rooms.deck, deckKit(layout))).toMatchObject({ tray: true, counter: true, grid: false })
        const others = blocking(layout, 'play').filter((b) => b.of !== 'partner')
        expect(others.filter((b) => overlap(boxOf(rooms.deck), clear(b))).map(show)).toEqual([])
        expect(overlap(exitHit(rooms.deck), boxOf(rooms.goal))).toBe(false)
        for (const room of [rooms.goal, rooms.strip]) if (room) expect(overlap(boxOf(rooms.deck), clear(boxOf(room)))).toBe(false)
    })

    test('deckForm (R76): in its tray, 4 px in, the grid over the counter and Exit\'s row; narrower, the counter over Exit under the grid; lower, the grid beside them (R69); no grid, their row or the counter over Exit; Exit alone without a tray', () => {
        const phone = deckKit(layoutFor({ width: 375, height: 812, dpr: 3 }))
        expect(phone.forms).toEqual([{ w: 116, h: 80 }, { w: 168, h: 62 }, { w: 94, h: 100 }, { w: 116, h: 42 }, { w: 78, h: 46 }, { w: 39, h: 38 }])
        const of = (w: number, h: number) => deckForm({ w, h }, phone)
        expect(of(116, 80)).toEqual({ tray: true, trayTop: 0, counter: true, row: true, grid: true, side: false, size: 'compact' })
        expect(of(94, 100)).toEqual({ tray: true, trayTop: 0, counter: true, row: false, grid: true, side: false, size: 'compact' })
        expect(of(168, 62)).toEqual({ tray: true, trayTop: 0, counter: true, row: false, grid: true, side: true, size: 'compact' })
        // the counter and Exit's row: its tray at the room's bottom, the 16 px over it Exit's hit area's
        expect(of(116, 42)).toEqual({ tray: true, trayTop: 16, counter: true, row: true, grid: false, side: false, size: 'compact' })
        expect(of(78, 46)).toEqual({ tray: true, trayTop: 0, counter: true, row: false, grid: false, side: false, size: 'compact' })
        expect(of(39, 38)).toEqual({ tray: false, trayTop: 0, counter: false, row: false, grid: false, side: false, size: 'compact' })
        // on desktop the large grid where its tray holds it, else the compact one
        const desk = deckKit(layoutFor({ width: 1440, height: 900, dpr: 1 }))
        expect(deckForm({ w: 212, h: 115 }, desk)).toMatchObject({ tray: true, row: true, grid: true, size: 'large' })
        expect(deckForm({ w: 212, h: 90 }, desk)).toMatchObject({ tray: true, row: true, grid: true, size: 'compact' })
    })

    test('no panel, the same rooms as before (the panels are read only while one shows)', () => {
        for (const layout of layouts) {
            for (const at of AT) expect(coachRooms(layout, at, at === 'result' ? sheetOf(layout) : undefined, []), `${name(layout)} ${at}`).toEqual(roomsAt(layout, at))
        }
    })
})

describe('Task 10f fix round 2 (R71): the rooms over the ruled fan, R71\'s second choice', () => {
    const fanOf = (layout: Layout): Box => {
        const backs = fanPlaces(layout, 'right', 8).map((back) => boundsOf(back))
        return { x0: Math.min(...backs.map((b) => b.x0)), x1: Math.max(...backs.map((b) => b.x1)), y0: Math.min(...backs.map((b) => b.y0)), y1: Math.max(...backs.map((b) => b.y1)) }
    }
    test.each([['812x375@3'], ['844x340@3'], ['851x329@2.75']])('%s in play: by default the goal room keeps off the right seat\'s fan (R68); with offFans false it is the room over it, as tall and wider (CoachLayer takes it where a bubble reads whole only there)', (which) => {
        const [w, h, dpr] = which.split(/[x@]/).map(Number)
        const layout = layoutFor({ width: w, height: h, dpr })
        const off = coachRooms(layout, 'play')
        const over = coachRooms(layout, 'play', undefined, [], { offFans: false })
        expect(overlap(boxOf(off.goal), fanOf(layout)), `off ${show(boxOf(off.goal))}`).toBe(false)
        expect(overlap(boxOf(over.goal), fanOf(layout)), `over ${show(boxOf(over.goal))}`).toBe(true)
        expect(over.goal.h).toBeCloseTo(off.goal.h, 1)
        expect(over.goal.w).toBeGreaterThan(off.goal.w)
        expect([over.covers, over.deck]).toEqual([off.covers, off.deck])
    })
})

describe('Task 11.7b (R76): the deck is one steady, opaque object, its tray 8 px off every plate and chip', () => {
    const layoutAt = (size: string) => {
        const [width, height, dpr] = size.split(/[x@]/).map(Number)
        return layoutFor({ width, height, dpr })
    }
    /** `b` with 8 px round it: what the deck's tray keeps clear of a plate or a chip (R76). */
    const clear8 = (b: Box): Box => ({ x0: b.x0 - 8, x1: b.x1 + 8, y0: b.y0 - 8, y1: b.y1 + 8 })
    /**
     * Every seat's plate (with its timer bar) and its row of chips as the board's column model has them (seatBoxes, without
     * declared cards: my partner's and mine with 'theirs', the side seats' with 'mine'), at their widest (a long name, as
     * coachSpot's obstacles widen them; my partner's row sideways a second line taller).
     */
    const platesOf = (layout: Layout): Box[] => {
        const targets = tableTargets(layout)
        const bare = [
            ...seatBoxes(layout, targets, 'theirs').filter(({ id }) => id === 'me' || id === 'partner'),
            ...seatBoxes(layout, targets, 'mine').filter(({ id }) => id === 'left' || id === 'right'),
        ]
        return bare.map(({ id, box }) => {
            const b: Box = { ...boxOf(box), of: id as Box['of'] }
            if (id === 'me') return b
            const spot = seatSpot({ position: id, isMe: false } as SeatModel, targets, layout)
            const wide = spot.maxWidth === undefined ? b : spot.transform ? { ...b, x0: Math.min(b.x0, spot.left - spot.maxWidth) } : { ...b, x1: Math.max(b.x1, spot.left + spot.maxWidth) }
            return id === 'partner' && layout.kind === 'landscape' ? { ...wide, y1: wide.y1 + 30 } : wide
        })
    }
    /** The chip rows: the side seats' (20 tall, under their plates) and, upright, my partner's (the bottom 20 of her column). */
    const chipRowsOf = (layout: Layout): Box[] => platesOf(layout).flatMap((b) => {
        if ((b.of === 'left' || b.of === 'right') && Math.abs(b.y1 - b.y0 - 20) < 0.01) return [b]
        return b.of === 'partner' && layout.kind === 'portrait' ? [{ ...b, y0: b.y1 - 20 }] : []
    })
    /** The hand result docked on /learn as Chromium lays it out (board coordinates, probed at padanje). */
    const RESULT_SHEET: Record<string, Rect> = {
        '375x553@2': { x: 0, y: 321, w: 375, h: 232 },
        '360x640@3': { x: 0, y: 408, w: 360, h: 232 },
        '844x340@3': { x: 142, y: 108, w: 560, h: 232 },
        '800x300@3': { x: 120, y: 68, w: 560, h: 232 },
        '812x375@2': { x: 126, y: 143, w: 560, h: 232 },
        '667x323@2': { x: 54, y: 91, w: 560, h: 232 },
    }
    /** The declaration moment's bubbles on /learn's zvanja, as Chromium lays them out (Mara's "–", Ivo's "20", Ana's "–"). */
    const ZVANJA: Record<string, Rect[]> = {
        '375x553@2': [{ x: 333.9, y: 344.3, w: 33.1, h: 24 }, { x: 251, y: 102.3, w: 24, h: 24 }, { x: 8, y: 344.3, w: 24, h: 24 }],
        '360x640@3': [{ x: 318.9, y: 387.8, w: 33.1, h: 24 }, { x: 243.5, y: 102.3, w: 24, h: 24 }, { x: 8, y: 387.8, w: 23.9, h: 24 }],
    }
    const sheetAt = (size: string, layout: Layout) => RESULT_SHEET[size] ?? sheetOf(layout)
    const PLATE_SIZES = ['1440x900@1', '375x812@2', '812x375@2', '375x553@2', '360x640@3', '667x323@2', '390x664@3', '430x739@3', '844x340@3', '800x300@3', '851x329@2.75', '915x332@2.625', '1280x600@1.5', '1280x480@1.5']
    /**
     * Exit's 44-px hit area in a deck room (R20): in a tray (a room that holds the counter in it, 78 wide at least), 4 px in
     * from its bottom right; else at the room's.
     */
    const exitIn = (_layout: Layout, deck: Rect): Box => {
        const inset = deck.w >= 78 ? 4 : 0
        const right = deck.x + deck.w - inset
        const bottom = deck.y + deck.h - inset
        return { x0: right - 56, x1: right, y0: bottom - 38, y1: bottom + 6 }
    }

    test.each(PLATE_SIZES)('the deck room keeps 8 px from every plate and chip, its own seat\'s too where the lesson takes it (%s, at every moment)', (size) => {
        const layout = layoutAt(size)
        const met: string[] = []
        for (const at of AT) {
            const { deck } = coachRooms(layout, at, at === 'result' ? sheetAt(size, layout) : undefined)
            for (const plate of platesOf(layout)) if (overlap(boxOf(deck), clear8(plate))) met.push(`${at}: deck ${show(boxOf(deck))} within 8 px of ${show(plate)}`)
        }
        expect(met).toEqual([])
    })

    test.each(PLATE_SIZES)('Exit is never in a chip row: its 44-px hit area keeps off every seat\'s chip row (%s, at every moment)', (size) => {
        const layout = layoutAt(size)
        const met: string[] = []
        for (const at of AT) {
            const { deck } = coachRooms(layout, at, at === 'result' ? sheetAt(size, layout) : undefined)
            for (const row of chipRowsOf(layout)) if (overlap(exitIn(layout, deck), row)) met.push(`${at}: Exit ${show(exitIn(layout, deck))} meets the chip row ${show(row)}`)
        }
        expect(met).toEqual([])
    })

    test.each(['375x553@2', '360x640@3'])('%s: across dalje, mus, zvanja and followSuit the deck keeps one form and moves once at most (when play opens); at padanje its grid shows (R76; R37: no room holds the grid in play, so the deal shows the counter over Exit)', (size) => {
        const layout = layoutAt(size)
        const moments: [string, Rect][] = [
            ['dalje', coachRooms(layout, 'bidding').deck],
            ['mus', coachRooms(layout, 'myBid').deck],
            ['zvanja', coachRooms(layout, 'play', undefined, [], { deckPanels: ZVANJA[size] }).deck],
            ['followSuit', coachRooms(layout, 'play').deck],
        ]
        const forms = moments.map(([, deck]) => `${deck.w}x${deck.h}`)
        expect(new Set(forms).size, forms.join(' ')).toBe(1)
        const moves = moments.slice(1).filter(([, deck], i) => deck.x !== moments[i][1].x || deck.y !== moments[i][1].y).map(([what]) => what)
        expect(moves.length, `moves at ${moves.join(', ')}`).toBeLessThanOrEqual(1)
        // the counter over Exit in their tray, the counter never gone (360x640 at mus: no lone Exit)
        for (const [what, deck] of moments) expect(deckForm(deck, deckKit(layout)), what).toMatchObject({ tray: true, counter: true })
        const { deck } = coachRooms(layout, 'result', RESULT_SHEET[size])
        expect(deckForm(deck, deckKit(layout)).grid, `padanje ${show(boxOf(deck))}`).toBe(true)
    })

    test.each(['844x340@3', '800x300@3'])('%s at the result (padanje to foulFound): the deck keeps its grid in the bottom-right corner the sheet leaves free, and leaves the top-left band over the sheet empty', (size) => {
        const layout = layoutAt(size)
        const sheet = RESULT_SHEET[size]
        const { deck } = coachRooms(layout, 'result', sheet)
        const { w: W, h: H } = layout.board
        expect([deck.x + deck.w / 2 > W / 2, deck.y + deck.h / 2 > H / 2], show(boxOf(deck))).toEqual([true, true])
        expect(deckForm(deck, deckKit(layout)).grid, show(boxOf(deck))).toBe(true)
        expect(overlap(boxOf(deck), boxOf(sheet))).toBe(false)
        // the band over the sheet, left of my partner (where 11.7c puts the result's goal): no deck piece
        expect(overlap(boxOf(deck), { x0: EDGE, x1: W / 2, y0: 0, y1: sheet.y })).toBe(false)
    })

    test('844x340: the grid stays in play\'s room from the deal through the result, the challenge banner up too (foulFound)', () => {
        const layout = layoutAt('844x340@3')
        const play = coachRooms(layout, 'play').deck
        for (const at of ['bidding', 'myBid'] as const) expect(coachRooms(layout, at).deck, at).toEqual(play)
        expect(coachRooms(layout, 'result', RESULT_SHEET['844x340@3']).deck).toEqual(play)
        // the banner's outcome over the band above the sheet, as Chromium lays it out on /learn's foulFound (board coordinates)
        const banner = { x: 336, y: 52, w: 171, h: 43 }
        const rooms = coachRooms(layout, 'result', RESULT_SHEET['844x340@3'], [banner])
        expect(rooms.deck).toEqual(play)
        expect(overlap(boxOf(rooms.goal), boxOf(banner))).toBe(false)
    })

    test('667x323 while bidding: the deck keeps 8 px off Ivo\'s plate and chip row; while someone else bids it is in play\'s room right of the trick (the grid), on my bid turn (my bid panel over that room) its counter and Exit in their row', () => {
        const layout = layoutAt('667x323@2')
        const ivo = platesOf(layout).filter((b) => b.of === 'right')
        const play = coachRooms(layout, 'play').deck
        const [bidding, myBid] = (['bidding', 'myBid'] as const).map((at) => coachRooms(layout, at).deck)
        for (const [what, deck] of [['bidding', bidding], ['myBid', myBid]] as const) {
            for (const plate of ivo) expect(overlap(boxOf(deck), clear8(plate)), `${what} ${show(boxOf(deck))} vs ${show(plate)}`).toBe(false)
        }
        expect(bidding).toEqual(play)
        expect(deckForm(bidding, deckKit(layout)).grid).toBe(true)
        expect(deckForm(myBid, deckKit(layout))).toMatchObject({ tray: true, counter: true, row: true, grid: false })
        const panel = { x0: (layout.board.w - BID.landscape.w) / 2, x1: (layout.board.w + BID.landscape.w) / 2, y0: BID.landscape.at * layout.board.h - BID.landscape.h / 2, y1: BID.landscape.at * layout.board.h + BID.landscape.h / 2 }
        expect(overlap(boxOf(play), panel), 'my bid panel over play\'s room').toBe(true)
    })

    test('812x375@2 while bidding: the empty grid with the counter and Exit in one row under it, clear of my bid panel, in one room on both moments; it moves once, when play opens', () => {
        const layout = layoutAt('812x375@2')
        const [bidding, myBid, play] = (['bidding', 'myBid', 'play'] as const).map((at) => coachRooms(layout, at).deck)
        expect(myBid).toEqual(bidding)
        expect(size(play)).toEqual(size(bidding))
        expect(deckForm(bidding, deckKit(layout))).toMatchObject({ tray: true, row: true, grid: true })
    })

    test('740x300@3 on my bid turn (R83): the deck keeps play\'s room over the right seat\'s fan, its grid in its tray, 8 px off every plate and chip and clear of my bid panel; the goal keeps its room beside it', () => {
        const layout = layoutAt('740x300@3')
        const play = coachRooms(layout, 'play').deck
        expect(coachRooms(layout, 'bidding').deck, 'bidding').toEqual(play)
        const rooms = coachRooms(layout, 'myBid')
        expect(rooms.deck, 'myBid').toEqual(play)
        for (const plate of platesOf(layout)) expect(overlap(boxOf(rooms.deck), clear8(plate)), `${show(boxOf(rooms.deck))} vs ${show(plate)}`).toBe(false)
        expect(deckForm(rooms.deck, deckKit(layout))).toMatchObject({ tray: true, grid: true })
        const panel = { x0: (layout.board.w - BID.landscape.w) / 2, x1: (layout.board.w + BID.landscape.w) / 2, y0: BID.landscape.at * layout.board.h - BID.landscape.h / 2, y1: BID.landscape.at * layout.board.h + BID.landscape.h / 2 }
        expect(overlap(boxOf(rooms.deck), panel), 'my bid panel').toBe(false)
        // (dc473be's goal room on my bid turn: 191 wide over the deck, not 132.5 at the bottom right)
        expect(rooms.goal.w, show(boxOf(rooms.goal))).toBeGreaterThanOrEqual(190)
    })

    test('desktop (1440x900): the tray holds the large grid over one row of the 20-px counter, Exit and where it goes (editor 14)', () => {
        const layout = layoutAt('1440x900@1')
        const { deck } = coachRooms(layout, 'play')
        // the large grid (133 wide) and the row: the counter (86.8 at its widest), Exit's chip and "na početnu" (76.5)
        expect(deck.w - 8).toBeGreaterThanOrEqual(87 + 38 + 2 + 76.5)
        const kit = deckKit(layout)
        expect(deckForm(deck, kit)).toMatchObject({ tray: true, row: true, grid: true, size: 'large' })
        expect(kit.counter).toEqual({ w: 87, h: 22 })
    })
})

describe('Task 11.7c (R74, R75, editor 1, 5, 7, 9): the goal beside the deck, by the HUD as drawn, off every plate and chip, above the sheet', () => {
    const layoutAt = (size: string) => {
        const [width, height, dpr] = size.split(/[x@]/).map(Number)
        return layoutFor({ width, height, dpr })
    }
    const rect = ([x, y, w, h]: number[]): Rect => ({ x, y, w, h })
    /** `r` with 8 px round it: what the goal keeps clear of a plate or a chip (R75). */
    const clear8 = (r: Rect): Box => ({ x0: r.x - 8, x1: r.x + r.w + 8, y0: r.y - 8, y1: r.y + r.h + 8 })
    /**
     * Hand 1's plates and chips on /learn as Chromium lays them out (board coordinates, probed: fit-check's plate and chip,
     * `.board-seat__name` and `.board-seat__chips > *`), and its docked hand result and challenge banner there.
     */
    const DRAWN: Record<string, { plates: number[][]; sheet?: number[]; banner?: number[] }> = {
        // my mus: Ivo's plate and his DALJE chip under it, Mara's and Ana's
        '844x340@3 myBid': { plates: [[12, 299, 59.5, 26], [740.5, 130.6, 46.9, 26], [474.4, 58, 60, 26], [56.6, 130.6, 52.7, 26], [734.6, 167.6, 52.8, 20], [538.4, 58, 52.8, 20], [56.6, 167.6, 52.8, 20]] },
        '800x300@3 myBid': { plates: [[12, 259, 59.5, 26], [696.5, 110.6, 46.9, 26], [452.4, 58, 60, 26], [56.6, 110.6, 52.7, 26], [690.6, 147.6, 52.8, 20], [516.4, 58, 52.8, 20], [56.6, 147.6, 52.8, 20]] },
        '740x300@3 myBid': { plates: [[12, 259, 59.5, 26], [636.5, 110.6, 46.9, 26], [422.4, 58, 60, 26], [56.6, 110.6, 52.7, 26], [630.6, 147.6, 52.8, 20], [486.4, 58, 52.8, 20], [56.6, 147.6, 52.8, 20]] },
        // in play (mustTrump): no seat but mine has a chip
        '430x739@3 play': { plates: [[12, 532.7, 179.8, 26], [375.1, 263.8, 46.9, 26], [278.5, 72.3, 60, 26], [8, 263.8, 52.7, 26], [240, 538.7, 84, 20]] },
        '375x553@2 play': { plates: [[12, 419.8, 179.8, 26], [320.1, 183.5, 46.9, 26], [251, 72.3, 60, 26], [8, 183.5, 52.7, 26], [240, 425.8, 84, 20]] },
        '360x640@3 play': { plates: [[12, 479.1, 179.8, 26], [305.1, 227, 46.9, 26], [243.5, 72.3, 60, 26], [8, 227, 52.7, 26], [240, 485.1, 84, 20]] },
        // the result (challenge; foulFound with the banner up)
        '375x812@2 result': { plates: [[12, 621.3, 146.8, 26], [320.1, 313, 46.9, 26], [251, 72.3, 60, 26], [8, 313, 52.7, 26], [240, 627.3, 84, 20]], sheet: [0, 580.4, 375, 231.6] },
        '375x553@2 result': { plates: [[12, 419.8, 146.8, 26], [320.1, 183.5, 46.9, 26], [251, 72.3, 60, 26], [8, 183.5, 52.7, 26], [240, 425.8, 84, 20]], sheet: [0, 321.4, 375, 231.6], banner: [101.3, 266.1, 172.3, 43.8] },
        '844x340@3 result': { plates: [[12, 299, 106.2, 26], [740.5, 130.6, 46.9, 26], [474.4, 58, 60, 26], [56.6, 130.6, 52.7, 26], [12, 275, 84, 20]], sheet: [142, 108.4, 560, 231.6], banner: [335.8, 52, 172.3, 43.8] },
    }
    const roomsAt = (key: string, banner = false, offFans = true) => {
        const [size, at] = key.split(' ') as [string, LessonAt]
        const drawn = DRAWN[key]
        return coachRooms(layoutAt(size), at, drawn.sheet && rect(drawn.sheet), banner && drawn.banner ? [rect(drawn.banner)] : [], { offFans, plates: drawn.plates.map(rect) })
    }
    const block = (rooms: LessonRooms): Box[] => [rooms.goal, rooms.strip].filter((one): one is Rect => one !== null && one.w > 0).map(boxOf)

    test.each(Object.keys(DRAWN))('R75: the goal and its strip keep 8 px off every plate and chip as drawn, the right seat\'s on its place too, over the fan or off it (%s)', (key) => {
        for (const offFans of [true, false]) {
            for (const banner of [false, true]) {
                const rooms = roomsAt(key, banner, offFans)
                for (const room of block(rooms)) {
                    for (const plate of DRAWN[key].plates.map(rect)) expect(overlap(room, clear8(plate)), `${key}${offFans ? '' : ' over'}${banner ? ' banner' : ''}: ${show(room)} vs ${show(boxOf(plate))}`).toBe(false)
                }
            }
        }
    })

    test('R75, editor 5: at 844x340 and 800x300 on my mus the goal no longer lies on Ivo\'s plate or his DALJE chip ("Zašto?" 8 px off it): it reads beside them, whole on one line at callout or larger', () => {
        for (const key of ['844x340@3 myBid', '800x300@3 myBid']) {
            const rooms = roomsAt(key)
            expect(rooms.goal.w, key).toBeGreaterThanOrEqual(110)
            // "Mus! Moraš zvati adut." at callout (161 × 0.75 in Chromium's pixel face) and "Zašto?" (55) 6 px on, or its title alone
            expect(rooms.goal.w >= 121 + 6 + 55 || rooms.goal.h >= 60, `${key}: ${show(boxOf(rooms.goal))}`).toBe(true)
        }
    })

    test('R75: at 740x300 on my mus, beside the deck (R83: play\'s room on the right seat\'s place), Ivo\'s plate and chip and my bid panel leave the goal no room of 110 but over them; the HUD draws no Challenge while bidding, so the goal takes the felt under its score instead, whole, rather than a bar over them', () => {
        const layout = layoutAt('740x300@3')
        const plates = DRAWN['740x300@3 myBid'].plates.map(rect)
        const rooms = coachRooms(layout, 'myBid', undefined, [], { plates })
        expect(rooms.goal.w, show(boxOf(rooms.goal))).toBeGreaterThanOrEqual(110)
        // under the HUD's score, left of my bid panel (from x 207.3 in Chromium), over Ana's plate
        expect(rooms.goal.x).toBe(8)
        expect(rooms.goal.x + rooms.goal.w).toBeLessThanOrEqual(207.3 - 6)
        expect(rooms.goal.y + rooms.goal.h).toBeLessThanOrEqual(110.6 - 8)
        for (const plate of plates) expect(overlap(boxOf(rooms.goal), clear8(plate)), show(boxOf(plate))).toBe(false)
        expect(rooms.deck).toEqual(coachRooms(layout, 'myBid').deck)
    })

    test('R95 (pre-review fix): at 667x323 in play the goal reads whole and keeps R75: where the room beside the deck and off Ivo\'s plate is 127 wide, it takes the felt under Ana\'s plate as the board draws the seats, left of the trick, 8 px off every plate and chip; the deck stays where 11.7b put it', () => {
        const layout = layoutAt('667x323@2')
        // hand 1's plates and my DECL. 50 chip at mustTrump, as Chromium lays them out; no declared cards or timer bar drawn
        const plates = [[12, 282, 92, 26], [563.5, 122.1, 46.9, 26], [385.9, 58, 60, 26], [56.6, 122.1, 52.7, 26], [12, 249.9, 70.8, 20]].map(rect)
        for (const offFans of [true, false]) {
            const rooms = coachRooms(layout, 'play', undefined, [], { plates, seats: [], offFans })
            // whole: hr mustTrump's "Nemaš Karo? Reži adutom." at callout (188 × 0.75) alone on its row, its sub-line and
            // "Zašto?" under it (compact)
            expect(rooms.goal.w, show(boxOf(rooms.goal))).toBeGreaterThanOrEqual(188 * 0.75 + 20)
            expect(rooms.goal.h).toBeGreaterThanOrEqual(60)
            for (const plate of plates) expect(overlap(boxOf(rooms.goal), clear8(plate)), show(boxOf(plate))).toBe(false)
            // left of the trick, under Ana's plate
            expect(rooms.goal.x + rooms.goal.w).toBeLessThanOrEqual(Math.min(...Object.values(trickSlots(layout)).map((slot) => boundsOf({ ...slot, rotate: 4.8 }).x0)))
            expect(rooms.goal.y).toBeGreaterThanOrEqual(122.1 + 26 + 8)
            expect(rooms.deck).toEqual(coachRooms(layout, 'play').deck)
        }
    })

    test('editor 1: at 375x553 and 360x640 in play the goal\'s room starts by the (i) button (8 px right of it, or of the deck under it), not right of Challenge\'s width: wide enough for hr mustTrump\'s "Nemaš Karo? Reži adutom." and "Zašto?" on one row at title size (188 + 6 + 55 in Chromium)', () => {
        for (const key of ['375x553@2 play', '360x640@3 play']) {
            const rooms = roomsAt(key)
            expect(rooms.goal.x, key).toBeLessThan(134)
            expect(rooms.goal.w, `${key}: ${show(boxOf(rooms.goal))}`).toBeGreaterThanOrEqual(188 + 6 + 55)
        }
        // the HUD's info button under Challenge (cardTargets: 44 × 44 from 8, 50 under Challenge's line): 8 px from it
        const rooms = roomsAt('375x553@2 play')
        expect(rooms.goal.x).toBe(8 + 44 + 8)
    })

    test('editor 1: at 844x340 at the result the goal takes the band over the sheet, left of Mara, the HUD\'s Challenge being the sheet\'s; with the banner up (foulFound) Mara\'s bubble has that band from the board\'s edge to the banner', () => {
        const rooms = roomsAt('844x340@3 result')
        // over the sheet's top (108.4) and under the HUD, left of Mara's fan
        expect(rooms.goal.y).toBeGreaterThanOrEqual(52)
        expect(rooms.goal.y + rooms.goal.h).toBeLessThanOrEqual(108.4 - 6)
        expect(rooms.goal.w).toBeGreaterThanOrEqual(300)
        const banner = roomsAt('844x340@3 result', true)
        expect(banner.goal.x).toBe(8)
        expect(banner.goal.x + banner.goal.w).toBeCloseTo(335.8 - 6, 1)
    })

    test('editor 9: upright at the result the goal\'s block (the goal and its strip) sits right over the docked sheet, its bottom 12 px over the sheet\'s top (375x812 as 360x640 already had it)', () => {
        const rooms = roomsAt('375x812@2 result')
        const bottom = rooms.strip ? rooms.strip.y + rooms.strip.h : rooms.goal.y + rooms.goal.h
        expect(bottom).toBeCloseTo(580.4 - 12, 1)
        expect(rooms.strip).not.toBeNull()
        // the deck stays where 11.7b has it (read as an obstacle only)
        expect(rooms.deck).toEqual(coachRooms(layoutAt('375x812@2'), 'result', rect(DRAWN['375x812@2 result'].sheet!)).deck)
    })

    test('editor 15, R75: away from its seat a bubble\'s place never straddles a plate: at 375x553 at foulFound (the banner up) and at 430x739 in play the goal room and its strip, where a bubble goes or takes the goal\'s place (R19), meet no plate', () => {
        for (const [key, banner] of [['375x553@2 result', true], ['430x739@3 play', false]] as const) {
            const rooms = roomsAt(key, banner)
            for (const room of block(rooms)) {
                for (const plate of DRAWN[key].plates.map(rect)) expect(overlap(room, boxOf(plate)), `${key}: ${show(room)}`).toBe(false)
            }
        }
    })

    test('the deck\'s rooms are 11.7b\'s: the goal takes its room beside them, never moving them', () => {
        for (const key of Object.keys(DRAWN)) {
            const [size, at] = key.split(' ') as [string, LessonAt]
            const drawn = DRAWN[key]
            const layout = layoutAt(size)
            const sheet = drawn.sheet && rect(drawn.sheet)
            expect(roomsAt(key).deck, key).toEqual(coachRooms(layout, at, sheet).deck)
        }
    })
})

describe('final review I3 (ledger C1): the goal never vanishes unmarked', () => {
    const layoutAt = (size: string) => {
        const [width, height, dpr] = size.split(/[x@]/).map(Number)
        return layoutFor({ width, height, dpr })
    }
    /**
     * The seats as seatBoxes models them (plateBoxes' boxes: each plate's row and its chips' row at their widest), stood in
     * for the plates as drawn: wider than hand 1's plates, as the final review's sweep had them.
     */
    const columnsOf = (layout: Layout): Rect[] => {
        const targets = tableTargets(layout)
        return [
            ...seatBoxes(layout, targets, 'theirs').filter(({ id }) => id === 'me' || id === 'partner'),
            ...seatBoxes(layout, targets, 'mine').filter(({ id }) => id === 'left' || id === 'right'),
        ].map(({ box }) => box)
    }

    test.each([['740x280@3', 'myBid'], ['320x540@2', 'play']] as const)('where no room beside the deck holds the goal off the plates as drawn (R75), it takes the room the deck\'s rules give it, marked as a cut, rather than none (%s, %s)', (size, at) => {
        const layout = layoutAt(size)
        const rooms = coachRooms(layout, at, undefined, [], { plates: columnsOf(layout), seats: [] })
        const deckRules = coachRooms(layout, at, undefined, [], { bubbles: true })
        expect(rooms.goal.w, show(boxOf(rooms.goal))).toBeGreaterThan(0)
        expect(rooms.goalCut).toBe(true)
        expect(rooms.goal).toEqual(deckRules.goal)
        expect(rooms.strip).toEqual(deckRules.strip)
        expect(rooms.deck).toEqual(deckRules.deck)
    })

    test('a goal room beside the deck is no cut, and where no room is left at all (R37: 667x323 at the result) there is none to fall back to', () => {
        const drawn = [[12, 419.8, 179.8, 26], [320.1, 183.5, 46.9, 26], [251, 72.3, 60, 26], [8, 183.5, 52.7, 26], [240, 425.8, 84, 20]].map(([x, y, w, h]) => ({ x, y, w, h }))
        const whole = coachRooms(layoutAt('375x553@2'), 'play', undefined, [], { plates: drawn, seats: [] })
        expect(whole.goal.w).toBeGreaterThan(0)
        expect(whole.goalCut).toBeUndefined()
        const layout = layoutAt('667x323@2')
        const none = coachRooms(layout, 'result', DOCKED['667x323@2'].result, [], { plates: columnsOf(layout) })
        expect(none.goal.w).toBe(0)
        expect(none.goalCut).toBeUndefined()
    })
})

describe('final review item 8a: at 915x332 the challenge\'s goal keeps a whole room off every plate', () => {
    const rect = ([x, y, w, h]: number[]): Rect => ({ x, y, w, h })
    // hand 1's plates and chips at the challenge as Chromium lays them out on /learn (board coordinates, probed), and its
    // docked hand result
    const plates = [[11.97, 291, 118, 26], [11.92, 267, 71, 20], [811.44, 126.61, 47, 26], [509.88, 58, 60, 26], [56.44, 126.61, 53, 26]].map(rect)
    const sheet = rect([178, 100, 560, 232])
    const layout = layoutFor({ width: 915, height: 332, dpr: 2.625 })
    const clear8 = (r: Rect): Box => ({ x0: r.x - 8, x1: r.x + r.w + 8, y0: r.y - 8, y1: r.y + r.h + 8 })

    test('where beside the deck the goal had 115 px by the sheet, it takes the felt over Ana\'s plate (164 wide, as at dc473be), cut 8 px over her plate (R75), at the compact density at least; the deck stays', () => {
        const rooms = coachRooms(layout, 'result', sheet, [], { plates, seats: [] })
        expect([rooms.goal.x, rooms.goal.y, rooms.goal.w]).toEqual([8, 58, 164])
        expect(rooms.goal.h).toBeGreaterThanOrEqual(60)
        expect(goalDensity(rooms.goal.h)).not.toBe('short')
        for (const plate of plates) expect(overlap(boxOf(rooms.goal), clear8(plate)), show(boxOf(plate))).toBe(false)
        expect(overlap(boxOf(rooms.goal), boxOf(sheet))).toBe(false)
        expect(rooms.goalCut).toBeUndefined()
        expect(rooms.deck).toEqual(coachRooms(layout, 'result', sheet).deck)
    })
})
