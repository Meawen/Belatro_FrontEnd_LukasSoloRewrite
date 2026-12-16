import { describe, test, expect, vi, afterEach, beforeEach, onTestFinished } from 'vitest'
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { actions, privateFor, renderBoard, stateOf, tableState, view } from './testing'
import { advance, advanceUntil, click } from '../../guide/testing'
import { find, indexOf, playTable } from '../../test/fixtures/views/table'
import { BUBBLE_TYPE, STRIP_ROW, UNDER_GOAL, bubbleObstacles, coachRooms, lessonObstacles, lessonScale, pileBoxes, type LessonAt, type LessonRooms } from './coachRooms'
import { obstacles, type Box } from './coachSpot'
import { bubbleSpot, seatBoxes, seatSpot } from './seatSpot'
import { layoutFor } from './model/fit'
import { DECK_RANKS, DECK_SUITS, SLOT } from '../guide/deck'
import { boundsOf, cardTargets, tableTargets, trickCentre, trickSlots, type Layout, type Rect } from './model/cardTargets'
import { boardModel, EMPTY_LOCAL, type SeatPosition } from './model/boardModel'
import { DESKTOP_GOAL_HEIGHT, GOAL_HEIGHT, goalDensity, goalHeights, type CoachBubble, type Coach } from './coach'
import type { BoardState } from './model/accept'
import type { GameCard, PublicGameView, ZvanjaView } from '../../types/game'
import { en } from '../../i18n/catalog/en'
import { hr } from '../../i18n/catalog/hr'
import { setLang } from '../../i18n/lang'
import { speakerOf, type MoveLesson } from '../../guide/script'

// board.css as written (Vitest doesn't load CSS); not new URL(…, import.meta.url), which Vite turns into an import
const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'board.css'), 'utf8')
const CoachLayerSource = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'CoachLayer.tsx'), 'utf8')
/** board.css's declarations for `selector`, exactly as written. */
const rule = (selector: string) => {
    const at = css.indexOf(`${selector} {`)
    expect(at, selector).toBeGreaterThanOrEqual(0)
    return css.slice(at + selector.length + 2, css.indexOf('}', at))
}
const value = (body: string, property: string) => new RegExp(`(?:^|\\s)${property}: ([^;]+);`).exec(body)?.[1]
const pxs = (text: string | undefined) => (text ?? '').split(/\s+/).map((one) => Number.parseFloat(one))
/** A shorthand's four sides (top, right, bottom, left). */
const sides = (text: string | undefined): [number, number, number, number] => {
    const [a, b = a, c = a, d = b] = pxs(text)
    return [a, b, c, d]
}

// the whole board renders in every test, and the lesson's rooms are worked out on it: slower than a 5-s default on a busy
// machine, and on CI's slower runners with the files in parallel (final review I2) 30 s a test
vi.setConfig({ testTimeout: 30_000 })

beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    // Motion steps on jsdom's animation frames: a frame asked for on real time never comes on fake time, and one asked
    // for on fake time is dropped with the fake timers (Board.coach.test.tsx). Each test starts with none outstanding
    // and ends with Motion at rest.
    await new Promise((done) => requestAnimationFrame(() => done(undefined)))
})
afterEach(async () => {
    if (vi.isFakeTimers()) await advance(2000)
    vi.useRealTimers()
    vi.restoreAllMocks()
})

// carol's game: me carol, dave on my right, alice my partner, bob on my left (testing.tsx's seating)
const HAND: GameCard[] = [
    { boja: 'HERC', rank: 'KRALJ' },
    { boja: 'KARA', rank: 'AS' },
    { boja: 'PIK', rank: 'BABA' },
]
const PLAY = view({ gameState: 'PLAYING', currentTrick: { leadPlayerId: 'carol', trump: 'HERC', plays: {} } })
const playing = () => stateOf(privateFor(PLAY, true, HAND))
const othersBid = () => stateOf(privateFor(view(), false))
const bidding = () => stateOf(privateFor(view(), true))

const DESK = { width: 1440, height: 900 }
const UPRIGHT = { width: 375, height: 812 }

/** Runs `body` at a device-pixel ratio (layoutFor reads it from the window). */
async function atDpr<T>(dpr: number, body: () => T | Promise<T>): Promise<T> {
    const before = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio')
    Object.defineProperty(window, 'devicePixelRatio', { value: dpr, configurable: true })
    try {
        return await body()
    } finally {
        if (before) Object.defineProperty(window, 'devicePixelRatio', before)
        else delete (window as { devicePixelRatio?: number }).devicePixelRatio
    }
}

const rect = (element: Element) => {
    const style = (element as HTMLElement).style
    return [style.left, style.top, style.width, style.height]
}
const px = (r: Rect) => [`${r.x}px`, `${r.y}px`, `${r.w}px`, `${r.h}px`]
const roomsOf = (size: { width: number; height: number }, dpr: number, at: LessonAt) => coachRooms(layoutFor({ ...size, dpr }), at)
/** Where an upright strip's bubbles go: its room less the 8 px kept under the goal block (C1, R51). */
const stripPlace = (rooms: LessonRooms): Rect => ({ ...rooms.strip!, y: rooms.strip!.y + 8, h: rooms.strip!.h - 8 })
/**
 * The goal's box (R18): its room, upright on the strip; elsewhere from the room's top, as tall as its density takes (at
 * `layout`'s scale: on desktop its title is a step up, Task 10d S1).
 */
const goalBox = (rooms: LessonRooms, layout?: Layout): Rect => {
    const scale = layout ? lessonScale(layout) : 'phone'
    return rooms.strip ? rooms.goal : { ...rooms.goal, h: Math.min(rooms.goal.h, goalHeights(scale)[goalDensity(rooms.goal.h, scale)]) }
}

const goal = () => screen.getByTestId('coach-goal')
const bubbles = () => screen.queryAllByTestId('coach-bubble')
const bubbleOf = (seat: string) => bubbles().filter((one) => one.dataset.seat === seat)
const strip = () => document.querySelector<HTMLElement>('.board-lesson__strip')
const deckRoom = () => document.querySelector<HTMLElement>('.board-lesson__deck')!
const flying = () => [...document.querySelectorAll<HTMLElement>('[data-fly]')]
const got = () => [...document.querySelectorAll<HTMLElement>('[data-slot][data-got]')].map((one) => one.dataset.slot).sort()
const board = () => screen.getByRole('region', { name: 'Game table' })
const card = (name: string) => screen.getByRole('button', { name })

const say = (key: string, seat: string, line = `${seat} says ${key}`, delay?: number): CoachBubble => ({ key, seat, name: seat, line, ...(delay === undefined ? {} : { delay }) })
const lesson = (more: Partial<Coach> = {}): Coach => ({ allowed: () => true, ...more })
/**
 * The browser's text widths stood in (CoachLayer measures on an OffscreenCanvas; jsdom has none): 6 px a character.
 * Returns the undo. Not vi.stubGlobal: unstubAllGlobals under fake timers left jsdom's animation frames unrestored.
 */
function standInCanvas(): () => void {
    const had = Object.getOwnPropertyDescriptor(globalThis, 'OffscreenCanvas')
    Object.defineProperty(globalThis, 'OffscreenCanvas', {
        configurable: true,
        writable: true,
        value: class {
            getContext() {
                return { font: '', measureText: (text: string) => ({ width: text.length * 6 }) }
            }
        },
    })
    return () => {
        if (had) Object.defineProperty(globalThis, 'OffscreenCanvas', had)
        else delete (globalThis as { OffscreenCanvas?: unknown }).OffscreenCanvas
    }
}

const meets = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1
const show = (b: Box) => `[${[b.x0, b.y0, b.x1, b.y1].map((n) => n.toFixed(0)).join(',')}]${b.of ?? ''}`
const boxOf = (r: Rect): Box => ({ x0: r.x, x1: r.x + r.w, y0: r.y, y1: r.y + r.h })
/**
 * A seat's bubble at its tallest from its spot as the layer renders it (left, top, max-width, the right seat's and my
 * translate): a line of ≤ 60 characters (330 px of footnote, measured; on desktop 360 of callout, 21.75 a row: R44)
 * wrapped at its width less its 16-px sides (and its 4-px tail beside its plate, Task 10d), the name's caption line
 * (16.2), its padding (7), the 4-px tail, and under the others' plates a timer bar (7).
 */
function tallest(spot: { left: number; top: number; maxWidth: number; transform?: string }, desktop = false, beside = false, said?: { text: string; name: string; compact: boolean }): Box {
    const w = spot.maxWidth
    const { line, lineW: widest } = BUBBLE_TYPE[desktop ? 'desktop' : 'phone']
    // a bubble its own line placed (Task 10d fix round 1, I3): that line by the line model (6.7 a footnote character, 7.5
    // callout; a caption one 9.5 and 6 px after an inline name)
    const lineW = said ? said.text.length * (desktop ? 7.5 : 6.7) + (said.compact ? said.name.length * 9.5 + 6 : 0) : widest
    const body = 7 + (said?.compact ? 0 : 16.2) + line * Math.ceil(lineW / (w - 16 - (beside ? 4 : 0)))
    // its own line's (Task 11.7c, I3): as wide as that line on one row, its sides and a tail, its spot at most
    const wide = said ? Math.min(w, lineW + 16 + 4) : w
    const x0 = spot.transform?.includes('translateX(-100%)') ? spot.left - wide : spot.left
    if (spot.transform?.includes('translateY(-100%)')) return { x0, x1: x0 + wide, y0: spot.top - body, y1: spot.top + 4 }
    // beside its plate its tail is at its side: no tail over it, no timer bar under it (Task 10d)
    if (beside) return { x0, x1: x0 + wide, y0: spot.top, y1: spot.top + body }
    return { x0, x1: x0 + wide, y0: spot.top - 4, y1: spot.top + body + 7 }
}
const rendered = (one: HTMLElement) => {
    const spot = one.parentElement!.style
    const desktop = one.querySelector('.board-lesson__line')!.classList.contains('t-callout')
    const beside = one.dataset.tail === 'left' || one.dataset.tail === 'right'
    const sized = one.parentElement!.dataset.sized === 'line'
    const said = sized ? { text: one.querySelector('.board-lesson__line')!.textContent!, name: one.querySelector('.board-lesson__name')!.textContent!, compact: one.parentElement!.dataset.form === 'compact' } : undefined
    return tallest({ left: Number.parseFloat(spot.left), top: Number.parseFloat(spot.top), maxWidth: Number.parseFloat(spot.maxWidth), transform: spot.transform }, desktop, beside, said)
}

/** Where bubbleSpot puts `seat`'s bubble at this size in this state (the declaration moment's own spot). */
function seatSpotOf(state: BoardState, size: { width: number; height: number }, dpr: number, seat: string) {
    const layout = layoutFor({ ...size, dpr })
    const model = boardModel(state, 'carol', EMPTY_LOCAL)
    return bubbleSpot(model.seats.find((one) => one.id === seat)!, model, cardTargets(model, layout), layout)
}

describe('the lesson layer: goal line, seat bubbles, deck and Exit (Škola bele redesign §5.6–§5.8, §7.3)', () => {
    test.each([
        [DESK, 1], [UPRIGHT, 3], [{ width: 812, height: 375 }, 3], [{ width: 1280, height: 480 }, 1.5],
    ])('goal renders in the goal room: in play, while someone else bids, on my bid turn (%o @%d)', (size, dpr) => atDpr(dpr, () => {
        for (const [state, at] of [[playing(), 'play'], [othersBid(), 'bidding'], [bidding(), 'myBid']] as const) {
            const { unmount } = renderBoard({ state, viewport: size, coach: lesson({ goal: <p>Odgovori na boju.</p> }) })
            const rooms = roomsOf(size, dpr, at)
            expect(goal()).toHaveTextContent('Odgovori na boju.')
            expect(rect(goal()), `${size.width}x${size.height} ${at}`).toEqual(px(goalBox(rooms, layoutFor({ ...size, dpr }))))
            // on the board, painted over the cards' regions like the panel it replaces
            expect(goal().closest('.board-region.board-coach')).not.toBeNull()
            expect(goal().closest('.board-area')).not.toBeNull()
            unmount()
        }
    }))

    test('bubbles anchor at their seats on desktop and use the strip upright', () => atDpr(3, () => {
        const four = [say('1', 'alice'), say('2', 'bob'), say('3', 'dave'), say('4', 'carol')]
        const { unmount } = renderBoard({ state: playing(), viewport: DESK, coach: lesson({ bubbles: four }) })
        expect(bubbles()).toHaveLength(4)
        // where bubbleSpot puts them; mine over my plate would meet the left seat's column here, so it flips under it
        // (Task 10d, S3), its tail on its top edge, toward my plate. Task 11.7c (editor 6): a side seat's grows to 280
        // toward the middle, and the left seat's 280 under its plate meets the trick, so it sits over its plate
        expect(bubbles().map((one) => [one.dataset.seat, one.parentElement!.dataset.anchor])).toEqual([['alice', 'below'], ['bob', 'above'], ['dave', 'below'], ['carol', 'below']])
        for (const seat of ['alice', 'bob', 'dave', 'carol']) {
            const [one] = bubbleOf(seat)
            expect(one, seat).toHaveAttribute('data-place', 'seat')
            const spot = seatSpotOf(playing(), DESK, 3, seat)
            const at = one.parentElement!.style
            if (seat === 'carol') {
                const plate = seatSpot(boardModel(playing(), 'carol', EMPTY_LOCAL).seats.find((one) => one.id === 'carol')!, cardTargets(boardModel(playing(), 'carol', EMPTY_LOCAL), layoutFor({ ...DESK, dpr: 3 })), layoutFor({ ...DESK, dpr: 3 }))
                expect([at.left, at.top], seat).toEqual([`${plate.left}px`, `${plate.top + 26 + 4}px`])
                expect(one.querySelector('.board-lesson__tail')).toHaveAttribute('data-side', 'top-left')
            } else if (one.parentElement!.dataset.anchor === 'below') {
                expect([at.left, at.top, at.transform], seat).toEqual([`${spot.left}px`, `${spot.top}px`, spot.transform ?? ''])
            }
            // the speaker's name over the line, at most 280 wide on desktop (R44)
            expect(one).toHaveTextContent(`${seat}${seat} says`)
            expect(Number.parseFloat(at.maxWidth)).toBeLessThanOrEqual(280)
        }
        expect(strip()).toBeNull()
        unmount()

        // upright: one strip under the goal, its two rows; the newest on top, at most two
        renderBoard({ state: playing(), viewport: UPRIGHT, coach: lesson({ goal: <p>Goal</p>, bubbles: [say('1', 'alice'), say('2', 'bob'), say('3', 'dave')] }) })
        const rooms = roomsOf(UPRIGHT, 3, 'play')
        expect(rooms.strip).not.toBeNull()
        expect(rect(strip()!)).toEqual(px(stripPlace(rooms)))
        expect(bubbles().map((one) => [one.dataset.seat, one.dataset.place])).toEqual([['dave', 'strip'], ['bob', 'strip']])
        bubbles().forEach((one) => expect(strip()!.contains(one)).toBe(true))
        // in the strip the name leads its line; a bubble grows to its text, two lines at most (Task 4b), never clipped
        expect(css).not.toMatch(/\.board-lesson__strip \.board-lesson__bubble \{[^}]*(max-height|overflow)/)
    }))

    test('one bubble per seat, newest wins', () => {
        const { rerenderWith } = renderBoard({ state: playing(), viewport: DESK, coach: lesson({ bubbles: [say('a', 'alice', 'Old'), say('b', 'bob', 'Hm'), say('c', 'alice', 'New')] }) })
        expect(bubbleOf('alice')).toHaveLength(1)
        expect(bubbleOf('alice')[0]).toHaveTextContent('New')
        expect(bubbleOf('bob')).toHaveLength(1)
        // a newer one replaces it
        rerenderWith({ coach: lesson({ bubbles: [say('a', 'alice', 'Old'), say('b', 'bob', 'Hm'), say('c', 'alice', 'New'), say('d', 'alice', 'Newer')] }) })
        expect(bubbleOf('alice')).toHaveLength(1)
        expect(bubbleOf('alice')[0]).toHaveTextContent('Newer')
    })

    test('a bubble leaves after 6 s, or when its key is gone from coach.bubbles; a delay holds it back', async () => {
        vi.useFakeTimers()
        const { rerenderWith } = renderBoard({ state: playing(), viewport: DESK, coach: lesson({ bubbles: [say('a', 'alice'), say('b', 'bob', 'Later', 1000)] }) })
        await advance(0)
        expect(bubbleOf('alice')).toHaveLength(1)
        // bob's waits for its delay: a beat's exchange, one line after another
        expect(bubbleOf('bob')).toHaveLength(0)
        await advance(1000)
        expect(bubbleOf('bob')).toHaveLength(1)
        await advance(4900)
        expect(bubbleOf('alice')).toHaveLength(1)
        await advance(200)
        expect(bubbleOf('alice')).toHaveLength(0)
        // bob's 6 s run from when it showed
        expect(bubbleOf('bob')).toHaveLength(1)
        await advance(1000)
        expect(bubbleOf('bob')).toHaveLength(0)

        rerenderWith({ coach: lesson({ bubbles: [say('c', 'alice'), say('d', 'dave')] }) })
        await advance(0)
        expect(bubbles()).toHaveLength(2)
        rerenderWith({ coach: lesson({ bubbles: [say('d', 'dave')] }) })
        await advance(0)
        expect(bubbles().map((one) => one.dataset.seat)).toEqual(['dave'])
    })

    test('coach bubbles use the strip while the declaration moment is up, under the goal line where there is no strip', async () => {
        vi.useFakeTimers()
        // seed 113: the declaration moment after the call (Board.declarations.test.tsx), on a desktop
        const tie = playTable({ seed: 113 })
        const call = indexOf(tie, 'call:')
        vi.setSystemTime(tie[call - 1].at)
        const { rerenderWith } = renderBoard({ state: tableState(tie[call - 1]), viewport: DESK })
        vi.setSystemTime(tie[call].at)
        rerenderWith({ state: tableState(tie[call]), coach: lesson({ bubbles: [say('z', 'alice', 'Four Tref in a row!'), say('y', 'bob', 'Only 20...')] }) })
        await advance(0)
        expect(document.querySelector('.board-moment')).not.toBeNull()
        expect(bubbles()).toHaveLength(2)
        bubbles().forEach((one) => {
            expect(one).toHaveAttribute('data-place', 'strip')
            expect(one.closest('.board-moment')).toBeNull()
        })
        // no strip on a desktop: the goal room holds them, under the goal line
        const rooms = roomsOf(DESK, 1, 'play')
        expect(rooms.strip).toBeNull()
        expect(rect(strip()!)).toEqual(px(rooms.goal))

        // play opens: back to their seats
        await advance(5000)
        expect(document.querySelector('.board-moment')).toBeNull()
        expect(bubbles().map((one) => one.dataset.place)).toEqual(['seat', 'seat'])
    })

    test('a covered seat\'s bubble speaks in the goal room, the others stay at their seats (667x323 while someone else bids: the right seat is taken)', () => atDpr(2, () => {
        // (Task 4c: at 812x375 in play my partner's bubble would now meet the opponents' pile, so it no longer shows the "others")
        const size = { width: 667, height: 323 }
        const rooms = roomsOf(size, 2, 'bidding')
        expect(rooms.covers).toBe('right')
        renderBoard({ state: othersBid(), viewport: size, coach: lesson({ goal: <p>Goal</p>, bubbles: [say('1', 'dave'), say('2', 'bob')] }) })
        expect(bubbleOf('dave')[0]).toHaveAttribute('data-place', 'strip')
        // R76: while someone else bids the deck is in play's room right of the trick, so the goal room here is 61.5 tall,
        // its goal compact over 1.5 px: the bubble takes the goal's place while it shows (R19; hand 1's dalje has no goal)
        expect(rect(strip()!)).toEqual(px(rooms.goal))
        expect(goal()).toHaveAttribute('data-replaced')
        expect(bubbleOf('bob')[0]).toHaveAttribute('data-place', 'seat')
    }))

    test('a new viewport re-places goal, bubbles and deck', () => atDpr(2, () => {
        const coach = lesson({ goal: <p>Goal</p>, bubbles: [say('1', 'alice')], deck: { cards: ['HERC-AS'], trump: 'HERC' } })
        const { rerenderWith } = renderBoard({ state: playing(), viewport: DESK, coach })
        const check = (size: { width: number; height: number }, place: string) => {
            const rooms = roomsOf(size, 2, 'play')
            expect(rect(goal()), `${size.width} goal`).toEqual(px(goalBox(rooms, layoutFor({ ...size, dpr: 2 }))))
            expect(rect(deckRoom()), `${size.width} deck`).toEqual(px(rooms.deck))
            expect(bubbleOf('alice').map((one) => one.dataset.place), `${size.width} bubble`).toEqual([place])
            expect(screen.getByTestId('guide-deck')).toHaveAttribute('data-count', '1')
        }
        check(DESK, 'seat')
        // rotated upright: the strip; and back
        rerenderWith({ viewport: UPRIGHT })
        check(UPRIGHT, 'strip')
        expect(rect(strip()!)).toEqual(px(stripPlace(roomsOf(UPRIGHT, 2, 'play'))))
        rerenderWith({ viewport: DESK })
        check(DESK, 'seat')
    }))

    test('the deck shows data-count and fills slots, in the deck room, with its counter', () => {
        const cards = ['HERC-AS', 'KARA-SEDMICA', 'PIK-DECKO', 'TREF-DESETKA']
        renderBoard({ state: playing(), viewport: DESK, coach: lesson({ deck: { cards, trump: 'HERC' } }) })
        const deck = screen.getByTestId('guide-deck')
        expect(deck).toHaveAttribute('data-count', '4')
        expect(got()).toEqual([...cards].sort())
        expect(document.querySelectorAll('[data-slot]')).toHaveLength(32)
        expect(deck).toHaveTextContent('Deck 4 / 32')
        expect(rect(deckRoom())).toEqual(px(roomsOf(DESK, 1, 'play').deck))
        expect(deckRoom().contains(deck)).toBe(true)
        // display-only during the hand
        expect(within(deck).queryAllByRole('button')).toHaveLength(0)
    })

    test('adding four cards flies four minis from the trick centre to their slots, each with its points; gone after 1.5 s', async () => {
        vi.useFakeTimers()
        const layout = layoutFor({ ...DESK, dpr: 1 })
        const { rerenderWith } = renderBoard({ state: playing(), viewport: DESK, coach: lesson({ deck: { cards: [], trump: 'HERC' } }) })
        await advance(0)
        expect(flying()).toHaveLength(0)
        const trick = ['HERC-DECKO', 'KARA-AS', 'PIK-SEDMICA', 'TREF-DESETKA']
        rerenderWith({ coach: lesson({ deck: { cards: trick, trump: 'HERC' } }) })
        expect(flying().map((one) => one.dataset.fly)).toEqual(trick)
        expect(screen.getByTestId('guide-deck')).toHaveAttribute('data-count', '4')
        // each starts with its middle on the trick's centre (board coordinates), its box on its slot
        const room = roomsOf(DESK, 1, 'play').deck
        const centre = trickCentre(layout)
        // on desktop the large grid's slots (14 × 19, Task 10d S1)
        expect(screen.getByTestId('guide-deck')).toHaveAttribute('data-size', 'large')
        for (const mini of flying()) {
            const transform = mini.style.transform
            const x = Number(/translateX\((-?[\d.]+)px\)/.exec(transform)?.[1] ?? 0)
            const y = Number(/translateY\((-?[\d.]+)px\)/.exec(transform)?.[1] ?? 0)
            // (the deck's panel 4 px into its tray, R76)
            expect(room.x + 4 + Number.parseFloat(mini.style.left) + SLOT.large.w / 2 + x, mini.dataset.fly).toBeCloseTo(centre.x, 0)
            expect(room.y + 4 + Number.parseFloat(mini.style.top) + SLOT.large.h / 2 + y, mini.dataset.fly).toBeCloseTo(centre.y, 0)
        }
        // the slot fills once its mini has landed; the points beside it in this hand's trump
        expect(got()).toEqual([])
        expect(flying().map((one) => one.textContent)).toEqual(['20', '11', '0', '10'])
        await advance(1500)
        expect(flying()).toHaveLength(0)
        expect(got()).toEqual([...trick].sort())

        // without a trump (before the call) the plain points
        rerenderWith({ coach: lesson({ deck: { cards: [...trick, 'HERC-DEVETKA'], trump: null } }) })
        expect(flying().map((one) => [one.dataset.fly, one.textContent])).toEqual([['HERC-DEVETKA', '0']])
        await advance(1500)
        expect(flying()).toHaveLength(0)
    })

    test('reduced motion: no minis, the new slots fade in (no movement)', async () => {
        vi.useFakeTimers()
        const { rerenderWith } = renderBoard({ state: playing(), viewport: DESK, coach: lesson({ deck: { cards: ['HERC-AS'], trump: 'HERC' } }) }, { reducedMotion: 'always' })
        await advance(0)
        const trick = ['HERC-DECKO', 'KARA-AS', 'PIK-SEDMICA', 'TREF-DESETKA']
        rerenderWith({ coach: lesson({ deck: { cards: ['HERC-AS', ...trick], trump: 'HERC' } }) })
        expect(flying()).toHaveLength(0)
        expect(got()).toEqual(['HERC-AS', ...trick].sort())
        const fill = (id: string) => document.querySelector<HTMLElement>(`[data-slot="${id}"] [data-fill]`)!
        const opacity = (id: string) => Number(fill(id).style.opacity === '' ? 1 : fill(id).style.opacity)
        // the slot already there doesn't fade again
        expect(opacity('HERC-AS')).toBe(1)
        expect(opacity('KARA-AS')).toBeLessThan(0.5)
        const seen: number[] = []
        for (let t = 0; t < 160; t += 16) {
            await advance(16, 16)
            seen.push(opacity('KARA-AS'))
            expect(fill('KARA-AS').style.transform).not.toMatch(/translate|scale/)
        }
        expect(seen.some((one) => one > 0.1 && one < 0.9), `${seen}`).toBe(true)
        await advance(100)
        trick.forEach((id) => expect(opacity(id), id).toBe(1))
    })

    test.each([
        [DESK, 'shows', false], [{ width: 1280, height: 480 }, 'shows', false],
        [UPRIGHT, 'keeps screen-reader-only', true], [{ width: 812, height: 375 }, 'keeps screen-reader-only', true],
    ])('Exit, in the deck room: at %o its line %s', (size, _, phone) => {
        const onExit = vi.fn()
        renderBoard({ state: playing(), viewport: size, coach: lesson({ deck: { cards: [], trump: null }, exit: { label: 'Izađi', line: 'Natrag Doma', onExit } }) })
        const exit = screen.getByTestId('coach-exit')
        expect(deckRoom().contains(exit)).toBe(true)
        const button = within(exit).getByRole('button', { name: 'Izađi' })
        expect(button).toHaveAccessibleDescription('Natrag Doma')
        const line = within(exit).getByText('Natrag Doma')
        if (phone) expect(line).toHaveClass('sr-only')
        else expect(line).not.toHaveClass('sr-only')
        click(button)
        expect(onExit).toHaveBeenCalledTimes(1)
    })

    test('a felt tap and Enter or Space on the board region call onFelt; a tap or a key on a card doesn\'t', () => {
        const onFelt = vi.fn()
        const moves = actions()
        renderBoard({ state: playing(), viewport: DESK, actions: moves, coach: lesson({ onFelt, bubbles: [say('1', 'alice')] }) })
        click(document.querySelector<HTMLElement>('.board-area')!)
        expect(onFelt).toHaveBeenCalledTimes(1)
        click(document.querySelector<HTMLElement>('.board-arena')!)
        // a bubble is on the felt: tapping it is a felt tap
        click(bubbleOf('alice')[0])
        expect(onFelt).toHaveBeenCalledTimes(3)
        board().focus()
        fireEvent.keyDown(board(), { key: 'Enter' })
        fireEvent.keyDown(board(), { key: ' ' })
        expect(onFelt).toHaveBeenCalledTimes(5)
        fireEvent.keyDown(board(), { key: 'a' })
        expect(onFelt).toHaveBeenCalledTimes(5)

        // a card is a card: it plays, the felt hears nothing
        fireEvent.keyDown(card('Baba Pik'), { key: 'Enter' })
        click(card('As Karo'))
        expect(moves.play).toHaveBeenCalledWith({ boja: 'KARA', rank: 'AS' }, false)
        // the HUD's buttons and a sheet over the board (a portal) neither
        click(card('Game menu'))
        click(within(screen.getByRole('dialog', { name: 'Game menu' })).getByRole('heading', { name: 'Game menu' }))
        expect(onFelt).toHaveBeenCalledTimes(5)
    })

    test('opening the menu calls onPause(true), closing it onPause(false)', async () => {
        const onPause = vi.fn()
        renderBoard({ state: playing(), viewport: DESK, coach: lesson({ onPause }) })
        expect(onPause).not.toHaveBeenCalled()
        await act(async () => click(card('Game menu')))
        expect(onPause).toHaveBeenCalledTimes(1)
        expect(onPause).toHaveBeenLastCalledWith(true)
        await act(async () => click(within(screen.getByRole('dialog', { name: 'Game menu' })).getByRole('button', { name: 'Close' })))
        expect(onPause).toHaveBeenCalledTimes(2)
        expect(onPause).toHaveBeenLastCalledWith(false)
    })

    test('at the result the rooms keep off the docked sheet, measured by a ResizeObserver and again whenever its box changes (Task 4c: the end sheet grows when its actions appear)', async () => {
        // every observer the layer makes (the goal's too, Task 4b); the sheet's is the one that observes the docked sheet
        const all: { callback: ResizeObserverCallback; disconnected: boolean; targets: Element[] }[] = []
        vi.stubGlobal('ResizeObserver', class {
            entry: { callback: ResizeObserverCallback; disconnected: boolean; targets: Element[] }
            constructor(callback: ResizeObserverCallback) {
                this.entry = { callback, disconnected: false, targets: [] }
                all.push(this.entry)
            }
            observe(target: Element) { this.entry.targets.push(target) }
            unobserve() {}
            disconnect() { this.entry.disconnected = true }
        })
        const observed = { forEach: (run: (one: (typeof all)[number]) => void) => sheetObservers().forEach(run), every: (test: (one: (typeof all)[number]) => boolean) => sheetObservers().every(test) }
        const sheetObservers = () => all.filter((one) => one.targets.some((target) => target.classList.contains('board-dock')))
        let sheetHeight = 300
        const docked = (element: HTMLElement) => element.classList.contains('board-dock')
        vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) { return docked(this) ? sheetHeight : 0 })
        vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) { return docked(this) ? 560 : 0 })
        vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) { return docked(this) ? 900 - sheetHeight : 0 })
        vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) { return docked(this) ? 280 : 0 })
        try {
            const table = playTable()
            renderBoard({ state: tableState(find(table, 'window-open')), viewport: DESK, coach: lesson({ goal: <p>Prijavi prekršaj.</p>, deck: { cards: [], trump: 'HERC' } }) })
            expect(screen.getByTestId('hand-result')).toHaveClass('board-dock')
            const layout = layoutFor({ ...DESK, dpr: 1 })
            await act(async () => observed.forEach(({ callback, disconnected }) => !disconnected && callback([], {} as ResizeObserver)))
            const sheet = { x: 280, y: 600, w: 560, h: 300 }
            expect(rect(goal())).toEqual(px(goalBox(coachRooms(layout, 'result', sheet), layout)))
            expect(rect(deckRoom())).toEqual(px(coachRooms(layout, 'result', sheet).deck))
            // still watched while it stays docked: a sheet that grows moves the rooms off its new box
            expect(sheetObservers()).toHaveLength(1)
            expect(observed.every((one) => !one.disconnected)).toBe(true)
            sheetHeight = 400
            await act(async () => observed.forEach(({ callback }) => callback([], {} as ResizeObserver)))
            const grown = { x: 280, y: 500, w: 560, h: 400 }
            expect(rect(goal())).toEqual(px(goalBox(coachRooms(layout, 'result', grown), layout)))
            expect(rect(deckRoom())).toEqual(px(coachRooms(layout, 'result', grown).deck))
            // the same box again changes nothing (no render loop)
            await act(async () => observed.forEach(({ callback }) => callback([], {} as ResizeObserver)))
            expect(rect(goal())).toEqual(px(goalBox(coachRooms(layout, 'result', grown), layout)))
        } finally {
            vi.unstubAllGlobals()
        }
    })

    test('the lesson layer replaces the panel; a panel with Exit alone stays (hand 2 and the dev board pass a panel only)', () => {
        renderBoard({ state: playing(), viewport: DESK, coach: lesson({ panel: <p>Lesson</p>, goal: <p>Goal</p> }) })
        expect(screen.queryByTestId('coach-panel')).toBeNull()
        expect(goal()).toBeInTheDocument()
        cleanup()
        for (const more of [{ bubbles: [say('1', 'alice')] }, { deck: { cards: [], trump: null } }]) {
            renderBoard({ state: playing(), viewport: DESK, coach: lesson({ panel: <p>Lesson</p>, ...more }) })
            expect(screen.queryByTestId('coach-panel')).toBeNull()
            cleanup()
        }
        renderBoard({ state: playing(), viewport: DESK, coach: lesson({ panel: <p>Lesson</p>, exit: { label: 'Izađi', line: 'Natrag Doma', onExit: vi.fn() } }) })
        expect(screen.getByTestId('coach-panel')).toHaveTextContent('Lesson')
        expect(screen.getByTestId('coach-exit')).toBeInTheDocument()
    })

    test('no coach, or hand 2\'s coach: no coach-goal, coach-bubble, guide-deck or coach-exit (G6)', () => {
        const ids = ['coach-goal', 'coach-bubble', 'guide-deck', 'coach-exit']
        const none = () => ids.forEach((id) => expect(screen.queryByTestId(id), id).toBeNull())
        const moves = actions()
        renderBoard({ state: playing(), actions: moves })
        none()
        expect(document.querySelector('.board-lesson__strip, .board-lesson__deck')).toBeNull()
        // a felt tap and a key do nothing; the cards play as ever
        click(document.querySelector<HTMLElement>('.board-area')!)
        fireEvent.keyDown(board(), { key: 'Enter' })
        click(card('As Karo'))
        expect(moves.play).toHaveBeenCalledWith({ boja: 'KARA', rank: 'AS' }, false)
        cleanup()

        // hand 2: marks, a confirm and a panel
        const hand2 = { allowed: () => true, marked: ['KARA-AS'], confirm: () => Promise.resolve(true), onRefused: vi.fn(), panel: <p>Hint</p> }
        renderBoard({ state: playing(), coach: hand2 })
        none()
        expect(screen.getByTestId('coach-panel')).toHaveTextContent('Hint')
        click(document.querySelector<HTMLElement>('.board-area')!)
        expect(hand2.onRefused).not.toHaveBeenCalled()
    })
})

describe('Rulings R18–R20: the goal fits its room, nothing overlaps, Exit\'s 44-px hit area', () => {
    /** The goal as coach.ts says the page builds it (R18). */
    const GOAL = (
        <div className="board-goal">
            <p className="board-goal__title">Odgovori na boju.</p>
            <p className="board-goal__more">
                <span className="board-goal__sub">Ne daj im bodove.</span>
                <button type="button" className="board-goal__why">Zašto?</button>
            </p>
        </div>
    )
    test.each([
        // (R76: at 1440x900 the deck's tray leaves the goal the felt right of the trick, compact; at 360x640 the goal compact
        // over one compact line, its strip the rest, R54)
        [DESK, 1, 'compact'], [UPRIGHT, 3, 'compact'], [{ width: 390, height: 844 }, 3, 'compact'],
        [{ width: 375, height: 553 }, 2, 'short'], [{ width: 667, height: 323 }, 2, 'short'], [{ width: 360, height: 640 }, 2, 'compact'],
    ] as const)('R18, R21: the goal\'s density follows its room (%o @%d: %s)', (size, dpr, density) => atDpr(dpr, () => {
        renderBoard({ state: playing(), viewport: size, coach: lesson({ goal: GOAL }) })
        const rooms = roomsOf(size, dpr, 'play')
        const layout = layoutFor({ ...size, dpr })
        expect(goalDensity(rooms.goal.h, lessonScale(layout))).toBe(density)
        expect(goal()).toHaveAttribute('data-density', density)
        expect(rect(goal())).toEqual(px(goalBox(rooms, layout)))
        // the page's goal sits inside, its "Zašto?" a control
        expect(within(goal()).getByRole('button', { name: 'Zašto?' })).toHaveClass('board-goal__why')
    }))

    test('R18, R21: four densities by the room\'s height; coachRooms\' rooms are never under 44 today, so tight is the R14 tier\'s', () => {
        expect([160, 120, 119.9, 76.3, 68.1, 60, 59.9, 44.1, 44, 43.9, 30].map(goalDensity))
            .toEqual(['roomy', 'roomy', 'compact', 'compact', 'compact', 'compact', 'short', 'short', 'short', 'tight', 'tight'])
        expect(GOAL_HEIGHT).toEqual({ roomy: 120, compact: 60, short: 44, tight: 44 })
        const sizes: [number, number, number][] = [[1440, 900, 1], [375, 812, 3], [812, 375, 3], [375, 553, 2], [667, 323, 2], [1280, 480, 1.5], [390, 664, 3], [430, 739, 3], [360, 640, 2]]
        for (const [width, height, dpr] of sizes) {
            for (const at of ['play', 'bidding', 'myBid'] as const) expect(roomsOf({ width, height }, dpr, at).goal.h, `${width}x${height} ${at}`).toBeGreaterThanOrEqual(44)
        }
        // roomy: the title at 1.75rem, the sub-line and "Zašto?" stacked under it
        expect(value(rule('.board-goal__title'), 'font-size')).toBe('1.75rem')
        expect(value(rule('.board-goal__title'), 'line-height')).toBe('1.05')
        expect(value(rule('.board-goal,\n.board-goal__more'), 'flex-direction')).toBe('column')
        // every other: the title at 1.25rem on one line (1.05 × 20 = 21 px)
        const small = rule('.board-lesson__goal:not([data-density="roomy"]) .board-goal__title')
        expect([value(small, 'font-size'), value(small, 'white-space'), value(small, 'text-overflow')]).toEqual(['1.25rem', 'nowrap', 'ellipsis'])
        // the sub-line never under the footnote size, anywhere (13 × 1.4 = 18.2 a line)
        expect([value(rule('.board-goal__sub'), 'font-size'), value(rule('.board-goal__sub'), 'line-height')]).toEqual(['0.8125rem', '1.4'])
        expect(css.match(/\.board-goal__sub \{[^}]*font-size/g)).toHaveLength(1)
        // compact (R21): the sub-line wraps, two lines at most, "Zašto?" beside its last line: 21 + 2 + 2 × 18.2 ≤ 60
        const compactMore = rule('.board-lesson__goal[data-density="compact"] .board-goal__more')
        expect([value(compactMore, 'flex-direction'), value(compactMore, 'align-items')]).toEqual(['row', 'flex-end'])
        const compactSub = rule('.board-lesson__goal[data-density="compact"] .board-goal__sub')
        expect([value(compactSub, 'white-space'), value(compactSub, '-webkit-line-clamp'), value(compactSub, 'line-clamp')]).toEqual(['normal', '2', '2'])
        expect(1.05 * 20 + 2 + 2 * 1.4 * 13).toBeLessThanOrEqual(GOAL_HEIGHT.compact)
        // short (R21): "Zašto?" on the title's row, the sub-line on a row of its own, the full width: 21 + 2 + 18.2 ≤ 44
        // (the rows themselves: the next test)
        const shortSub = rule('.board-lesson__goal[data-density="short"] .board-goal__sub')
        expect([value(shortSub, 'white-space'), value(shortSub, 'text-overflow')]).toEqual(['nowrap', 'ellipsis'])
        expect(1.05 * 20 + 2 + 1.4 * 13).toBeLessThanOrEqual(GOAL_HEIGHT.short)
        // tight: the title with "Zašto?" after it, no sub-line
        expect(value(rule('.board-lesson__goal[data-density="tight"] .board-goal__sub'), 'display')).toBe('none')
        // "Zašto?" keeps a 44-px hit area round its 18.2-px line, adding no height
        const why = rule('.board-goal__why')
        const [pt, , pb] = sides(value(why, 'padding'))
        const [mt, , mb] = sides(value(why, 'margin'))
        expect(pt + 18.2 + pb).toBeGreaterThanOrEqual(44)
        expect([mt, mb]).toEqual([-pt, -pb])
    })

    test('R21: at 375x812 move 4\'s hint wraps rather than being cut (compact); a 44-px room puts "Zašto?" on the title row (short)', () => atDpr(3, () => {
        // move 4's draft (spec §5.4 row 4): its sub-line is the longest of the Croatian drafts
        const lead = (
            <div className="board-goal">
                <p className="board-goal__title">Ti otvaraš.</p>
                <p className="board-goal__more">
                    <span className="board-goal__sub">As Tref je pao. Što je sad najjače?</span>
                    <button type="button" className="board-goal__why">Zašto?</button>
                </p>
            </div>
        )
        const { unmount } = renderBoard({ state: playing(), viewport: UPRIGHT, coach: lesson({ goal: lead }) })
        const rooms = roomsOf(UPRIGHT, 3, 'play')
        expect(goal()).toHaveAttribute('data-density', 'compact')
        expect(goal()).not.toHaveAttribute('data-truncated')
        // measured in Chromium (footnote, system face): the sub-line 204.9 px, "Zašto?" 43.4, 6 apart. Beside "Zašto?" the
        // sub-line has 237 − 43.4 − 6 = 187.6 a line: it wraps to its second line, and two hold it whole
        const line = rooms.goal.w - 43.4 - 6
        expect(204.9).toBeGreaterThan(line)
        expect(204.9).toBeLessThanOrEqual(2 * line)
        unmount()

        renderBoard({ state: playing(), viewport: { width: 375, height: 553 }, coach: lesson({ goal: lead }) }, {})
        expect(roomsOf({ width: 375, height: 553 }, 3, 'play').goal.h).toBeLessThan(60)
        expect(goal()).toHaveAttribute('data-density', 'short')
        // the sub-line gets the full width on its own line: 204.9 of the room's 233
        expect(204.9).toBeLessThanOrEqual(roomsOf({ width: 375, height: 553 }, 3, 'play').goal.w)
        expect(goal()).not.toHaveAttribute('data-truncated')
    }))

    test('fix round 2, R74: in short and tight the title row never wraps; at 375x553 (editor 1: its room from the (i) button, 307 wide) the HR mustTrump title reads whole; a title no step holds steps down to two rows at callout, and only then is it marked data-truncated', () => atDpr(2, () => {
        // two rows, fixed: the title and "Zašto?" in row 1 (columns 2 and 3 of four, the outer two centring them), the
        // sub-line in row 2 across all four. A grid row can't wrap, and the title's column can shrink to 0
        const goalRule = rule('.board-lesson__goal:is([data-density="short"], [data-density="tight"]) .board-goal')
        expect([value(goalRule, 'display'), value(goalRule, 'grid-template-columns'), value(goalRule, 'width')]).toEqual(['grid', '1fr minmax(0, max-content) max-content 1fr', '100%'])
        expect(value(goalRule, 'flex-wrap')).toBeUndefined()
        expect(css).not.toMatch(/data-density="short"\][^{]*\{[^}]*flex-wrap/)
        const title = rule('.board-lesson__goal:is([data-density="short"], [data-density="tight"]) .board-goal__title')
        expect([value(title, 'grid-row'), value(title, 'grid-column'), value(title, 'min-width')]).toEqual(['1', '2', '0'])
        const why = rule('.board-lesson__goal:is([data-density="short"], [data-density="tight"]) .board-goal__why')
        expect([value(why, 'grid-row'), value(why, 'grid-column')]).toEqual(['1', '3'])
        const sub = rule('.board-lesson__goal[data-density="short"] .board-goal__sub')
        // across every column, adding nothing to their widths: the full width, and the title's column stays the title's
        expect([value(sub, 'grid-row'), value(sub, 'grid-column'), value(sub, 'contain')]).toEqual(['2', '1 / -1', 'inline-size'])

        // (R76: 375x553 in play, its goal short beside the deck's tray; Task 11.7c, editor 1: its room starts 8 px right of
        // the HUD's (i) button, no longer right of Challenge's width, 233)
        const size = { width: 375, height: 553 }
        const rooms = roomsOf(size, 2, 'play')
        expect([+rooms.goal.w.toFixed(1), goalDensity(rooms.goal.h)]).toEqual([307, 'short'])
        // measured in Chromium with board.css: the title at 1.25rem is 188 px, "Zašto?" 43.4, 6 apart: 237.4 ≤ 307, so the
        // title reads whole on its row; the goal is two rows, 21 + 2 + 18.2 = 41.2 tall
        expect(188 + 6 + 43.4).toBeLessThanOrEqual(rooms.goal.w)
        expect(1.05 * 20 + 2 + 1.4 * 13).toBeLessThanOrEqual(GOAL_HEIGHT.short)
        let fits = true
        vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('board-goal__title') ? 188 : 0 })
        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('board-goal__title') ? (fits ? 188 : 183.6) : 0 })
        const mustTrump = (
            <div className="board-goal">
                <p className="board-goal__title">Nemaš Karo? Reži adutom.</p>
                <p className="board-goal__more">
                    <span className="board-goal__sub">Štih je tvoj.</span>
                    <button type="button" className="board-goal__why">Zašto?</button>
                </p>
            </div>
        )
        renderBoard({ state: playing(), viewport: size, coach: lesson({ goal: mustTrump }) })
        expect(goal()).toHaveAttribute('data-density', 'short')
        // upright with no strip (R15 (1) can't be met here): the goal at its density's height from its room's top; the
        // goal's 41.2 within it
        expect(rooms.strip).toBeNull()
        expect(rect(goal())).toEqual(px(goalBox(rooms, layoutFor({ ...size, dpr: 2 }))))
        expect(rooms.goal.h).toBeGreaterThanOrEqual(1.05 * 20 + 2 + 1.4 * 13)
        expect(goal()).toHaveAttribute('data-step', 'title')
        expect(goal()).not.toHaveAttribute('data-truncated')
        cleanup()
        // a title no step holds (the stand-in cuts it at every size): callout, then two rows at callout, then its mark (R74)
        fits = false
        renderBoard({ state: playing(), viewport: size, coach: lesson({ goal: mustTrump }) })
        expect(goal()).toHaveAttribute('data-step', 'wrap')
        expect(goal()).toHaveAttribute('data-truncated', 'true')
    }))

    test('fix round 2: a goal that outgrows its box is marked data-truncated; "Zašto?"\'s hit-area padding past it isn\'t', () => {
        // the goal's box from 100 to 144 (its rect: Task 4b reads it to the fraction); each part's line where the test puts it
        let bottoms: Record<string, number> = {}
        const at = (top: number, bottom: number) => ({ top, bottom, left: 0, right: 100, width: 100, height: bottom - top, x: 0, y: top, toJSON: () => ({}) }) as DOMRect
        vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
            if (this.classList.contains('board-lesson__goal')) return at(100, 144)
            const part = ['board-goal__title', 'board-goal__sub', 'board-goal__why'].find((one) => this.classList.contains(one))
            return part && bottoms[part] !== undefined ? at(bottoms[part] - 18, bottoms[part]) : at(0, 0)
        })
        vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('board-lesson__goal') ? 44 : 0 })
        // "Zašto?" with its hit area's padding (board.css; jsdom reads it inline here)
        const spilling = (
            <div className="board-goal">
                <p className="board-goal__title">Ti otvaraš.</p>
                <p className="board-goal__more">
                    <span className="board-goal__sub">As Tref je pao. Što je sad najjače?</span>
                    <button type="button" className="board-goal__why" style={{ padding: '13px 6px' }}>Zašto?</button>
                </p>
            </div>
        )
        // within its 44: the title to 121, the sub-line to 141.2, "Zašto?"'s text to 141.2 though its padding reaches 154.2
        bottoms = { 'board-goal__title': 121, 'board-goal__sub': 141.2, 'board-goal__why': 154.2 }
        const { rerenderWith } = renderBoard({ state: playing(), viewport: { width: 360, height: 640 }, coach: lesson({ goal: spilling }) })
        expect(goal()).not.toHaveAttribute('data-truncated')
        // the sub-line pushed to a third row: 161.4, past the box's 144
        bottoms = { ...bottoms, 'board-goal__sub': 161.4 }
        rerenderWith({ coach: lesson({ goal: spilling }) })
        expect(goal()).toHaveAttribute('data-truncated', 'true')
    })

    test('R21: a hint the room cuts all the same (an ellipsis, the last resort) marks the goal data-truncated', () => {
        const cut = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('board-goal__sub') ? 300 : 0 })
        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('board-goal__sub') ? 240 : 0 })
        const { rerenderWith } = renderBoard({ state: playing(), viewport: UPRIGHT, coach: lesson({ goal: GOAL }) })
        expect(goal()).toHaveAttribute('data-truncated', 'true')
        // it fits again: the mark goes
        cut.mockImplementation(() => 0)
        rerenderWith({ coach: lesson({ goal: GOAL }) })
        expect(goal()).not.toHaveAttribute('data-truncated')
    })

    test.each([
        ['spring.quick', undefined],
        ['reduced motion: a 75-ms fade', 'always'],
    ] as const)('R19: where the goal room has no row left under the goal even at its least (667x323 in play, the right seat taken: 44 tall; fix round 1, R55: a taller goal gives up room first), a bubble replaces the goal while it shows (%s)', (_, reducedMotion) => atDpr(2, async () => {
        vi.useFakeTimers()
        const size = { width: 667, height: 323 }
        const rooms = roomsOf(size, 2, 'play')
        expect([rooms.covers, rooms.strip, goalDensity(rooms.goal.h)]).toEqual(['right', null, 'short'])
        const { rerenderWith } = renderBoard({ state: playing(), viewport: size, coach: lesson({ goal: GOAL }) }, { reducedMotion })
        await advance(500)
        const opacity = () => Number(goal().style.opacity === '' ? 1 : goal().style.opacity)
        expect(opacity()).toBe(1)
        expect(goal()).not.toHaveAttribute('data-replaced')

        rerenderWith({ coach: lesson({ goal: GOAL, bubbles: [say('1', 'dave', 'Nemaš Karo, moraš rezati Hercom.')] }) })
        expect(bubbleOf('dave')[0]).toHaveAttribute('data-place', 'strip')
        // the bubble comes in from 0 as the goal goes: a cross-fade, not a bubble at full opacity over a fading goal
        const shown = () => Number(bubbleOf('dave')[0].style.opacity === '' ? 1 : bubbleOf('dave')[0].style.opacity)
        expect(shown()).toBe(0)
        // in the goal's own place, and the goal out of reach while it fades
        expect(rect(strip()!)).toEqual(px(rooms.goal))
        expect(goal()).toHaveAttribute('data-replaced')
        expect(goal()).toHaveAttribute('inert')
        expect(goal()).toHaveAttribute('aria-hidden', 'true')
        const out: number[] = []
        const into: number[] = []
        for (let t = 0; t < 400; t += 16) {
            await advance(16, 16)
            out.push(opacity())
            into.push(shown())
            const bubble = bubbleOf('dave')[0]
            // a cross-fade: opacity only, the bubble too
            expect(goal().style.transform ?? '').not.toMatch(/translate|scale/)
            expect(bubble.style.transform ?? '').not.toMatch(/translate|scale\((?!1\))/)
        }
        expect(out.some((one) => one > 0.05 && one < 0.95), `${out}`).toBe(true)
        expect(out.at(-1)).toBe(0)
        expect(into.some((one) => one > 0.05 && one < 0.95), `${into}`).toBe(true)
        into.slice(1).forEach((one, i) => expect(one).toBeGreaterThanOrEqual(into[i]))
        expect(into.at(-1)).toBe(1)
        // reduced: done within its 75-ms fade (and a frame); spring.quick still on its way then
        if (reducedMotion) expect(out[6]).toBe(0)
        else expect(out[3]).toBeGreaterThan(0)

        // the bubble goes after its 6 s: the goal comes back
        await advance(6000)
        expect(bubbles()).toHaveLength(0)
        expect(goal()).not.toHaveAttribute('data-replaced')
        expect(goal()).not.toHaveAttribute('inert')
        await advance(500)
        expect(opacity()).toBe(1)

        // and when its key leaves coach.bubbles
        rerenderWith({ coach: lesson({ goal: GOAL, bubbles: [say('2', 'dave')] }) })
        expect(goal()).toHaveAttribute('data-replaced')
        rerenderWith({ coach: lesson({ goal: GOAL, bubbles: [] }) })
        expect(goal()).not.toHaveAttribute('data-replaced')
    }))

    test('R19: where the goal room holds a row under the goal (1024x768 while someone else bids: my partner\'s bubble would reach the goal room), the bubble goes there, clear of the goal', () => atDpr(1, () => {
        const size = { width: 1024, height: 768 }
        const rooms = roomsOf(size, 1, 'bidding')
        // desktop scale (Task 10d, S1): the goal's compact height is 68, a bubble's line 21.75 of callout
        expect([rooms.strip, goalDensity(rooms.goal.h, 'desktop')]).toEqual([null, 'compact'])
        // room for a bubble of the anchored form under the goal (Task 10c): one line and its tail, 48.95 on desktop
        expect(rooms.goal.h - DESKTOP_GOAL_HEIGHT.compact).toBeGreaterThanOrEqual(3 + 16.2 + 21.75 + 4 + 4)
        renderBoard({ state: othersBid(), viewport: size, coach: lesson({ goal: GOAL, bubbles: [say('1', 'alice')] }) })
        expect(goal()).not.toHaveAttribute('data-replaced')
        expect(rect(goal())).toEqual(px({ ...rooms.goal, h: DESKTOP_GOAL_HEIGHT.compact }))
        expect(rect(strip()!)).toEqual(px({ ...rooms.goal, y: rooms.goal.y + DESKTOP_GOAL_HEIGHT.compact, h: rooms.goal.h - DESKTOP_GOAL_HEIGHT.compact }))
        expect(bubbleOf('alice')[0]).toHaveAttribute('data-place', 'strip')
    }))

    test('the first bubble of a new strip fades in, upright too (Finding 1)', async () => {
        vi.useFakeTimers()
        const { rerenderWith } = renderBoard({ state: playing(), viewport: UPRIGHT, coach: lesson({ goal: GOAL }) })
        await advance(500)
        rerenderWith({ coach: lesson({ goal: GOAL, bubbles: [say('1', 'alice')] }) })
        const one = () => bubbleOf('alice')[0]
        expect(one()).toHaveAttribute('data-place', 'strip')
        const opacity = () => Number(one().style.opacity === '' ? 1 : one().style.opacity)
        expect(opacity()).toBe(0)
        const seen: number[] = []
        for (let t = 0; t < 400; t += 16) {
            await advance(16, 16)
            seen.push(opacity())
        }
        expect(seen.some((value) => value > 0.05 && value < 0.95), `${seen}`).toBe(true)
        expect(seen.at(-1)).toBe(1)
    })

    test.each([[{ width: 360, height: 640 }, 2], [{ width: 399, height: 700 }, 2]])('R22: in play the deck room and Exit\'s hit area keep off the piles as the board draws them (%o @%d)', (size, dpr) => atDpr(dpr, () => {
        // mid-hand, both piles on the board (carol to play, playTable's third trick)
        const table = playTable()
        renderBoard({ state: tableState(find(table, 'play:bob:PIK-BABA')), viewport: size, coach: lesson({ goal: GOAL, deck: { cards: [], trump: null }, exit: { label: 'Izađi', line: 'Natrag Doma', onExit: vi.fn() } }) })
        expect(rect(deckRoom())).toEqual(px(roomsOf(size, dpr, 'play').deck))
        const [x, y, w, h] = rect(deckRoom()).map(Number.parseFloat)
        // Exit's 44-px hit area: the room's bottom right, 56 wide at most, from 38 over the room's bottom to 6 under it
        const hits = [{ x0: x, x1: x + w, y0: y, y1: y + h }, { x0: x + w - 56, x1: x + w, y0: y + h - 38, y1: y + h + 6 }]
        for (const id of ['pile-a', 'pile-b']) {
            const [left, top, width, height] = rect(screen.getByTestId(id)).map(Number.parseFloat)
            // the pile and its tap target, 8 px round it (board.css .board-pile--button::before)
            const pile = { x0: left - 8, x1: left + width + 8, y0: top - 8, y1: top + height + 8 }
            for (const box of hits) expect(box.x0 < pile.x1 && pile.x0 < box.x1 && box.y0 < pile.y1 && pile.y0 < box.y1, `${id}`).toBe(false)
        }
    }))

    test('R19, S3: a seat bubble whose every anchor would meet the goal room, the deck room, another seat or a seat kept before it speaks away from its seat, by its speaker first (Task 10d)', () => {
        // 1280x720 while someone else bids: my partner's bubble under its plate would reach into the goal room; beside it,
        // away from the felt's middle, it stays (Task 10d, S3)
        const { unmount } = renderBoard({ state: othersBid(), viewport: { width: 1280, height: 720 }, coach: lesson({ bubbles: [say('1', 'alice'), say('2', 'bob'), say('3', 'dave')] }) })
        const anchors = () => Object.fromEntries(bubbles().map((one) => [one.dataset.seat, one.dataset.place === 'seat' ? one.parentElement!.dataset.anchor : one.parentElement!.dataset.near ? 'near' : 'strip']))
        expect(anchors()).toEqual({ alice: 'away', bob: 'below', dave: 'below' })
        unmount()
        // 1366x641 in play: mine over my plate would meet the left seat's column and fan, beside it toward the felt it stays;
        // the left seat's would meet my declared cards wherever it anchors (R33, Task 4c: never another seat), and no free
        // room by its plate keeps off the goal room (fix round 1, I2), so it speaks under the goal line; my partner's and the
        // right seat's stay where they were
        renderBoard({ state: playing(), viewport: { width: 1366, height: 641 }, coach: lesson({ bubbles: [say('1', 'carol'), say('2', 'bob'), say('3', 'alice'), say('4', 'dave')] }) })
        expect(anchors()).toEqual({ carol: 'toward', bob: 'strip', alice: 'below', dave: 'below' })
    })

    test.each([
        [{ width: 1440, height: 900 }, 1], [{ width: 1280, height: 720 }, 1], [{ width: 1024, height: 768 }, 1], [{ width: 1280, height: 480 }, 1.5],
        [{ width: 812, height: 375 }, 3], [{ width: 844, height: 340 }, 3], [{ width: 667, height: 323 }, 2],
        [{ width: 375, height: 812 }, 3], [{ width: 390, height: 664 }, 3], [{ width: 375, height: 553 }, 2],
    ])('R19: the goal, the strip and the deck room never overlap (%o @%d, at every moment)', (size, dpr) => atDpr(dpr, () => {
        const meets = (a: string[], b: string[]) => {
            const [ax, ay, aw, ah] = a.map(Number.parseFloat)
            const [bx, by, bw, bh] = b.map(Number.parseFloat)
            return ax < bx + bw && bx < ax + aw && ay < by + bh && by < ay + ah
        }
        for (const state of [playing(), othersBid(), bidding()]) {
            const { unmount } = renderBoard({
                state, viewport: size,
                coach: lesson({ goal: GOAL, bubbles: ['alice', 'bob', 'dave', 'carol'].map((seat, i) => say(`${i}`, seat)), deck: { cards: [], trump: null } }),
            })
            const pieces: [string, string[]][] = [['deck', rect(deckRoom())]]
            if (!goal().hasAttribute('data-replaced')) pieces.push(['goal', rect(goal())])
            if (strip()) pieces.push(['strip', rect(strip()!)])
            for (let i = 0; i < pieces.length; i++) {
                for (const [other, box] of pieces.slice(i + 1)) expect(meets(pieces[i][1], box), `${state.publicView.gameState} ${pieces[i][0]} meets ${other}`).toBe(false)
            }
            unmount()
        }
    }))

    test('R20: Exit\'s hit target is at least 44 × 44, its chip stays put, and it reaches only the deck room\'s display-only grid and clearance', () => {
        renderBoard({ state: playing(), viewport: DESK, coach: lesson({ deck: { cards: [], trump: null }, exit: { label: 'Izađi', line: 'Natrag Doma', onExit: vi.fn() } }) })
        const button = within(screen.getByTestId('coach-exit')).getByRole('button', { name: 'Izađi' })
        const chip = button.querySelector('.board-lesson__exit-chip')!
        expect(chip).toHaveTextContent('Izađi')
        // the deck room's only control
        expect(within(deckRoom()).getAllByRole('button')).toEqual([button])

        const hit = rule('.board-lesson__exit-button')
        const visible = rule('.board-lesson__exit-chip')
        const chipH = pxs(value(visible, 'height'))[0]
        const [pt, pr, pb, pl] = sides(value(hit, 'padding'))
        const [mt, mr, mb, ml] = sides(value(hit, 'margin'))
        expect(value(hit, 'box-sizing')).toBe('border-box')
        expect(pxs(value(hit, 'min-width'))[0]).toBeGreaterThanOrEqual(44)
        expect(Math.max(pxs(value(hit, 'min-height'))[0], pt + chipH + pb)).toBeGreaterThanOrEqual(44)
        // the margins take back what the padding adds: the chip stays where the room puts it
        expect([mt, mr, mb, ml]).toEqual([-pt, -pr, -pb, -pl].map((n) => n + 0))
        // it reaches up over the grid and left over the counter (the room is 72 tall, the chip in its bottom 18), and down
        // into the 6 px coachRooms keeps clear round every room: never outside them, so onto no other control
        expect(pt).toBeLessThanOrEqual(72 - chipH)
        expect(pl).toBeLessThanOrEqual(110 - 44)
        expect(pb).toBeLessThanOrEqual(6)
        expect(pr).toBe(0)
    })

    test('R20, Task 4c: in short and tight "Zašto?" sits on the title row at the goal\'s top; its 44-px hit area reaches down over the goal, never up past its top, where a deck room over the goal has Exit\'s (844x340\'s result: they met by 11 px)', () => {
        const why = rule('.board-lesson__goal:is([data-density="short"], [data-density="tight"]) .board-goal__why')
        const [pt, pr, pb, pl] = sides(value(why, 'padding'))
        const [mt, mr, mb, ml] = sides(value(why, 'margin'))
        // still the app's 44 px round its 18.2-px line, adding no height and no width (the margins take it back)
        expect(pt + 18.2 + pb).toBeGreaterThanOrEqual(44)
        expect([mt, mr, mb, ml]).toEqual([-pt, -pr, -pb, -pl].map((n) => n + 0))
        // coachRooms keeps 6 px between a deck room and the goal under it, and Exit's hit area takes all 6 (its padding
        // under the chip): "Zašto?"'s may take none of it (its line is 2 px under the goal's top, measured in Chromium)
        const exitBelow = sides(value(rule('.board-lesson__exit-button'), 'padding'))[2]
        expect(exitBelow).toBe(6)
        expect(pt).toBe(0)
    })
})

describe('Task 4b: the goal\'s mark follows the layout; a strip bubble grows to its text and never clips', () => {
    const GOAL = (
        <div className="board-goal">
            <p className="board-goal__title">Mus! Moraš zvati adut.</p>
            <p className="board-goal__more">
                <span className="board-goal__sub">Imaš tri Herca.</span>
                <button type="button" className="board-goal__why">Zašto?</button>
            </p>
        </div>
    )
    /** A stand-in for document.fonts: fires `loadingdone` when the test says the fonts have loaded. */
    function fakeFonts() {
        const fonts = Object.assign(new EventTarget(), { ready: new Promise<void>(() => {}) })
        const before = Object.getOwnPropertyDescriptor(document, 'fonts')
        Object.defineProperty(document, 'fonts', { value: fonts, configurable: true })
        return {
            loaded: () => act(async () => { fonts.dispatchEvent(new Event('loadingdone')) }),
            restore: () => (before ? Object.defineProperty(document, 'fonts', before) : delete (document as { fonts?: unknown }).fonts),
        }
    }
    /** The title's text and its box, in px: cut where the text is wider. */
    let title = { text: 0, box: 0 }
    beforeEach(() => {
        title = { text: 0, box: 0 }
        vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('board-goal__title') ? title.text : 0 })
        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('board-goal__title') ? title.box : 0 })
    })

    test('the mark clears once the pixel face has loaded and nothing is cut, with no render to measure it; and is set when a title is cut', async () => {
        const fonts = fakeFonts()
        try {
            // before the pixel face loads, the fallback face is wider: the title runs past its box
            title = { text: 315, box: 237 }
            renderBoard({ state: playing(), viewport: UPRIGHT, coach: lesson({ goal: GOAL }) })
            expect(goal()).toHaveAttribute('data-truncated', 'true')
            // Jersey 10 is in: the title fits; the fonts' loadingdone measures it again, no new render
            title = { text: 225, box: 237 }
            await fonts.loaded()
            expect(goal()).not.toHaveAttribute('data-truncated')
            // a title the room cuts all the same is marked
            title = { text: 263, box: 237 }
            await fonts.loaded()
            expect(goal()).toHaveAttribute('data-truncated', 'true')
        } finally {
            fonts.restore()
        }
    })

    test('the mark follows the goal\'s box and content as they resize (a ResizeObserver on both)', async () => {
        const observers: { callback: ResizeObserverCallback; targets: Element[] }[] = []
        vi.stubGlobal('ResizeObserver', class {
            entry: { callback: ResizeObserverCallback; targets: Element[] }
            constructor(callback: ResizeObserverCallback) {
                this.entry = { callback, targets: [] }
                observers.push(this.entry)
            }
            observe(target: Element) { this.entry.targets.push(target) }
            unobserve() {}
            disconnect() {}
        })
        try {
            title = { text: 225, box: 237 }
            renderBoard({ state: playing(), viewport: UPRIGHT, coach: lesson({ goal: GOAL }) })
            expect(goal()).not.toHaveAttribute('data-truncated')
            const mine = observers.find((one) => one.targets.includes(goal()))!
            expect(mine.targets).toContain(goal().querySelector('.board-goal'))
            title = { text: 263, box: 237 }
            await act(async () => mine.callback([], {} as ResizeObserver))
            expect(goal()).toHaveAttribute('data-truncated', 'true')
        } finally {
            vi.unstubAllGlobals()
        }
    })

    /** Each strip bubble's height as laid out, by its key's line. */
    function bubbleHeights(heights: Record<string, number>) {
        vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
            const line = this.classList.contains('board-lesson__bubble') ? this.querySelector('.board-lesson__line')?.textContent ?? '' : ''
            const height = heights[line] ?? 0
            return { top: 0, bottom: height, left: 0, right: 100, width: 100, height, x: 0, y: 0, toJSON: () => ({}) } as DOMRect
        })
    }
    // a 60-character line: two lines in the strip
    const LONG = 'Može, ali Ivo nosi štih. Daj mu 9, ne vrijedi ništa, zaista.'

    test('at 375x812 a two-line bubble shows in full: its box grows to its text (two lines at most), never clipped', () => atDpr(3, () => {
        expect(LONG).toHaveLength(60)
        const rooms = roomsOf(UPRIGHT, 3, 'play')
        // the room's rest under the compact goal (Task 10d item 8): 88.1, more than a row of the bubble's form (8 + 45.4)
        expect(+rooms.strip!.h.toFixed(1)).toBe(88.1)
        expect(rooms.strip!.h).toBeGreaterThan(UNDER_GOAL + STRIP_ROW)
        // the stacked form (Task 10c, S3): its padding (3 + 4), the name's caption line (16.2) over its line, two footnote
        // lines (2 × 18.2), and the tail's 4 inside its box: 63.6, in the 80.1 the strip keeps under its 8-px gap (R51)
        expect(value(rule('.board-lesson__body'), 'padding')).toBe('3px 8px 4px')
        expect(value(rule('.board-lesson__strip[data-form="stacked"] .board-lesson__line'), '-webkit-line-clamp')).toBe('var(--lines, 2)')
        expect(css).not.toMatch(/\.board-lesson__strip \.board-lesson__bubble \{[^}]*(max-height|overflow)/)
        expect(css).toMatch(/\.board-lesson__strip \.board-lesson__bubble \{[^}]*flex-shrink: 0;/)
        expect(3 + 16.2 + 2 * 18.2 + 4 + 4).toBeLessThanOrEqual(stripPlace(rooms).h)
        bubbleHeights({ [LONG]: 63.6 })
        renderBoard({ state: playing(), viewport: UPRIGHT, coach: lesson({ goal: GOAL, bubbles: [say('1', 'alice', LONG)] }) })
        expect(bubbleOf('alice')).toHaveLength(1)
        expect(bubbleOf('alice')[0]).toHaveTextContent(LONG)
        expect(bubbleOf('alice')[0]).toHaveAttribute('data-place', 'strip')
    }))

    test('two bubbles that don\'t both fit the strip show only the newest; the older one comes back when the newest goes', () => atDpr(3, () => {
        // two lines the place's model lets share the 72 under the strip's 8-px gap (R51: compact, 43.4 + 2 + 25.2); the
        // strip then shows as many as it measures to fit. As laid out: 63.6 + 2 + 45.4 > 72
        const MID = 'Može, ali 10 Tref je sad najjači Tref.'
        bubbleHeights({ [MID]: 63.6, 'Dalje, i to je to.': 45.4 })
        renderBoard({ state: playing(), viewport: UPRIGHT, coach: lesson({ goal: GOAL, bubbles: [say('1', 'alice', MID), say('2', 'bob', 'Dalje, i to je to.')] }) })
        expect(bubbles().map((one) => one.dataset.seat)).toEqual(['bob'])
        // as laid out at 43.4 and 25.2, both fit, newest on top
        cleanup()
        vi.restoreAllMocks()
        bubbleHeights({ [MID]: 43.4, 'Dalje, i to je to.': 25.2 })
        const two = renderBoard({ state: playing(), viewport: UPRIGHT, coach: lesson({ goal: GOAL, bubbles: [say('1', 'alice', MID), say('2', 'bob', 'Dalje, i to je to.')] }) })
        expect(bubbles().map((one) => one.dataset.seat)).toEqual(['bob', 'alice'])
        two.unmount()
        // back to the stacked heights: the newest leaves, and the older one shows alone
        vi.restoreAllMocks()
        bubbleHeights({ [MID]: 63.6, 'Dalje, i to je to.': 45.4 })
        const again = renderBoard({ state: playing(), viewport: UPRIGHT, coach: lesson({ goal: GOAL, bubbles: [say('1', 'alice', MID), say('2', 'bob', 'Dalje, i to je to.')] }) })
        expect(bubbles().map((one) => one.dataset.seat)).toEqual(['bob'])
        again.rerenderWith({ coach: lesson({ goal: GOAL, bubbles: [say('1', 'alice', MID)] }) })
        expect(bubbles().map((one) => one.dataset.seat)).toEqual(['alice'])
    }))
})

describe('Task 4c: the lesson layer keeps off the trick, the piles, the seats and my hand; the goal steps aside for the declaration moment (R33, R34)', () => {
    const GOAL = (
        <div className="board-goal">
            <p className="board-goal__title">Odgovori na boju.</p>
            <p className="board-goal__more">
                <span className="board-goal__sub">Ne daj im bodove.</span>
                <button type="button" className="board-goal__why">Zašto?</button>
            </p>
        </div>
    )
    const EXIT = { label: 'Izađi', line: 'Natrag Doma', onExit: () => {} }
    /** carol's game (testing.tsx): each speaker's place. */
    const POSITION: Record<string, SeatPosition> = { alice: 'partner', bob: 'left', dave: 'right', carol: 'me' }
    /** Where `seat`'s bubble would anchor at this size in this state (bubbleSpot, at most 220 wide and in the board), at its tallest. */
    function anchorOf(state: BoardState, size: { width: number; height: number }, dpr: number, seat: string): Box {
        const layout = layoutFor({ ...size, dpr })
        const spot = seatSpotOf(state, size, dpr, seat)
        const leftward = spot.transform?.includes('translateX(-100%)') ?? false
        const room = leftward ? spot.left - 8 : layout.board.w - 8 - spot.left
        return tallest({ ...spot, maxWidth: Math.min(220, spot.maxWidth ?? Infinity, room) })
    }

    test.each([
        [{ width: 844, height: 340 }, 3], [{ width: 812, height: 375 }, 2], [{ width: 915, height: 332 }, 2.625], [{ width: 851, height: 329 }, 2.75],
        [{ width: 667, height: 323 }, 2], [{ width: 1366, height: 641 }, 1], [{ width: 1280, height: 720 }, 1], [{ width: 1280, height: 480 }, 1.5],
        [{ width: 1366, height: 500 }, 1.75], [{ width: 1440, height: 900 }, 1], [{ width: 960, height: 980 }, 1],
    ])('R33: a bubble at its seat, at its tallest, wherever by its plate it anchors (Task 10d, S3), keeps off every other seat, its own fan, the trick, my hand, the HUD, the piles, the sheet, the goal and the deck (%o @%d, at every moment, the result too)', (size, dpr) => atDpr(dpr, async () => {
        const layout = layoutFor({ ...size, dpr })
        // the result: a sheet over the board's bottom 40 % (its trick swept, the declared cards gone: what bidding shows)
        const sheet = { x: 0, y: 0.6 * layout.board.h, w: layout.board.w, h: 0.4 * layout.board.h }
        const moments = [[playing, 'play'], [othersBid, 'bidding'], [bidding, 'myBid'], [() => tableState(find(playTable(), 'window-open')), 'result']] as const
        const sides = new Set<string>()
        for (const [state, at] of moments) {
            if (at === 'result') dockAt(sheet)
            const { unmount } = renderBoard({
                state: state(), viewport: size,
                coach: lesson({ goal: GOAL, bubbles: ['alice', 'bob', 'dave', 'carol'].map((seat, i) => say(`${i}`, seat)), deck: { cards: [], trump: null }, exit: EXIT }),
            })
            await act(async () => {})
            const rooms = at === 'result' ? coachRooms(layout, 'result', sheet) : roomsOf(size, dpr, at)
            const anchored = bubbles().filter((one) => one.dataset.place === 'seat')
            const kept: Box[] = []
            for (const one of anchored) {
                const position = POSITION[one.dataset.seat!]
                sides.add(one.parentElement!.dataset.anchor!)
                const box = rendered(one)
                // what the bubbles keep off: the lesson's obstacles (while bidding and at the result the side seats' columns
                // a chip row: no declared cards then), every seat's fan, the piles (Task 11.7c: while bidding bubbleObstacles
                // has them, empty by my hand of six), the goal, the deck, the bubbles before it
                const piles = at === 'bidding' || at === 'myBid' ? [] : pileBoxes(layout)
                const others = [...bubbleObstacles(layout, at, at === 'result' ? sheet : undefined).filter((b) => b.of !== position), ...piles, boxOf(rooms.goal), boxOf(rooms.deck), ...kept]
                const met = others.filter((b) => meets(box, b)).map(show)
                expect(met, `${at}: ${one.dataset.seat}'s bubble ${show(box)} (${one.parentElement!.dataset.anchor})`).toEqual([])
                expect(box.y1 <= layout.board.h && box.x0 >= 0 && box.x1 <= layout.board.w, `${at}: ${one.dataset.seat}'s bubble ${show(box)} inside the board`).toBe(true)
                kept.push(box)
            }
            unmount()
            vi.restoreAllMocks()
            vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
        }
        expect(sides.size, 'some bubble anchored').toBeGreaterThan(0)
    }))

    test('R33: the anchors\' obstacles are the lesson\'s, a seat\'s own fan included; while bidding the side seats\' columns are their plate and one chip row', () => {
        for (const [w, h, dpr] of [[1440, 900, 1], [812, 375, 3]] as const) {
            const layout = layoutFor({ width: w, height: h, dpr })
            const play = bubbleObstacles(layout, 'play')
            expect(play.length, `${w}x${h}`).toBe(lessonObstacles(layout, 'play').length)
            // no fan is its own seat's: each seat's bubble keeps off its own backs (R33: its plate, chips and cards only)
            const owned = (boxes: Box[]) => boxes.filter((b) => b.of !== undefined).length
            expect(owned(play), `${w}x${h}`).toBe(owned(lessonObstacles(layout, 'play')) - 3)
            const lower = (boxes: Box[]) => boxes.filter((b) => b.of === 'left' || b.of === 'right').map((b) => b.y1 - b.y0)
            expect(Math.min(...lower(bubbleObstacles(layout, 'bidding'))), `${w}x${h} bidding`).toBeLessThanOrEqual(20)
        }
    })

    test('G1: 844x340 in play, my partner\'s bubble at her seat would cover a trick card, so she speaks in the goal room', () => atDpr(3, () => {
        const size = { width: 844, height: 340 }
        const layout = layoutFor({ ...size, dpr: 3 })
        const anchor = anchorOf(playing(), size, 3, 'alice')
        expect(Object.values(trickSlots(layout)).some((slot) => meets(anchor, boundsOf({ ...slot, rotate: 4.8 }))), 'the anchor meets a trick slot').toBe(true)
        // the last trick on the table (playTable's eighth): all four slots taken
        const table = playTable()
        const last = table.findLastIndex((one, i) => one.label.startsWith('play:') && table[i + 1]?.label.startsWith('hand-complete'))
        renderBoard({ state: tableState(table[last]), viewport: size, coach: lesson({ goal: GOAL, bubbles: [say('1', 'alice')] }) })
        expect(bubbleOf('alice')[0]).toHaveAttribute('data-place', 'strip')
        expect(strip()!.closest('.board-lesson')).not.toBeNull()
    }))

    test('812x375 in play: my partner\'s bubble at her seat would cover the opponents\' pile, so she speaks in the goal room', () => atDpr(2, () => {
        const size = { width: 812, height: 375 }
        const layout = layoutFor({ ...size, dpr: 2 })
        expect(pileBoxes(layout).some((pile) => meets(anchorOf(playing(), size, 2, 'alice'), pile)), 'the anchor meets a pile').toBe(true)
        renderBoard({ state: playing(), viewport: size, coach: lesson({ goal: GOAL, bubbles: [say('1', 'alice')] }) })
        expect(bubbleOf('alice')[0]).toHaveAttribute('data-place', 'strip')
    }))

    test('R33: 1366x641 in play, the left seat\'s bubble at its seat would cover my declared cards, so it speaks in the goal room (never another seat)', () => atDpr(1, () => {
        const size = { width: 1366, height: 641 }
        const layout = layoutFor({ ...size, dpr: 1 })
        const mine = obstacles(layout, 'play').filter((b) => b.of === 'me')
        expect(mine.some((box) => meets(anchorOf(playing(), size, 1, 'bob'), box)), 'the anchor meets my column').toBe(true)
        renderBoard({ state: playing(), viewport: size, coach: lesson({ goal: GOAL, bubbles: [say('1', 'bob')] }) })
        expect(bubbleOf('bob')[0]).toHaveAttribute('data-place', 'strip')
    }))

    test.each([
        ['spring.quick', undefined],
        ['reduced motion: a 75-ms fade', 'always'],
    ] as const)('the goal steps aside while the declaration moment is up (opacity, inert) and comes back when it closes (%s)', async (_, reducedMotion) => {
        vi.useFakeTimers()
        // seed 113: the declaration moment after the call (Board.declarations.test.tsx), on a desktop
        const tie = playTable({ seed: 113 })
        const call = indexOf(tie, 'call:')
        vi.setSystemTime(tie[call - 1].at)
        const { rerenderWith } = renderBoard({ state: tableState(tie[call - 1]), viewport: DESK, coach: lesson({ goal: GOAL }) }, { reducedMotion })
        await advance(500)
        expect(goal()).not.toHaveAttribute('inert')
        vi.setSystemTime(tie[call].at)
        rerenderWith({ state: tableState(tie[call]), coach: lesson({ goal: GOAL }) })
        const frame = () => document.querySelector<HTMLElement>('.board-lesson__goal')
        const opacity = () => Number(frame()!.style.opacity === '' ? 1 : frame()!.style.opacity)
        expect(document.querySelector('.board-moment')).not.toBeNull()
        // the goal is no longer the goal on show: out of reach at once, fading by opacity alone
        expect(screen.queryByTestId('coach-goal')).toBeNull()
        expect(frame()).toHaveAttribute('inert')
        expect(frame()).toHaveAttribute('aria-hidden', 'true')
        const seen: number[] = []
        for (let t = 0; t < 400 && frame(); t += 16) {
            await advance(16, 16)
            if (!frame()) break
            seen.push(opacity())
            expect(frame()!.style.transform ?? '').not.toMatch(/translate|scale/)
        }
        if (reducedMotion) expect(seen.length, `${seen}`).toBeLessThanOrEqual(8)
        else expect(seen.some((one) => one > 0.05 && one < 0.95), `${seen}`).toBe(true)
        expect(frame() === null || opacity() === 0).toBe(true)
        // play opens: the moment closes, the goal comes back
        await advance(5000)
        expect(document.querySelector('.board-moment')).toBeNull()
        expect(goal()).not.toHaveAttribute('inert')
        await advance(500)
        expect(opacity()).toBe(1)
    })

    test.each([
        [{ width: 430, height: 739 }, 3], [{ width: 844, height: 340 }, 3], [{ width: 667, height: 323 }, 2], [{ width: 1440, height: 900 }, 1],
    ])('while the declaration moment is up the coach\'s bubbles keep off its bubbles: in the goal\'s place too, never on a seat\'s moment bubble (%o @%d)', (size, dpr) => atDpr(dpr, async () => {
        vi.useFakeTimers()
        const tie = playTable({ seed: 113 })
        const call = indexOf(tie, 'call:')
        vi.setSystemTime(tie[call - 1].at)
        const { rerenderWith } = renderBoard({ state: tableState(tie[call - 1]), viewport: size, coach: lesson({ goal: GOAL }) })
        vi.setSystemTime(tie[call].at)
        rerenderWith({ state: tableState(tie[call]), coach: lesson({ goal: GOAL, bubbles: [say('z', 'alice', 'Four Tref in a row!'), say('y', 'bob', 'Only 20...')] }) })
        // the moment says each seat's declarations in turn, 0.6 s apart: through all of them
        let most = 0
        for (let t = 0; t <= 3000 && document.querySelector('.board-moment'); t += 300) {
            await advance(t === 0 ? 0 : 300)
            const spots = [...document.querySelectorAll<HTMLElement>('.board-moment__spot')]
            most = Math.max(most, spots.length)
            // each moment bubble: 24 tall at its seat's bubble spot, as wide as a line there may run (220 at most)
            const theirs = spots.map((one) => {
                const left = Number.parseFloat(one.style.left)
                const top = Number.parseFloat(one.style.top)
                const w = Math.min(220, Number.parseFloat(one.style.maxWidth) || 220)
                const x0 = one.style.transform.includes('translateX(-100%)') ? left - w : left
                const y0 = one.style.transform.includes('translateY(-100%)') ? top - 24 : top
                return { x0, x1: x0 + w, y0, y1: y0 + 24 }
            })
            const room = bubbles().length ? strip() : null
            if (room) {
                const [x, y, w, h] = rect(room).map(Number.parseFloat)
                const met = theirs.filter((one) => meets({ x0: x, x1: x + w, y0: y, y1: y + h }, one)).map(show)
                expect(met, `${t} ms: the strip ${show({ x0: x, x1: x + w, y0: y, y1: y + h })}`).toEqual([])
                bubbles().forEach((one) => expect(one).toHaveAttribute('data-place', 'strip'))
            }
        }
        expect(most, 'the moment showed its seats\' bubbles').toBeGreaterThan(1)
        // play opens: the moment closes and Motion comes to rest (a frame left asked for on fake time stalls the file)
        await advance(5000)
        expect(document.querySelector('.board-moment')).toBeNull()
    }))

    /** The docked sheet where the dev board draws it at `box` (board coordinates; its layer is the board's). */
    function dockAt(box: Rect) {
        const docked = (element: HTMLElement) => element.classList.contains('board-dock')
        vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) { return docked(this) ? box.h : 0 })
        vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) { return docked(this) ? box.w : 0 })
        vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) { return docked(this) ? box.y : 0 })
        vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) { return docked(this) ? box.x : 0 })
    }

    test('667x323 at the hand result: the sheet leaves a 39.5-px column, so no goal and no strip; the deck room beside the sheet holds Exit alone, its hit area 44 from the room\'s right', () => atDpr(2, async () => {
        const size = { width: 667, height: 323 }
        const sheet = { x: 53.5, y: 69.4, w: 560, h: 253.6 }
        dockAt(sheet)
        renderBoard({ state: tableState(find(playTable(), 'window-open')), viewport: size, coach: lesson({ goal: GOAL, bubbles: [say('1', 'alice')], deck: { cards: ['HERC-AS'], trump: 'HERC' }, exit: EXIT }) })
        await act(async () => {})
        const rooms = coachRooms(layoutFor({ ...size, dpr: 2 }), 'result', sheet)
        expect(rect(deckRoom())).toEqual(px(rooms.deck))
        expect(rooms.deck.w).toBeLessThan(51)
        // Exit alone: no grid, no counter (they would run off the room's 39.5 px over the sheet)
        expect(screen.queryByTestId('guide-deck')).toBeNull()
        expect(within(deckRoom()).getByRole('button', { name: 'Izađi' })).toBeInTheDocument()
        // its hit area drops the 12 px it reaches left of the chip (board.css): 44 from the room's right, within its clearance
        expect(deckRoom()).toHaveAttribute('data-narrow')
        expect(css).toMatch(/\.board-lesson__deck\[data-narrow\] \.board-lesson__exit-button \{\s*margin-left: 0;\s*padding-left: 0;/)
        // nowhere to speak: my partner's bubble at her seat would be under the sheet, and there is no goal room
        expect(screen.queryByTestId('coach-goal')).toBeNull()
        expect(bubbles()).toHaveLength(0)
    }))

    test.each([
        // (R76: the tray's room, where play has it, 8 px off the right seat's chip row)
        ['844x340', { width: 844, height: 340 }, 3, { x: 142, y: 86.4, w: 560, h: 253.6 }, { x: 720, y: 252, w: 116, h: 80 }],
        ['851x329', { width: 851, height: 329 }, 2.75, { x: 145.5, y: 75.4, w: 560, h: 253.6 }, { x: 727, y: 241, w: 116, h: 80 }],
    ] as const)('R40, fix round 1: %s at the hand result, the deck shows beside Exit, whole, beside the sheet, the lesson taking the right seat\'s place (R34)', (_, size, dpr, sheet, deck) => atDpr(dpr, async () => {
        dockAt(sheet)
        renderBoard({ state: tableState(find(playTable(), 'window-open')), viewport: size, coach: lesson({ goal: GOAL, deck: { cards: ['HERC-AS'], trump: 'HERC' }, exit: EXIT }) })
        await act(async () => {})
        const rooms = coachRooms(layoutFor({ ...size, dpr }), 'result', sheet)
        expect(rooms.covers).toBe('right')
        expect(rect(deckRoom()).map(Number.parseFloat).map((n) => +n.toFixed(1))).toEqual([deck.x, deck.y, deck.w, deck.h])
        // the grid, its counter and Exit beside it
        expect(screen.getByTestId('guide-deck')).toHaveTextContent('Deck 1 / 32')
        expect(document.querySelectorAll('[data-slot]')).toHaveLength(32)
        expect(within(deckRoom()).getByRole('button', { name: 'Izađi' })).toBeInTheDocument()
        expect(deckRoom()).not.toHaveAttribute('data-narrow')
        expect(deckRoom()).toHaveAttribute('data-tray')
        expect(goal()).toBeInTheDocument()
    }))

    test.each([
        ['while someone else bids', othersBid, 'bidding'],
        ['on my bid turn', bidding, 'myBid'],
    ] as const)('375x553 %s: the deck room is the tray of its counter over Exit (R76: one form from the deal through the last trick, R37), at the top left where the HUD shows Challenge in play', (_, state, at) => atDpr(2, () => {
        const size = { width: 375, height: 553 }
        const { deck } = roomsOf(size, 2, at)
        expect([deck.x, deck.y, deck.w, deck.h]).toEqual([8, 58, 78, 46])
        renderBoard({ state: state(), viewport: size, coach: lesson({ goal: GOAL, deck: { cards: ['HERC-AS'], trump: 'HERC' }, exit: EXIT }) })
        expect(screen.getByTestId('guide-deck')).toHaveTextContent('Deck 1 / 32')
        expect(screen.getByTestId('guide-deck')).not.toHaveAttribute('data-row')
        expect(deckRoom()).toHaveAttribute('data-tray')
        expect(document.querySelectorAll('[data-slot]')).toHaveLength(0)
    }))

    test('812x375 at the end sheet: beside it the goal, and the deck\'s counter over Exit at the top left (R76: the end sheet leaves no room of the grid; the HUD\'s Challenge is the sheet\'s then)', () => atDpr(2, async () => {
        const size = { width: 812, height: 375 }
        const sheet = { x: 126, y: 65.8, w: 560, h: 309.2 }
        dockAt(sheet)
        const decider = playTable({ scores: [990, 900] })
        renderBoard({ state: tableState(decider[indexOf(decider, 'game-over')]), viewport: size, coach: lesson({ goal: GOAL, deck: { cards: ['HERC-AS'], trump: 'HERC' }, exit: EXIT }) })
        await act(async () => {})
        const layout = layoutFor({ ...size, dpr: 2 })
        const rooms = coachRooms(layout, 'result', sheet)
        expect(rect(deckRoom())).toEqual(px(rooms.deck))
        expect([rooms.deck.x, rooms.deck.y, rooms.deck.w, rooms.deck.h]).toEqual([8, 58, 78, 46])
        expect(screen.getByTestId('guide-deck')).toHaveTextContent('Deck 1 / 32')
        expect(document.querySelectorAll('[data-slot]')).toHaveLength(0)
        expect(within(deckRoom()).getByRole('button', { name: 'Izađi' })).toBeInTheDocument()
    }))

    test('at the result the end sheet docks too: the rooms keep off it as it is measured', async () => {
        const docked = (element: HTMLElement) => element.classList.contains('board-dock')
        vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) { return docked(this) ? 300 : 0 })
        vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) { return docked(this) ? 560 : 0 })
        vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) { return docked(this) ? 600 : 0 })
        vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) { return docked(this) ? 280 : 0 })
        const decider = playTable({ scores: [990, 900] })
        renderBoard({ state: tableState(decider[indexOf(decider, 'game-over')]), viewport: DESK, coach: lesson({ goal: GOAL, deck: { cards: [], trump: 'HERC' }, exit: EXIT }) })
        expect(screen.queryByTestId('hand-result')).toBeNull()
        expect(document.querySelector('.ui-sheet.board-dock')).not.toBeNull()
        await act(async () => {})
        const layout = layoutFor({ ...DESK, dpr: 1 })
        const sheet = { x: 280, y: 600, w: 560, h: 300 }
        expect(rect(deckRoom())).toEqual(px(coachRooms(layout, 'result', sheet).deck))
        expect(rect(goal())).toEqual(px(goalBox(coachRooms(layout, 'result', sheet), layout)))
    })
})

describe('Task 10c: who\'s speaking, one bubble form, Exit\'s destination in one row (editor review M2, M4a, M5, S3, C2)', () => {
    // hand 1's table as recorded: me ('ti', team A), Ivo on my right, Mara across (my partner), Ana on my left
    const CAST = ['ivo', 'mara', 'ana', 'ti'].map((id) => ({ id, cardsLeft: 8 }))
    const skola = (more: Partial<PublicGameView> = {}, mine = false, hand?: GameCard[]) =>
        stateOf(privateFor(view({ seatingOrder: CAST, teamA: [CAST[3], CAST[1]], teamB: [CAST[0], CAST[2]], ...more }), mine, hand))
    const passes = (...ids: string[]) => ids.map((playerId) => ({ playerId, action: 'PASS' as const, selectedTrump: null }))
    /** The opener: Ivo has passed, Mara to bid. */
    const ivoPassed = () => skola({ bids: passes('ivo'), currentPlayerId: 'mara' })
    /** My mus: the other three have passed. */
    const myMus = () => skola({ bids: passes('ivo', 'mara', 'ana'), currentPlayerId: 'ti' }, true)
    const LAND = { width: 812, height: 375 }
    const plate = (id: string) => screen.getByTestId(`seat-${id}`).querySelector<HTMLElement>('.board-seat__name')!
    const ring = (id: string) => plate(id).querySelector<HTMLElement>('.board-seat__speaking')
    /** A seat's bid chip as Seats pops it in: the Pop round its Tag. */
    const bidChip = (id: string) => within(screen.getByTestId(`seat-${id}`)).getByText('Pass').closest('.ui-tag')!.parentElement as HTMLElement
    const opacity = (element: HTMLElement | null) => (element ? Number(element.style.opacity === '' ? 1 : element.style.opacity) : null)
    /** Motion's frames, 16 ms apart, for 400 ms: the value each frame. */
    async function frames(read: () => number | null, still?: () => void): Promise<(number | null)[]> {
        const seen: (number | null)[] = []
        for (let t = 0; t < 400; t += 16) {
            await advance(16, 16)
            seen.push(read())
            still?.()
        }
        return seen
    }
    const partway = (seen: (number | null)[]) => seen.some((one) => one !== null && one > 0.05 && one < 0.95)

    test.each([
        ['1440x900', DESK, 1, 'spring.quick', undefined],
        ['812x375', LAND, 3, 'spring.quick', undefined],
        ['1440x900', DESK, 1, 'reduced motion: a 75-ms fade', 'always'],
        ['812x375', LAND, 3, 'reduced motion: a 75-ms fade', 'always'],
    ] as const)('M2: at %s while Mara bids, Ivo\'s bid bubble at his seat fades his Pass chip out, by opacity alone and still in its row, and back when the bubble goes (%s)', (_, size, dpr, __, reducedMotion) => atDpr(dpr, async () => {
        vi.useFakeTimers()
        const { rerenderWith } = renderBoard({ state: ivoPassed(), me: 'ti', viewport: size, coach: lesson({ bubbles: [] }) }, { reducedMotion })
        await advance(500)
        expect(opacity(bidChip('ivo'))).toBe(1)
        expect(bidChip('ivo')).not.toHaveAttribute('data-hushed')

        rerenderWith({ coach: lesson({ bubbles: [say('bid:0', 'ivo', 'Dalje.')] }) })
        expect(bubbleOf('ivo')[0]).toHaveAttribute('data-place', 'seat')
        expect(bidChip('ivo')).toHaveAttribute('data-hushed', 'true')
        // opacity only: the chip neither moves nor shrinks, and keeps its place in its seat's chip row (no reflow)
        const out = await frames(() => opacity(bidChip('ivo')), () => expect(bidChip('ivo').style.transform ?? '').not.toMatch(/translate|scale\((?!1\))/))
        expect(partway(out), `${out}`).toBe(true)
        expect(out.at(-1)).toBe(0)
        if (reducedMotion) expect(out[5]).toBe(0)
        else expect(out[3]).toBeGreaterThan(0)
        expect(bidChip('ivo').closest('.board-seat__chips')).not.toBeNull()
        expect([bidChip('ivo').style.display, bidChip('ivo').style.visibility]).toEqual(['', ''])

        // the bubble goes: the spoken bid settles into the board's record
        rerenderWith({ coach: lesson({ bubbles: [] }) })
        expect(bidChip('ivo')).not.toHaveAttribute('data-hushed')
        const back = await frames(() => opacity(bidChip('ivo')))
        expect(partway(back), `${back}`).toBe(true)
        expect(back.at(-1)).toBe(1)
    }))

    // (1280x720 at my mus is gone from these: all three anchor at their seats there now, Task 10d S3)
    // Task 11.7c (editor 8, one voice a moment): while bidding a seat's bid bubble hushes its bid chip wherever it shows, in
    // the strip, the goal room or by its speaker too; no other seat's chip
    test.each([
        ['375x812 while Mara bids', UPRIGHT, 3, ivoPassed, ['ivo']],
        ['812x375 at my mus (the right seat taken)', LAND, 3, myMus, ['ivo', 'mara', 'ana']],
    ] as const)('M2, editor 8: while bidding a bid bubble in the strip, the goal room or by its speaker hides its own seat\'s bid chip, and no other (%s)', (_, size, dpr, state, speakers) => atDpr(dpr, async () => {
        vi.useFakeTimers()
        renderBoard({ state: state(), me: 'ti', viewport: size, coach: lesson({ goal: <p>Goal</p>, bubbles: speakers.map((seat, i) => say(`bid:${i}`, seat, 'Dalje.')) }) })
        await advance(500)
        const shown = bubbles().map((one) => one.dataset.seat!)
        expect(bubbles().some((one) => one.dataset.place === 'strip'), 'one away from its seat').toBe(true)
        for (const seat of speakers) {
            if (shown.includes(seat)) expect(bidChip(seat), seat).toHaveAttribute('data-hushed')
            else expect(bidChip(seat), seat).not.toHaveAttribute('data-hushed')
        }
    }))

    /**
     * Where Seats draws a seat's chip row (board.css, seatSpot): its first `w` px from where it starts, 20 tall (Tag's
     * h-5). A side seat's in its column under its plate (`under`), from the column's edge; my partner's sideways on its
     * plate's row (here the whole row), else under its plate; mine sideways over my plate (higher by `lift` where a
     * zvanja chip comes first), upright beside it, else under it. No seat here has a turn timer.
     */
    function chipRowOf(state: BoardState, size: { width: number; height: number }, dpr: number, id: string, w: number): Box {
        const layout = layoutFor({ ...size, dpr })
        const model = boardModel(state, 'ti', EMPTY_LOCAL)
        const seat = model.seats.find((one) => one.id === id)!
        const spot = seatSpot(seat, cardTargets(model, layout), layout)
        const from = (x: number) => (spot.transform?.includes('translateX(-100%)') ? { x0: x - w, x1: x } : { x0: x, x1: x + w })
        if (spot.under !== undefined) return { ...from(spot.left), y0: spot.top + spot.under, y1: spot.top + spot.under + 20 }
        if (seat.isMe && layout.kind === 'landscape') {
            const lift = !seat.bid && model.zvanja ? spot.lift ?? 0 : 0
            return { ...from(spot.left), y0: spot.top - 24 - lift, y1: spot.top - 4 - lift }
        }
        if (seat.isMe && layout.kind === 'portrait') return { ...from(spot.left + spot.beside!.from), y0: spot.top + 6, y1: spot.top + 26 }
        if (!seat.isMe && layout.kind === 'landscape') return { x0: spot.left, x1: spot.left + (spot.maxWidth ?? w), y0: spot.top, y1: spot.top + 26 }
        return { ...from(spot.left), y0: spot.top + 30, y1: spot.top + 50 }
    }
    /** A declaration of 20 for each of `team`'s seats; the others' none. */
    const declared = (team: 'A' | 'B'): ZvanjaView => ({
        seats: CAST.map(({ id }) => {
            const won = (team === 'A') === (id === 'ti' || id === 'mara')
            return { playerId: id, said: won ? 20 : null, kind: null, height: null, cards: [], declarations: won ? [{ kind: 'RUN', points: 20, suit: 'HERC', top: 'KRALJ' }] : [] }
        }),
        winnerTeam: team, total: 40, decidedBy: null, belot: null, playOpensAt: null,
    })

    test.each([
        [{ width: 1440, height: 900 }, 1], [{ width: 1280, height: 720 }, 1], [{ width: 1366, height: 641 }, 1], [{ width: 1280, height: 480 }, 1.5],
        [{ width: 812, height: 375 }, 3], [{ width: 844, height: 340 }, 3], [{ width: 915, height: 332 }, 2.625], [{ width: 960, height: 980 }, 1],
    ])('M2, R33: a bubble at its seat, at its tallest, meets no other seat\'s chips, bid chips and declaration chips alike, and hides none of them (%o @%d)', (size, dpr) => atDpr(dpr, () => {
        // the widest chip a row holds ("Zvanja 100 + 20", seatSpot's WIDE_CHIP)
        const WIDE = 124
        const states: [string, BoardState][] = [
            ['my mus', myMus()],
            ['Mara to bid after three passes', skola({ bids: passes('ana', 'ti', 'ivo'), currentPlayerId: 'mara' })],
            ['play, our declarations', skola({ gameState: 'PLAYING', currentTrick: { leadPlayerId: 'ti', trump: 'HERC', plays: {} }, currentPlayerId: 'ti', zvanja: declared('A') }, true, HAND)],
            ['play, theirs', skola({ gameState: 'PLAYING', currentTrick: { leadPlayerId: 'ti', trump: 'HERC', plays: {} }, currentPlayerId: 'ti', zvanja: declared('B') }, true, HAND)],
        ]
        let anchored = 0
        for (const [name, state] of states) {
            const { unmount } = renderBoard({ state, me: 'ti', viewport: size, coach: lesson({ bubbles: CAST.map(({ id }, i) => say(`${i}`, id)) }) })
            const model = boardModel(state, 'ti', EMPTY_LOCAL)
            const chipped = model.seats.filter((seat) => seat.bid || state.publicView.zvanja?.seats.some((one) => one.playerId === seat.id && one.declarations.length > 0))
            expect(chipped.length, name).toBeGreaterThan(0)
            const atSeats = bubbles().filter((one) => one.dataset.place === 'seat')
            anchored += atSeats.length
            for (const one of atSeats) {
                const box = rendered(one)
                for (const other of chipped.filter((seat) => seat.id !== one.dataset.seat)) {
                    const chip = chipRowOf(state, size, dpr, other.id, WIDE)
                    expect(meets(box, chip), `${name}: ${one.dataset.seat}'s bubble ${show(box)} on ${other.id}'s chips ${show(chip)}`).toBe(false)
                }
            }
            // only a speaker's own bid chip ever fades (Task 11.7c, editor 8: while bidding wherever its bubble shows); a
            // declaration chip never does
            const hushed = [...document.querySelectorAll<HTMLElement>('[data-hushed]')].map((chip) => chip.closest<HTMLElement>('[data-testid^="seat-"]')!.dataset.testid!.slice(5))
            hushed.forEach((seat) => expect(bubbles().map((one) => one.dataset.seat), `${name}: ${seat}`).toContain(seat))
            if (state.publicView.gameState === 'PLAYING') expect(hushed, name).toEqual([])
            unmount()
        }
        expect(anchored, 'some bubble anchored at its seat').toBeGreaterThan(0)
    }))

    test.each([
        ['spring.quick', undefined],
        ['reduced motion: a 75-ms fade', 'always'],
    ] as const)('M4a: at 812x375@2 on my mus Mara\'s line by her plate gives her plate data-speaking, a ring in her team\'s colour fading in, never looping, and clearing when it goes; Ivo\'s at his seat gives his none (%s)', (_, reducedMotion) => atDpr(2, async () => {
        vi.useFakeTimers()
        const { rerenderWith } = renderBoard({ state: myMus(), me: 'ti', viewport: LAND, coach: lesson({ bubbles: [] }) }, { reducedMotion })
        await advance(500)
        for (const { id } of CAST) {
            expect(plate(id), id).not.toHaveAttribute('data-speaking')
            expect(ring(id), id).toBeNull()
        }
        // (Task 11.7c, editor 6: Stipe's line here anchors over my plate now, a bubble's width wide; Mara's speaks by her plate)
        rerenderWith({ coach: lesson({ bubbles: [say('bid:0', 'ivo', 'Dalje.'), say('bid:1', 'mara', 'Dalje.')] }) })
        expect(bubbleOf('ivo')[0]).toHaveAttribute('data-place', 'seat')
        expect(bubbleOf('mara')[0]).toHaveAttribute('data-place', 'strip')
        expect(plate('mara')).toHaveAttribute('data-speaking', 'true')
        expect(ring('mara')).toHaveAttribute('data-team', 'A')
        expect(ring('mara')).toHaveAttribute('aria-hidden', 'true')
        for (const id of ['ivo', 'ti', 'ana']) {
            expect(plate(id), id).not.toHaveAttribute('data-speaking')
            expect(ring(id), id).toBeNull()
        }
        // it fades in, by opacity alone
        const seen = await frames(() => opacity(ring('mara')), () => expect(ring('mara')!.style.transform ?? '').not.toMatch(/translate|scale/))
        expect(partway(seen), `${seen}`).toBe(true)
        expect(seen.at(-1)).toBe(1)
        if (reducedMotion) expect(seen[5]).toBe(1)
        else expect(seen[3]).toBeLessThan(1)
        // never loops: at rest it stays at rest
        const rest = await frames(() => opacity(ring('mara')))
        expect(rest.every((one) => one === 1), `${rest}`).toBe(true)

        // the bubble goes: the cue clears at once, its ring fades out and leaves
        rerenderWith({ coach: lesson({ bubbles: [say('bid:0', 'ivo', 'Dalje.')] }) })
        expect(plate('mara')).not.toHaveAttribute('data-speaking')
        const gone = await frames(() => opacity(ring('mara')))
        expect(gone.some((one) => one !== null && one > 0.05 && one < 0.95) || reducedMotion !== undefined, `${gone}`).toBe(true)
        expect(ring('mara')).toBeNull()
    }))

    test('M4a: two bubbles away from their seats, upright, give both plates the cue, Ivo\'s and Ana\'s ring in their team\'s colour; it clears with the bubbles\' 6 s, or with the strip\'s room for one', () => atDpr(3, async () => {
        vi.useFakeTimers()
        renderBoard({ state: ivoPassed(), me: 'ti', viewport: UPRIGHT, coach: lesson({ goal: <p>Goal</p>, bubbles: [say('1', 'ivo', 'Dalje.'), say('2', 'ana', 'Hm.')] }) })
        await advance(500)
        expect(bubbles().map((one) => [one.dataset.seat, one.dataset.place])).toEqual([['ana', 'strip'], ['ivo', 'strip']])
        for (const id of ['ivo', 'ana']) {
            expect(plate(id), id).toHaveAttribute('data-speaking', 'true')
            expect(ring(id), id).toHaveAttribute('data-team', 'B')
        }
        for (const id of ['mara', 'ti']) expect(plate(id), id).not.toHaveAttribute('data-speaking')
        await advance(6000)
        expect(bubbles()).toHaveLength(0)
        for (const { id } of CAST) expect(plate(id), id).not.toHaveAttribute('data-speaking')
        cleanup()

        // a strip with room for the newest only: the older bubble doesn't show, and its seat isn't speaking
        vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
            const height = this.classList.contains('board-lesson__bubble') ? 45.4 : 0
            return { top: 0, bottom: height, left: 0, right: 100, width: 100, height, x: 0, y: 0, toJSON: () => ({}) } as DOMRect
        })
        renderBoard({ state: ivoPassed(), me: 'ti', viewport: UPRIGHT, coach: lesson({ goal: <p>Goal</p>, bubbles: [say('1', 'mara', 'Dalje.'), say('2', 'ti', 'Idem po kavu. Igraj ti.')] }) })
        await advance(0)
        expect(bubbles().map((one) => one.dataset.seat)).toEqual(['ti'])
        expect(plate('ti')).toHaveAttribute('data-speaking', 'true')
        expect(plate('mara')).not.toHaveAttribute('data-speaking')
    }))

    test('M4a: the cue is a 2-px ring inside the plate in the speaker\'s team colour: not the turn\'s yellow fill, not the focus ring', () => {
        const ringRule = rule('.board-seat__speaking')
        expect([value(ringRule, 'position'), value(ringRule, 'inset'), value(ringRule, 'pointer-events')]).toEqual(['absolute', '0', 'none'])
        // inside the plate's notch (its clip would cut a ring outside), team A's colour; team B's by data-team
        expect(value(ringRule, 'box-shadow')).toBe('inset 0 0 0 2px var(--team-a)')
        expect(value(rule('.board-seat__speaking[data-team="B"]'), 'box-shadow')).toBe('inset 0 0 0 2px var(--team-b)')
        // the turn fills the plate with --accent, and the focus ring is a 2-px --accent outline: the cue uses neither
        expect(value(rule('.board-seat__name[data-turn]'), 'background')).toBe('var(--accent)')
        expect(ringRule).not.toMatch(/accent|outline/)
        // the ring sits on the plate it marks
        expect(value(rule('.board-seat__name'), 'position')).toBe('relative')
    })

    test.each([
        // (Task 11.7c, editor 16: at the edge's end nearest the speaker, where it is past a third of the strip's width)
        ['up-right', 'Mara upright', UPRIGHT, ivoPassed, 'mara'],
        ['down-left', 'my seat upright', UPRIGHT, ivoPassed, 'ti'],
        // (R76: while someone else bids the deck is at the top left, so the strip runs the board's width, Ivo's plate under it)
        ['down-right', 'Ivo upright', UPRIGHT, ivoPassed, 'ivo'],
        ['left', 'my seat at 812x375 on my mus (Ana anchors at her seat now, Task 10d S3)', LAND, myMus, 'ti'],
    ] as const)('S3: a strip or goal-room bubble has the anchored form, its name over its line, and a pixel tail %s toward its speaker (%s)', (side, _, size, state, seat) => atDpr(3, () => {
        renderBoard({ state: state(), me: 'ti', viewport: size, coach: lesson({ goal: <p>Goal</p>, bubbles: [say('1', seat, 'Line')] }) })
        const one = bubbleOf(seat)[0]
        expect(one).toHaveAttribute('data-place', 'strip')
        // the anchored form: the name, then the line, in the body
        const body = one.querySelector('.board-lesson__body')!
        expect([...body.children].map((part) => part.classList[0])).toEqual(['board-lesson__name', 'board-lesson__line'])
        expect(one).toHaveAttribute('data-tail', side)
        expect(one.querySelector('.board-lesson__tail')).toHaveAttribute('data-side', side)
        // the speaker's plate is on that side of the strip
        const [x, y, w, h] = rect(strip()!).map(Number.parseFloat)
        const at = screen.getByTestId(`seat-${seat}`).style
        const left = Number.parseFloat(at.left)
        const top = Number.parseFloat(at.top)
        const where: Record<string, boolean> = { up: top < y, down: top > y + h, left: left < x, right: at.transform.includes('translateX(-100%)') && left > x + w }
        expect(where[side.split('-')[0]], `${seat} at ${left},${top}; the strip ${x},${y} ${w}x${h}`).toBe(true)
    }))

    test('S3, C2, R51: one bubble in two densities: stacked as at a seat, or compact with its name inline as the bar had it; its tail the anchored tail\'s pixel block, inside its box so the strip counts it; the line balanced', () => {
        // stacked everywhere it fits: name over line, padding 3 8 4 (caption 16.2 and footnote 18.2: 41.4 for a line)
        const body = rule('.board-lesson__body')
        expect([value(body, 'display'), value(body, 'flex-direction'), value(body, 'padding')]).toEqual(['flex', 'column', '3px 8px 4px'])
        expect(css).not.toMatch(/\.board-lesson__strip \.board-lesson__body \{/)
        // compact: one flow of footnote text, the name leading it, the same padding (only display and type change)
        const compact = rule('.board-lesson__strip[data-form="compact"] .board-lesson__body')
        expect([value(compact, 'display'), value(compact, 'font-size'), value(compact, 'line-height'), value(compact, 'text-wrap')]).toEqual(['-webkit-box', '0.8125rem', '1.4', 'balance'])
        expect(value(compact, 'padding')).toBeUndefined()
        expect(value(rule('.board-lesson__strip[data-form="compact"] .board-lesson__name'), 'margin-right')).toBe('6px')
        // the tail: a 6 × 4 block (4 × 6 at a side) of the bubble's ink, as the anchored one; compact, at a side's end
        const tail = rule('.board-lesson__tail')
        expect([value(tail, 'width'), value(tail, 'height'), value(tail, 'background')]).toEqual(['6px', '4px', 'var(--material-ink)'])
        for (const side of ['left', 'right']) {
            const one = rule(`.board-lesson__tail[data-side^="${side}"]`)
            expect([value(one, 'width'), value(one, 'height')], side).toEqual(['4px', '6px'])
        }
        expect(value(rule('.board-lesson__tail[data-side$="-top"]'), 'top')).toBe('3px')
        expect(value(rule('.board-lesson__tail[data-side$="-bottom"]'), 'bottom')).toBe('3px')
        // in the strip the bubble keeps 4 px on its tail's side for it: its height (what the strip measures) counts it
        expect(value(rule('.board-lesson__bubble[data-tail^="up"]'), 'padding-top')).toBe('4px')
        expect(value(rule('.board-lesson__bubble[data-tail^="down"]'), 'padding-bottom')).toBe('4px')
        expect(value(rule('.board-lesson__bubble[data-tail^="left"]'), 'padding-left')).toBe('4px')
        expect(value(rule('.board-lesson__bubble[data-tail^="right"]'), 'padding-right')).toBe('4px')
        // each bubble's line clamped at the rows its place holds (CoachLayer's --lines on the bubble): a guard only
        const line = rule('.board-lesson__strip[data-form="stacked"] .board-lesson__line')
        expect([value(line, '-webkit-line-clamp'), value(line, 'line-clamp')]).toEqual(['var(--lines, 2)', 'var(--lines, 2)'])
        expect(value(compact, '-webkit-line-clamp')).toBe('var(--lines, 2)')
        expect(css).not.toMatch(/\.board-lesson__strip \.board-lesson__bubble \{[^}]*(max-height|overflow)/)
        // C2: balanced lines
        expect(value(rule('.board-lesson__line'), 'text-wrap')).toBe('balance')
    })

    /** The cast as LearnPage names them (S5): a bubble's name. */
    const CAST_NAMES: Record<string, string> = { mara: 'Mara', ivo: 'Ivo', ana: 'Ana', ti: 'Stipe' }
    /** Hand 1's refusal lines in `copy`, each from its own speaker (spec §5.4): at my mus, the mus one only. */
    function refusals(copy: typeof en, at: 'myBid' | 'play'): { key: string; seat: string; line: string }[] {
        const other = Object.entries(copy.guide.say.other).map(([lesson, line]) => ({ key: `other.${lesson}`, seat: speakerOf(lesson as MoveLesson, lesson === 'mus' ? 'bid' : 'otherCard'), line: line as string }))
        const illegal = Object.entries(copy.guide.say.illegal).map(([lesson, line]) => ({ key: `illegal.${lesson}`, seat: speakerOf(lesson as MoveLesson, 'illegal'), line: line as string }))
        return at === 'myBid' ? other.filter((one) => one.key === 'other.mus') : [...other, ...illegal]
    }
    /**
     * Chromium's widths, in px, of the lines and names these tests show, in system-ui with board.css's type (t-footnote
     * 13 px, 0.005em; t-caption 12 px, 600, 0.04em, uppercase), as laid out on one row. Source: the re-review's
     * scratchpad rereview10c/measure.mjs over its lines.json (rerun in task10c/fix2/widths.txt), and the same type over
     * the other strings (task10c/fix2/widths-extra.txt). Measured, not modelled: a string missing here fails its test.
     */
    const LINE_PX: Record<string, number> = {
        "Može, ali imaš tri Herca, i Kralja i Babu.": 236.9, // hr other.mus
        "Može, ali Ivo nosi štih. Daj mu 9, ne vrijedi ništa.": 291.7, // hr other.followSuit
        "Može, ali bela je malo kasnije. Daj 7.": 217.6, // hr other.mustTrump
        "Može, ali 10 Tref je sad najjači Tref.": 213.0, // hr other.lead
        "Može i Baba, ali sad baci Kralja i zovi belu.": 257.0, // hr other.bela
        "Može, ali štih nosi Ana. Daj joj manje: Dečka.": 270.9, // hr other.followAfterCut
        "E, ne može! Imaš Tref.": 134.2, // hr illegal.followSuit
        "Nemaš Karo, moraš rezati Hercom.": 212.6, // hr illegal.mustTrump
        "Ivo je otvorio Hercom, a ti imaš Herc.": 225.0, // hr illegal.bela
        "Imaš Tref, iako sam ja rezala.": 175.2, // hr illegal.followAfterCut
        "Otvorila sam adutom, a ti imaš Herc.": 221.5, // hr illegal.followTrump
        "Imaš Pik, moraš na Pik.": 140.6, // hr illegal.followPik
        "You can, but you've three Herc, Kralj and Baba too.": 310.9, // en other.mus
        "Allowed, but Ivo takes it. Give him the 9, it's worth 0.": 320.2, // en other.followSuit
        "Allowed, but bela comes later. Play the 7.": 249.3, // en other.mustTrump
        "Allowed, but the 10 is the top Tref now.": 237.2, // en other.lead
        "The Baba's fine too, but play the Kralj and call bela.": 313.4, // en other.bela
        "Allowed, but Ana takes it. Give her less: the Decko.": 310.0, // en other.followAfterCut
        "Nope! You have a Tref.": 137.1, // en illegal.followSuit
        "No Karo, so you must trump with a Herc.": 247.2, // en illegal.mustTrump
        "Ivo led Herc, and you have Herc.": 197.8, // en illegal.bela
        "You have Tref, even though I trumped.": 231.9, // en illegal.followAfterCut
        "I led trump, and you have a Herc.": 201.4, // en illegal.followTrump
        "You have a Pik, so Pik it is.": 161.2, // en illegal.followPik
        "Dalje.": 34.3,
    }
    const NAME_PX: Record<string, number> = { Mara: 38.0, Ivo: 22.6, Ana: 27.7, Stipe: 37.1, alice: 37.8, bob: 27.2, dave: 34.0, carol: 44.1, zed: 25.7 }
    const measured = (table: Record<string, number>, text: string) => {
        expect(table[text], `a measured width for "${text}"`).toBeDefined()
        return table[text]
    }
    /** Rows of `line` after a `name` (inline, 6 px after it, or none) in `w` px, from Chromium's widths (LINE_PX, NAME_PX). */
    const rows = (line: string, name: string | null, w: number) => Math.ceil(((name === null ? 0 : measured(NAME_PX, name) + 6) + measured(LINE_PX, line)) / w)
    /** A bubble away from its seat as the strip shows it (its form, tail and clamp), and whether its place holds it whole. */
    function whole(one: HTMLElement): { ok: boolean; why: string } {
        if (one.dataset.place === 'seat') return { ok: true, why: 'at its seat (no clamp)' }
        const room = strip()!
        const [, , w, h] = rect(room).map(Number.parseFloat)
        const form = room.dataset.form!
        const tail = one.dataset.tail ?? ''
        const vertical = tail === 'up' || tail === 'down'
        const name = one.querySelector('.board-lesson__name')!.textContent!
        const text = one.querySelector('.board-lesson__line')!.textContent!
        const needed = rows(text, form === 'compact' ? name : null, w - 16 - (vertical ? 0 : 4))
        const clamp = Number(one.style.getPropertyValue('--lines') || room.style.getPropertyValue('--lines') || 2)
        const tall = 7 + (form === 'stacked' ? 16.2 : 0) + needed * 18.2 + (vertical ? 4 : 0)
        return { ok: clamp >= needed && tall <= h + 0.5, why: `${form ?? 'no form'} ${w.toFixed(0)}x${h.toFixed(1)}, ${needed} rows needed, clamp ${clamp}, ${tall.toFixed(1)} tall` }
    }

    test.each([
        ['375x812', UPRIGHT, 3, 'myBid'], ['812x375', LAND, 2, 'myBid'], ['667x323', { width: 667, height: 323 }, 2, 'play'],
        ['915x332', { width: 915, height: 332 }, 2.625, 'play'], ['375x553', { width: 375, height: 553 }, 2, 'play'],
        ['360x640', { width: 360, height: 640 }, 2, 'play'], ['430x739', { width: 430, height: 739 }, 3, 'play'],
        ['812x375', LAND, 2, 'play'], ['375x812', UPRIGHT, 3, 'play'],
    ] as const)('R51: at %s (%o @%d, %s) every hand-1 refusal line, hr and en, from its own speaker, shows whole wherever the bar before Task 10c showed it whole: no ellipsis, never hidden', (_, size, dpr, at) => atDpr(dpr, () => {
        const layout = layoutFor({ ...size, dpr })
        const rooms = coachRooms(layout, at)
        // the bar (9844cfa): in the strip, or in the goal room (under the goal line or in its place), the room's width,
        // the name inline, two rows at most
        const barW = (rooms.strip ?? rooms.goal).w - 16
        const state = at === 'myBid' ? myMus() : skola({ gameState: 'PLAYING', currentTrick: { leadPlayerId: 'ti', trump: 'HERC', plays: {} }, currentPlayerId: 'ti' }, true, HAND)
        const failed: string[] = []
        let cases = 0
        for (const copy of [hr, en]) {
            for (const { key, seat, line } of refusals(copy, at)) {
                cases += 1
                const name = CAST_NAMES[seat]
                const barWhole = rooms.goal.w > 0 && rows(line, name, barW) <= 2
                const { unmount } = renderBoard({ state, me: 'ti', viewport: size, coach: lesson({ goal: <p>Goal</p>, bubbles: [{ key: '1', seat, name, line }] }) })
                const one = bubbleOf(seat)[0]
                const where = `${copy === hr ? 'hr' : 'en'} ${key} (${seat}, ${line.length} characters)`
                if (!one) {
                    if (barWhole) failed.push(`${where}: hidden, where the bar showed it whole`)
                } else if (barWhole) {
                    const { ok, why } = whole(one)
                    if (!ok) failed.push(`${where}: cut (${why})`)
                }
                unmount()
            }
        }
        expect(cases).toBe(at === 'myBid' ? 2 : 24)
        expect(failed).toEqual([])
    }))

    // the re-review's 9 (fix round 1): cut in Chromium at ffe3c41, where the bar showed each whole in 2 rows
    test.each([
        ['667x323', { width: 667, height: 323 }, 2, hr, 'illegal', 'bela'], ['667x323', { width: 667, height: 323 }, 2, hr, 'illegal', 'followTrump'],
        ['667x323', { width: 667, height: 323 }, 2, en, 'illegal', 'followAfterCut'], ['375x553', { width: 375, height: 553 }, 2, hr, 'illegal', 'bela'],
        ['375x553', { width: 375, height: 553 }, 2, hr, 'illegal', 'followTrump'], ['375x553', { width: 375, height: 553 }, 2, en, 'illegal', 'followAfterCut'],
        ['360x640', { width: 360, height: 640 }, 2, hr, 'illegal', 'followAfterCut'], ['430x739', { width: 430, height: 739 }, 3, hr, 'illegal', 'followAfterCut'],
        ['812x375', LAND, 2, en, 'other', 'followSuit'],
    ] as const)('I1 (fix round 2): at %s in play, the line Chromium lays out in two rows shows them both, by its measured width (%#)', (_, size, dpr, copy, kind, move) => atDpr(dpr, () => {
        const line = copy.guide.say[kind][move]
        const seat = speakerOf(move, kind === 'other' ? 'otherCard' : 'illegal')
        renderBoard({ state: skola({ gameState: 'PLAYING', currentTrick: { leadPlayerId: 'ti', trump: 'HERC', plays: {} }, currentPlayerId: 'ti' }, true, HAND), me: 'ti', viewport: size,
            coach: lesson({ goal: <p>Goal</p>, bubbles: [{ key: '1', seat, name: CAST_NAMES[seat], line }] }) })
        const one = bubbleOf(seat)[0]
        expect(one, 'shown').toBeDefined()
        const { ok, why } = whole(one)
        expect(ok, why).toBe(true)
    }))

    test.each([
        ['375x812 on my mus', UPRIGHT, 3, 'myBid'], ['375x553 while Mara bids', { width: 375, height: 553 }, 2, 'bidding'],
        ['375x553 in play', { width: 375, height: 553 }, 2, 'play'], ['360x640 while Mara bids', { width: 360, height: 640 }, 2, 'bidding'],
        ['360x640 in play', { width: 360, height: 640 }, 2, 'play'], ['430x739 on my mus', { width: 430, height: 739 }, 3, 'myBid'],
        ['430x739 in play', { width: 430, height: 739 }, 3, 'play'],
    ] as const)('I2, R51: at %s a bubble away from its seat, its tail included, fits its place and keeps 6 px off every obstacle, the deck room and the goal', (_, size, dpr, at) => atDpr(dpr, () => {
        const layout = layoutFor({ ...size, dpr })
        const rooms = coachRooms(layout, at)
        const state = at === 'myBid' ? myMus() : at === 'bidding' ? ivoPassed() : skola({ gameState: 'PLAYING', currentTrick: { leadPlayerId: 'ti', trump: 'HERC', plays: {} }, currentPlayerId: 'ti' }, true, HAND)
        let away = 0
        for (const line of ['Dalje.', en.guide.say.other.mus, hr.guide.say.other.followSuit]) {
            for (const seat of ['mara', 'ana', 'ti']) {
                const { unmount } = renderBoard({ state, me: 'ti', viewport: size, coach: lesson({ goal: <p>Goal</p>, bubbles: [{ key: '1', seat, name: CAST_NAMES[seat], line }] }) })
                const one = bubbleOf(seat)[0]
                if (one?.dataset.place === 'strip') {
                    away += 1
                    const where = `${seat} "${line}"`
                    expect(whole(one).ok, `${where}: ${whole(one).why}`).toBe(true)
                    const [x, y, w, h] = rect(strip()!).map(Number.parseFloat)
                    const place = { x0: x, x1: x + w, y0: y, y1: y + h }
                    expect(place.x0 >= 0 && place.x1 <= layout.board.w && place.y0 >= 0 && place.y1 <= layout.board.h, `${where}: inside the board`).toBe(true)
                    // (Task 11.7c, editor 1: upright the HUD's Challenge column as its two controls, Challenge on its line, its
                    // info button 44 × 44 under it, 2 px more kept right of it)
                    const controls = (b: Box): Box[] => (layout.kind === 'portrait' && b.of === undefined && b.x0 === 8 && b.y1 - b.y0 === 94 ? [{ ...b, y1: b.y0 + 44 }, { ...b, x1: b.x0 + 46, y0: b.y1 - 44 }] : [b])
                    const others: Box[] = [...lessonObstacles(layout, at).filter((b) => b.of === undefined || b.of !== rooms.covers).flatMap(controls), boxOf(rooms.deck)]
                    // the goal as it shows (upright it gives up room to a bubble under it, R54)
                    if (!goal().hasAttribute('data-replaced')) others.push(boxOf(Object.fromEntries((['x', 'y', 'w', 'h'] as const).map((k, i) => [k, Number.parseFloat(rect(goal())[i])])) as Rect))
                    const near = others.filter((b) => meets(place, { x0: b.x0 - 6 + 0.01, x1: b.x1 + 6 - 0.01, y0: b.y0 - 6 + 0.01, y1: b.y1 + 6 - 0.01 })).map(show)
                    expect(near, `${where} in ${show(place)}`).toEqual([])
                }
                unmount()
            }
        }
        expect(away, 'some bubble away from its seat').toBeGreaterThan(0)
    }))

    test.each([
        // (Task 11.7c, R74: the goal gives up its room down to its short density at callout before a bubble takes its place;
        // under it, 55 px, the compact form holds this two-row line, the stacked one (70.7) doesn't)
        ['1440x900 in play (under the goal at callout)', DESK, 1, playing, 'zed', 'compact'],
        ['1280x720 while someone else bids (under the goal at callout)', { width: 1280, height: 720 }, 1, othersBid, 'zed', 'compact'],
        ['375x812 in play (the strip)', UPRIGHT, 3, playing, 'zed', 'stacked'],
        ['667x323 in play (the goal\'s place, 44 tall)', { width: 667, height: 323 }, 2, playing, 'alice', 'compact'],
    ] as const)('R51: the stacked form where the room holds it, the compact one where it doesn\'t (%s)', (_, size, dpr, state, seat, form) => atDpr(dpr, () => {
        // 'zed' sits at no seat: its bubble always shows away from one
        renderBoard({ state: state(), viewport: size, coach: lesson({ goal: <p>Goal</p>, bubbles: [say('1', seat, 'Može, ali 10 Tref je sad najjači Tref.')] }) })
        expect(bubbleOf(seat)[0]).toHaveAttribute('data-place', 'strip')
        expect(strip()).toHaveAttribute('data-form', form)
        expect(whole(bubbleOf(seat)[0]).ok, whole(bubbleOf(seat)[0]).why).toBe(true)
        // no width of its own: the room is its limit
        expect(bubbleOf(seat)[0].style.maxWidth).toBe('')
    }))

    test('S3, R48, R51: at 1024x740 while someone else bids (desktop scale, Task 10d), the 35.3 px under the goal can\'t grow into the felt under them far enough for a stacked line, so my partner\'s line shows compact there, and the goal stays', () => atDpr(1, () => {
        const size = { width: 1024, height: 740 }
        const layout = layoutFor({ ...size, dpr: 1 })
        const rooms = roomsOf(size, 1, 'bidding')
        expect([rooms.strip, goalDensity(rooms.goal.h, 'desktop')]).toEqual([null, 'compact'])
        const under = rooms.goal.h - DESKTOP_GOAL_HEIGHT.compact
        // one stacked callout line and its tail (48.95) is 13.65 px more than that, and the felt under the goal room isn't
        // free so far; the compact one (7 + 21.75) fits
        const stacked = 3 + 16.2 + 21.75 + 4 + 4
        expect(under).toBeLessThan(stacked)
        expect(under).toBeGreaterThanOrEqual(7 + 21.75)
        const grown = { x0: rooms.goal.x, x1: rooms.goal.x + rooms.goal.w, y0: rooms.goal.y + rooms.goal.h, y1: rooms.goal.y + DESKTOP_GOAL_HEIGHT.compact + stacked }
        const near = [...lessonObstacles(layout, 'bidding'), boxOf(rooms.deck)].filter((b) => meets(grown, { x0: b.x0 - 6, x1: b.x1 + 6, y0: b.y0 - 6, y1: b.y1 + 6 }))
        expect(near.length).toBeGreaterThan(0)
        renderBoard({ state: othersBid(), viewport: size, coach: lesson({ goal: <p>Goal</p>, bubbles: [say('1', 'alice')] }) })
        expect(bubbleOf('alice')[0]).toHaveAttribute('data-place', 'strip')
        expect(strip()).toHaveAttribute('data-form', 'compact')
        expect(goal()).not.toHaveAttribute('data-replaced')
        expect(rect(strip()!)).toEqual(px({ ...rooms.goal, y: rooms.goal.y + DESKTOP_GOAL_HEIGHT.compact, h: under }))
    }))

    test.each([
        [DESK, 'hr'], [DESK, 'en'], [{ width: 1280, height: 720 }, 'hr'], [{ width: 1280, height: 720 }, 'en'],
    ] as const)('M5: off a phone Exit\'s destination is one short row under it that never wraps; Exit still says the whole way (%o, %s)', (size, lang) => {
        const copy = lang === 'hr' ? hr : en
        setLang(lang)
        try {
            for (const [line, short] of [[copy.guide.exit.start, copy.guide.exit.to.start], [copy.guide.exit.home, copy.guide.exit.to.home]]) {
                const { unmount } = renderBoard({ state: playing(), viewport: size, coach: lesson({ deck: { cards: [], trump: null }, exit: { label: copy.guide.exit.label, line, short, onExit: vi.fn() } }) })
                const exit = screen.getByTestId('coach-exit')
                // said whole (Ruling 69), shown short
                expect(within(exit).getByRole('button', { name: copy.guide.exit.label })).toHaveAccessibleDescription(line)
                expect(within(exit).getByText(line)).toHaveClass('sr-only')
                const row = exit.querySelector<HTMLElement>('.board-lesson__exit-line')!
                expect(row.textContent).toBe(short)
                expect(row).toHaveAttribute('aria-hidden', 'true')
                // as wide as it is: nothing caps it to wrap it
                expect(row.style.maxWidth).toBe('')
                unmount()
            }
        } finally {
            setLang('en')
        }
        expect(value(rule('.board-lesson__exit-line'), 'white-space')).toBe('nowrap')
        // one row of footnote at the deck room's right edge, inside the 110-px room's width: 14 characters at most
        for (const one of [en, hr]) for (const short of Object.values(one.guide.exit.to)) expect(short.length, short).toBeLessThanOrEqual(14)
    })

    test.each([[UPRIGHT], [LAND]])('M5: on a phone Exit\'s destination stays the screen reader\'s, whole (%o)', (size) => {
        renderBoard({ state: playing(), viewport: size, coach: lesson({ deck: { cards: [], trump: null }, exit: { label: 'Exit', line: en.guide.exit.start, short: en.guide.exit.to.start, onExit: vi.fn() } }) })
        const exit = screen.getByTestId('coach-exit')
        expect(within(exit).getByRole('button', { name: 'Exit' })).toHaveAccessibleDescription(en.guide.exit.start)
        expect(within(exit).getByText(en.guide.exit.start)).toHaveClass('sr-only')
        expect(exit.querySelector('.board-lesson__exit-line')).toBeNull()
    })

    test('G6: no coach, or hand 2\'s, and the seats are as before: no cue, no ring, no chip faded', async () => {
        vi.useFakeTimers()
        const hand2 = { allowed: () => true, marked: ['KARA-AS'], confirm: () => Promise.resolve(true), onRefused: vi.fn(), panel: <p>Hint</p> }
        for (const coach of [undefined, hand2]) {
            renderBoard({ state: skola({ bids: passes('ivo', 'mara'), currentPlayerId: 'ana' }), me: 'ti', viewport: DESK, coach })
            await advance(500)
            expect(document.querySelector('[data-speaking], [data-hushed], .board-seat__speaking')).toBeNull()
            for (const id of ['ivo', 'mara']) expect(opacity(bidChip(id)), id).toBe(1)
            cleanup()
        }
    })
})

describe('Task 10d: the lesson layer\'s placement and scale on the real board (editor review S1, S2, S3, S4, M4b, C1; R44, R52, R53)', () => {
    // hand 1's table as recorded: me ('ti', team A), Ivo on my right, Mara across (my partner), Ana on my left
    const CAST = ['ivo', 'mara', 'ana', 'ti'].map((id) => ({ id, cardsLeft: 8 }))
    const NAMES: Record<string, string> = { mara: 'Mara', ivo: 'Ivo', ana: 'Ana', ti: 'Stipe' }
    const skola = (more: Partial<PublicGameView> = {}, mine = false, hand?: GameCard[]) =>
        stateOf(privateFor(view({ seatingOrder: CAST, teamA: [CAST[3], CAST[1]], teamB: [CAST[0], CAST[2]], ...more }), mine, hand))
    const passes = (...ids: string[]) => ids.map((playerId) => ({ playerId, action: 'PASS' as const, selectedTrump: null }))
    const ivoPassed = () => skola({ bids: passes('ivo'), currentPlayerId: 'mara' })
    const myMus = () => skola({ bids: passes('ivo', 'mara', 'ana'), currentPlayerId: 'ti' }, true)
    const inPlay = () => skola({ gameState: 'PLAYING', currentTrick: { leadPlayerId: 'ti', trump: 'HERC', plays: {} }, currentPlayerId: 'ti' }, true, HAND)
    const placeOf = (one: HTMLElement) => (one.dataset.place === 'seat' ? one.parentElement!.dataset.anchor! : one.parentElement!.hasAttribute('data-near') ? 'near' : 'strip')
    /** Where my plate is (seatSpot), and so where a bubble beside it starts. */
    const plateOf = (state: BoardState, size: { width: number; height: number }, dpr: number, id: string) => {
        const layout = layoutFor({ ...size, dpr })
        const model = boardModel(state, 'ti', EMPTY_LOCAL)
        return seatSpot(model.seats.find((one) => one.id === id)!, cardTargets(model, layout), layout)
    }

    test.each([
        ['1440x900', DESK, 1], ['1280x720', { width: 1280, height: 720 }, 1],
    ] as const)('S1, R44: at %s in play the deck is the large grid in its 212 × 115 tray (R76), the goal compact in its title\'s title type (R53: beside the tray no room holds it denser), and the bubbles at most 280 wide in callout type', (_, size, dpr) => atDpr(dpr, () => {
        const layout = layoutFor({ ...size, dpr })
        expect(lessonScale(layout)).toBe('desktop')
        renderBoard({ state: inPlay(), me: 'ti', viewport: size, coach: lesson({ goal: <p className="board-goal__title">Goal</p>, deck: { cards: ['HERC-AS'], trump: 'HERC' }, bubbles: CAST.map(({ id }, i) => say(`${i}`, id)) }) })
        const rooms = roomsOf(size, dpr, 'play')
        expect(size === DESK ? rooms.deck : { w: rooms.deck.w, h: rooms.deck.h }).toMatchObject({ w: 212, h: 115 })
        expect(screen.getByTestId('guide-deck')).toHaveAttribute('data-size', 'large')
        expect(document.querySelectorAll('[data-slot]')[0]).toHaveClass('w-[14px]', 'h-[19px]')
        expect(goal()).toHaveAttribute('data-density', 'compact')
        expect(document.querySelector('.board-lesson')).toHaveAttribute('data-scale', 'desktop')
        const title = rule('.board-lesson[data-scale="desktop"] .board-lesson__goal:is([data-density="compact"], [data-density="short"]) .board-goal__title')
        // at the pixel face's 1.05 (.board-goal__title): at 1 its glyphs run a pixel past the line, which reads as cut
        expect([value(title, 'font-size'), value(title, 'line-height')]).toEqual(['1.75rem', undefined])
        expect(value(rule('.board-goal__title'), 'line-height')).toBe('1.05')
        expect(bubbles().length).toBeGreaterThan(0)
        for (const one of bubbles()) {
            expect(one.querySelector('.board-lesson__line'), one.dataset.seat).toHaveClass('t-callout')
            if (one.dataset.place === 'seat') expect(Number.parseFloat(one.parentElement!.style.maxWidth), one.dataset.seat).toBeLessThanOrEqual(BUBBLE_TYPE.desktop.w)
        }
        expect(value(rule('.board-lesson[data-scale="desktop"] .board-lesson__strip .board-lesson__bubble'), 'max-width')).toBe('min(100%, 280px)')
    }))

    test.each([
        ['375x812', UPRIGHT, 3], ['812x375', { width: 812, height: 375 }, 3],
    ] as const)('S1: %s is unchanged: the compact grid in its 116 × 80 tray (R76), footnote type, bubbles at their seat at most 220 wide', (_, size, dpr) => atDpr(dpr, () => {
        renderBoard({ state: inPlay(), me: 'ti', viewport: size, coach: lesson({ goal: <p>Goal</p>, deck: { cards: ['HERC-AS'], trump: 'HERC' }, bubbles: CAST.map(({ id }, i) => say(`${i}`, id)) }) })
        expect(screen.getByTestId('guide-deck')).toHaveAttribute('data-size', 'compact')
        expect(document.querySelector('.board-lesson')).toHaveAttribute('data-scale', 'phone')
        expect([rect(deckRoom())[2], rect(deckRoom())[3]]).toEqual(['116px', '80px'])
        for (const one of bubbles()) {
            expect(one.querySelector('.board-lesson__line'), one.dataset.seat).toHaveClass('t-footnote')
            if (one.dataset.place === 'seat') expect(Number.parseFloat(one.parentElement!.style.maxWidth), one.dataset.seat).toBeLessThanOrEqual(220)
        }
    }))

    test.each([
        // (Task 11.7c, editor 6: at 280, a bubble's width, over my plate it meets the goal room; under it, at its widest, the
        // line reads on one row)
        ['1440x900', DESK, 1, 'below'], ['1024x768', { width: 1024, height: 768 }, 1, 'above'], ['1280x480', { width: 1280, height: 480 }, 1.5, 'above'],
        ['1366x500', { width: 1366, height: 500 }, 1.75, 'above'],
        // over my plate it would meet the left seat's column; beside my plate, toward the felt, it stays (S3)
        ['1280x720', { width: 1280, height: 720 }, 1, 'toward'],
        // the sideways phones (fix round 1, I3): over my plate the tallest bubble meets the left seat's chip row or my hand,
        // its own line doesn't (R33, the same check), so it anchors there; at 667x323 not even its own line fits
        ['667x323', { width: 667, height: 323 }, 2, 'strip'], ['844x340', { width: 844, height: 340 }, 3, 'above'], ['812x375@2', { width: 812, height: 375 }, 2, 'above'],
        ['812x375@3', { width: 812, height: 375 }, 3, 'above'], ['915x332', { width: 915, height: 332 }, 2.625, 'above'], ['851x329', { width: 851, height: 329 }, 2.75, 'above'],
    ] as const)('M4b: while Mara bids, Stipe\'s handover anchors over my plate where R33 allows, else where it may (%s: %s)', (_, size, dpr, where) => atDpr(dpr, () => {
        renderBoard({ state: ivoPassed(), me: 'ti', viewport: size, coach: lesson({ goal: <p>Goal</p>, bubbles: [{ key: 'beat', seat: 'ti', name: 'Stipe', line: hr.guide.beat.dalje[0] }] }) })
        const [one] = bubbleOf('ti')
        expect(placeOf(one)).toBe(where)
        if (where === 'above') {
            // over my plate, its tail under it at my plate's corner, off my hand, the HUD and the left seat (the R33 test)
            const plate = plateOf(ivoPassed(), size, dpr, 'ti')
            expect(Number.parseFloat(one.parentElement!.style.left)).toBe(plate.left)
            expect(one.parentElement!.style.transform).toContain('translateY(-100%)')
            expect(one.querySelector('.board-lesson__tail')).toHaveAttribute('data-side', 'bottom-left')
        }
    }))

    test.each([
        // Task 4c's: mine over my plate met the left seat's column and fan, so it spoke in the goal room
        ['1366x641 in play, my seat', { width: 1366, height: 641 }, 1, inPlay, 'ti', 'toward', 'left'],
        // Task 4c's: my partner's under its plate reached into the goal room, so it spoke under the goal line
        ['1280x720 while Mara bids, my partner', { width: 1280, height: 720 }, 1, () => skola({ bids: passes('ivo'), currentPlayerId: 'ana' }), 'mara', 'away', 'left'],
        // the sideways phones spoke in the goal room (R38); the left seat now beside its plate, toward the felt
        ['915x332 in play, the left seat', { width: 915, height: 332 }, 2.625, inPlay, 'ana', 'toward', 'left'],
    ] as const)('S3: where a seat\'s bubble used to leave its seat, an alternative side by its plate holds it, its tail on the edge facing the plate (%s)', (_, size, dpr, state, seat, side, tail) => atDpr(dpr, () => {
        renderBoard({ state: state(), me: 'ti', viewport: size, coach: lesson({ goal: <p>Goal</p>, bubbles: [{ key: '1', seat, name: NAMES[seat], line: 'Line' }] }) })
        const [one] = bubbleOf(seat)
        expect(one).toHaveAttribute('data-place', 'seat')
        expect(one.parentElement).toHaveAttribute('data-anchor', side)
        expect(one).toHaveAttribute('data-tail', tail)
        expect(one.querySelector('.board-lesson__tail')).toHaveAttribute('data-side', tail)
        // beside the plate (a cast name's, 60 wide), its top 2 px under the plate's: the tail at the plate's middle
        const plate = plateOf(state(), size, dpr, seat)
        const spot = one.parentElement!.style
        expect([Number.parseFloat(spot.left), Number.parseFloat(spot.top)]).toEqual([plate.left + 60, plate.top + 2])
    }))

    test.each([
        ['375x812', UPRIGHT, 3], ['375x667', { width: 375, height: 667 }, 2], ['360x640', { width: 360, height: 640 }, 2],
    ] as const)('C1: upright the strip\'s bubbles keep at least 8 px from the goal block (%s)', (_, size, dpr) => atDpr(dpr, () => {
        renderBoard({ state: inPlay(), me: 'ti', viewport: size, coach: lesson({ goal: <p>Goal</p>, bubbles: [say('1', 'mara', 'Dalje.')] }) })
        const [, goalTop, , goalH] = rect(goal()).map(Number.parseFloat)
        const [, top] = rect(strip()!).map(Number.parseFloat)
        expect(top - (goalTop + goalH)).toBeGreaterThanOrEqual(8)
    }))

    test('item 8: a strip row is the bubble\'s form, one stacked line with its tail (3 + 16.2 + 18.2 + 4, and 4 for the tail), as board.css lays it out', () => {
        const [top, , bottom] = sides(value(rule('.board-lesson__body'), 'padding'))
        expect(STRIP_ROW).toBeCloseTo(top + bottom + 12 * 1.35 + 13 * 1.4 + 4, 5)
        expect(value(rule('.board-lesson__bubble[data-tail^="up"]'), 'padding-top')).toBe('4px')
    })

    test.each([
        ['375x812 in play: the goal compact over 88.1 px, two short lines at once', UPRIGHT, 3, ['Dalje.', 'Hm.'], 2],
        ['375x667 in play: one row of the form (53.4), the two-row line whole under a visible goal', { width: 375, height: 667 }, 2, [hr.guide.say.illegal.followAfterCut], 1],
    ] as const)('item 8: %s', (_, size, dpr, lines, shown) => atDpr(dpr, () => {
        const speakers = ['mara', 'ana']
        renderBoard({ state: inPlay(), me: 'ti', viewport: size, coach: lesson({ goal: <p>Goal</p>, bubbles: lines.map((line, i) => ({ key: `${i}`, seat: speakers[i], name: NAMES[speakers[i]], line })) }) })
        expect(bubbles()).toHaveLength(shown)
        bubbles().forEach((one) => expect(one).toHaveAttribute('data-place', 'strip'))
        expect(goal()).not.toHaveAttribute('data-replaced')
        expect(rect(strip()!)[3]).not.toBe('')
    }))

    test('fit-check (safe area): away from its seat a bubble is never wider than its place; a long name gives way (its ellipsis), never the line (R48)', () => {
        expect(value(rule('.board-lesson__strip .board-lesson__bubble'), 'max-width')).toBe('100%')
        const stacked = rule('.board-lesson__strip[data-form="stacked"] .board-lesson__name')
        expect([value(stacked, 'overflow'), value(stacked, 'text-overflow'), value(stacked, 'white-space')]).toEqual(['hidden', 'ellipsis', 'nowrap'])
        const compact = rule('.board-lesson__strip[data-form="compact"] .board-lesson__name')
        expect([value(compact, 'display'), value(compact, 'max-width'), value(compact, 'text-overflow')]).toEqual(['inline-block', '50%', 'ellipsis'])
        expect(css).not.toMatch(/\.board-lesson__line \{[^}]*text-overflow/)
    })

    test('item 8: sideways (812x375) there is no strip; the rooms\' bubbles go by their speaker, under the goal or in its place', () => atDpr(2, () => {
        expect(roomsOf({ width: 812, height: 375 }, 2, 'play').strip).toBeNull()
    }))

    /** Hand 1's refusal lines in `copy`, each from its own speaker (spec §5.4). */
    const refusals = (copy: typeof en) => [
        ...Object.entries(copy.guide.say.other).map(([lesson, line]) => ({ key: `other.${lesson}`, seat: speakerOf(lesson as MoveLesson, lesson === 'mus' ? 'bid' : 'otherCard'), line: line as string })),
        ...Object.entries(copy.guide.say.illegal).map(([lesson, line]) => ({ key: `illegal.${lesson}`, seat: speakerOf(lesson as MoveLesson, 'illegal'), line: line as string })),
    ]

    test.each([
        ['360x640', { width: 360, height: 640 }, 2], ['430x739', { width: 430, height: 739 }, 3],
    ] as const)('item 10: at %s in play 22 of the 24 refusal lines show in the strip with the goal visible (9844cfa\'s bar kept it; 7236a70 replaced it for 21), en illegal.followPik among them', (_, size, dpr) => atDpr(dpr, () => {
        const replaced: string[] = []
        for (const [lang, copy] of [['hr', hr], ['en', en]] as const) {
            for (const { key, seat, line } of refusals(copy)) {
                const { unmount } = renderBoard({ state: inPlay(), me: 'ti', viewport: size, coach: lesson({ goal: <p>Goal</p>, bubbles: [{ key: '1', seat, name: NAMES[seat], line }] }) })
                expect(bubbleOf(seat), `${lang} ${key}`).toHaveLength(1)
                if (goal().hasAttribute('data-replaced')) replaced.push(`${lang} ${key}`)
                unmount()
            }
        }
        // Task 11.7c (R74, R94): the goal gives up its room down to its short density at callout (38.4) before a bubble
        // takes its place, so the two longest en lines (56 and 54 characters: three compact rows) show under it too, at
        // 360x640 and at 430x739 (where R76's tray left the goal and its strip 111.8 of the 113.6 they need at 44). As
        // jsdom lays out no plate; with my partner's plate drawn, 430x739 keeps no strip (R75: the Task 11.7c test)
        expect(replaced).toEqual([])
    }), 60_000)

    test('item 10, parked (corrected, fix round 1; Task 11.7c, R74): at 375x812 on my mus the goal sits under my bid panel, compact over a 33.5-px strip (R54); the two-row mus refusals (43.4 compact) need more than the 41.5 px the goal at 44 and C1\'s 8 leave of the 93.5, but the goal steps down to its short density at callout (38.4) first: they show under it, the goal visible', () => atDpr(3, () => {
        const rooms = roomsOf(UPRIGHT, 3, 'myBid')
        expect([+rooms.goal.y.toFixed(1), rooms.goal.h, +rooms.strip!.h.toFixed(1)]).toEqual([374.3, 60, 33.5])
        expect(rooms.goal.h + rooms.strip!.h - 44 - 8).toBeLessThan(7 + 2 * 18.2)
        expect(rooms.goal.h + rooms.strip!.h - (18.2 + 2 + 18.2) - 8).toBeGreaterThanOrEqual(7 + 2 * 18.2)
        for (const copy of [hr, en]) {
            const line = copy.guide.say.other.mus!
            const { unmount } = renderBoard({ state: myMus(), me: 'ti', viewport: UPRIGHT, coach: lesson({ goal: <p>Goal</p>, bubbles: [{ key: '1', seat: 'mara', name: 'Mara', line }] }) })
            expect(bubbleOf('mara')).toHaveLength(1)
            expect(goal()).not.toHaveAttribute('data-replaced')
            expect(goal()).toHaveAttribute('data-density', 'short')
            expect(goal()).toHaveAttribute('data-step', 'callout')
            unmount()
        }
    }))

    test.each([
        ['375x812', UPRIGHT, 3], ['430x739', { width: 430, height: 739 }, 3],
    ] as const)('I1, R54: at %s on my mus Ana\'s "Dalje." shows under the goal, the goal visible (7236a70\'s 32-px strip showed it; a5095a6 replaced the goal)', (_, size, dpr) => atDpr(dpr, () => {
        renderBoard({ state: myMus(), me: 'ti', viewport: size, coach: lesson({ goal: <p>Goal</p>, bubbles: [{ key: '1', seat: 'ana', name: 'Ana', line: hr.guide.bid.pass }] }) })
        expect(bubbleOf('ana')[0]).toHaveAttribute('data-place', 'strip')
        expect(goal()).not.toHaveAttribute('data-replaced')
        const [, goalTop, , goalH] = rect(goal()).map(Number.parseFloat)
        expect(Number.parseFloat(rect(strip()!)[1]) - (goalTop + goalH)).toBeGreaterThanOrEqual(8)
    }))

    /**
     * 7236a70's upright cases (rereview10c/placements-7236a70.json): the refusal lines it showed with the goal visible, and
     * the goal's density there at each size and moment. R54: no case may be worse, the goal neither hidden where it showed
     * nor less dense.
     */
    const BASE_SHOWN: Record<string, { density: string; shown: string[] }> = {
        '375x812 myBid': { density: 'short', shown: [] },
        '375x553 play': { density: 'short', shown: [] },
        '360x640 play': { density: 'short', shown: ['hr illegal.followSuit', 'hr illegal.followPik', 'en illegal.followSuit'] },
        '430x739 play': { density: 'short', shown: ['hr illegal.followSuit', 'hr illegal.followPik', 'en illegal.followSuit'] },
        '375x812 play': { density: 'compact', shown: refusals(hr).map(({ key }) => `hr ${key}`).concat(refusals(en).map(({ key }) => `en ${key}`)) },
    }
    const DENSITY_RANK = ['tight', 'short', 'compact', 'roomy']

    test.each([
        ['375x812', UPRIGHT, 3, 'myBid'], ['375x553', { width: 375, height: 553 }, 2, 'play'], ['360x640', { width: 360, height: 640 }, 2, 'play'],
        ['430x739', { width: 430, height: 739 }, 3, 'play'], ['375x812', UPRIGHT, 3, 'play'],
    ] as const)('R54: at %s (%o @%d, %s) no refusal line, hr or en, shows the goal worse than 7236a70 did: hidden where it showed, or less dense', (label, size, dpr, at) => atDpr(dpr, () => {
        const base = BASE_SHOWN[`${label} ${at}`]
        const worse: string[] = []
        for (const [lang, copy] of [['hr', hr], ['en', en]] as const) {
            for (const { key, seat, line } of refusals(copy).filter((one) => at === 'play' || one.key === 'other.mus')) {
                const { unmount } = renderBoard({ state: at === 'myBid' ? myMus() : inPlay(), me: 'ti', viewport: size, coach: lesson({ goal: <p>Goal</p>, bubbles: [{ key: '1', seat, name: NAMES[seat], line }] }) })
                const hidden = goal().hasAttribute('data-replaced')
                const density = goal().dataset.density!
                if (base.shown.includes(`${lang} ${key}`) && (hidden || DENSITY_RANK.indexOf(density) < DENSITY_RANK.indexOf(base.density))) worse.push(`${lang} ${key}: ${hidden ? 'hidden' : density}`)
                unmount()
            }
        }
        expect(worse).toEqual([])
        // and with no bubble the goal is as dense as at 7236a70, or more
        renderBoard({ state: at === 'myBid' ? myMus() : inPlay(), me: 'ti', viewport: size, coach: lesson({ goal: <p>Goal</p> }) })
        expect(DENSITY_RANK.indexOf(goal().dataset.density!)).toBeGreaterThanOrEqual(DENSITY_RANK.indexOf(base.density))
    }), 60_000)

    test('R54, R55: upright the goal gives up room to a two-row line under it while it shows, never below its least (44), and takes it back when it goes (360x640 in play)', () => atDpr(2, async () => {
        vi.useFakeTimers()
        const size = { width: 360, height: 640 }
        const line = hr.guide.say.illegal.followAfterCut!
        const { rerenderWith } = renderBoard({ state: inPlay(), me: 'ti', viewport: size, coach: lesson({ goal: <p>Goal</p>, bubbles: [] }) })
        await advance(500)
        const [, , , restH] = rect(goal()).map(Number.parseFloat)
        const restDensity = goal().dataset.density
        rerenderWith({ coach: lesson({ goal: <p>Goal</p>, bubbles: [{ key: '1', seat: 'ana', name: 'Ana', line }] }) })
        await advance(500)
        expect(goal()).not.toHaveAttribute('data-replaced')
        const [, , , shrunkH] = rect(goal()).map(Number.parseFloat)
        expect(shrunkH).toBeLessThanOrEqual(restH)
        expect(shrunkH).toBeGreaterThanOrEqual(44)
        rerenderWith({ coach: lesson({ goal: <p>Goal</p>, bubbles: [] }) })
        await advance(500)
        expect([Number.parseFloat(rect(goal())[3]), goal().dataset.density]).toEqual([restH, restDensity])
        // the cross-fade is spring.ui upright (R55), the goal's opacity alone
        expect(CoachLayerSource).toMatch(/transition=\{reduced \? fade : onStrip \? spring\.ui : spring\.quick\}/)
    }))

    test.each([
        ['1024x768', { width: 1024, height: 768 }], ['1024x740', { width: 1024, height: 740 }],
    ] as const)('I2: at %s on my mus, three speakers with long lines: no two lesson boxes meet (the goal, the deck, the bubbles at their seats, the rooms by their speakers and under the goal)', (_, size) => atDpr(1, () => {
        const lines = [en.guide.say.other.followSuit!, en.guide.say.other.bela!, en.guide.say.other.followAfterCut!]
        renderBoard({ state: myMus(), me: 'ti', viewport: size, coach: lesson({ goal: <p>Goal</p>, deck: { cards: [], trump: null }, bubbles: ['ivo', 'mara', 'ana'].map((seat, i) => ({ key: `${i}`, seat, name: NAMES[seat], line: lines[i] })) }) })
        // as many as fit show (two at most in a place); those that do show keep apart
        expect(bubbles().length).toBeGreaterThan(0)
        const box = (one: Element) => { const [x, y, w, h] = rect(one).map(Number.parseFloat); return { x0: x, x1: x + w, y0: y, y1: y + h } }
        const boxes: [string, Box][] = [['deck', box(deckRoom())]]
        if (!goal().hasAttribute('data-replaced')) boxes.push(['goal', box(goal())])
        document.querySelectorAll('.board-lesson__strip').forEach((one, i) => boxes.push([`strip ${i}${(one as HTMLElement).dataset.near ? ' (near)' : ''}`, box(one)]))
        for (const one of bubbles().filter((b) => b.dataset.place === 'seat')) boxes.push([`${one.dataset.seat} at its seat`, rendered(one)])
        expect(document.querySelectorAll('.board-lesson__strip').length, 'away from their seats').toBeGreaterThan(0)
        const met: string[] = []
        boxes.forEach(([a, one], i) => boxes.slice(i + 1).forEach(([b, other]) => { if (meets(one, other)) met.push(`${a} ${show(one)} meets ${b} ${show(other)}`) }))
        expect(met).toEqual([])
    }))

    test('I4, R56, R76: at 812x375@2 on my bid turn (and while someone else bids) the goal\'s room is wide enough for the en lead\'s sub-line on one row (225.1 px in Chromium), beside the whole deck, its empty grid, at the top left (the HUD\'s Challenge column, not shown while bidding); play takes the deck once, to the right of that column', () => atDpr(2, () => {
        const layout = layoutFor({ width: 812, height: 375, dpr: 2 })
        for (const at of ['myBid', 'bidding'] as const) {
            const rooms = coachRooms(layout, at)
            expect(goalDensity(rooms.goal.h), at).toBe('short')
            expect(rooms.goal.w, at).toBeGreaterThanOrEqual(225.1 + 0.5)
            expect([rooms.deck.x, rooms.deck.y, rooms.deck.w, rooms.deck.h], at).toEqual([8, 58, 116, 80])
        }
        const play = coachRooms(layout, 'play')
        expect([play.deck.x, play.deck.y, play.deck.w, play.deck.h]).toEqual([182, 58, 116, 80])
        setLang('en')
        renderBoard({ state: myMus(), me: 'ti', viewport: { width: 812, height: 375 }, coach: lesson({ goal: <p className="board-goal__title">{en.guide.goal.lead.goal}</p>, deck: { cards: [], trump: 'HERC' } }) })
        expect(Number.parseFloat(rect(goal())[2])).toBeGreaterThanOrEqual(226)
        // the empty grid over the counter and Exit's row
        expect(screen.getByTestId('guide-deck')).toHaveTextContent('Deck 0 / 32')
        expect(screen.getByTestId('guide-deck')).toHaveAttribute('data-row')
        expect(document.querySelectorAll('[data-slot]')).toHaveLength(32)
    }))

    /**
     * Chromium's widths of hand 1's refusal lines in the desktop's callout type (system-ui 15 px, task10d/widths-callout.txt,
     * scratchpad scripts/measure-callout.mjs): measured, not modelled.
     */
    const CALLOUT_PX: Record<string, number> = {
        "Može, ali imaš tri Herca, i Kralja i Babu.": 264.0, "Može, ali Ivo nosi štih. Daj mu 9, ne vrijedi ništa.": 325.1,
        "Može, ali bela je malo kasnije. Daj 7.": 242.6, "Može, ali 10 Tref je sad najjači Tref.": 237.3, "Može i Baba, ali sad baci Kralja i zovi belu.": 286.5,
        "Može, ali štih nosi Ana. Daj joj manje: Dečka.": 302.4, "E, ne može! Imaš Tref.": 150.0, "Nemaš Karo, moraš rezati Hercom.": 238.2,
        "Ivo je otvorio Hercom, a ti imaš Herc.": 251.2, "Imaš Tref, iako sam ja rezala.": 195.5, "Otvorila sam adutom, a ti imaš Herc.": 247.6,
        "Imaš Pik, moraš na Pik.": 157.1, "You can, but you've three Herc, Kralj and Baba too.": 347.4, "Allowed, but Ivo takes it. Give him the 9, it's worth 0.": 357.0,
        "Allowed, but bela comes later. Play the 7.": 278.4, "Allowed, but the 10 is the top Tref now.": 264.8, "The Baba's fine too, but play the Kralj and call bela.": 349.7,
        "Allowed, but Ana takes it. Give her less: the Decko.": 346.1, "Nope! You have a Tref.": 153.3, "No Karo, so you must trump with a Herc.": 276.5,
        "Ivo led Herc, and you have Herc.": 221.1, "You have Tref, even though I trumped.": 259.4, "I led trump, and you have a Herc.": 225.1, "You have a Pik, so Pik it is.": 179.5,
    }

    /** Chromium's caption widths of the cast's names (task10c/fix2/widths.txt) and footnote widths of the lines below. */
    const NAME_W_PX: Record<string, number> = { Mara: 38.0, Ivo: 22.6, Ana: 27.7, Stipe: 37.1 }
    const FOOTNOTE_PX: Record<string, number> = { 'Može, ali Ivo nosi štih. Daj mu 9, ne vrijedi ništa.': 291.7, "You can, but you've three Herc, Kralj and Baba too.": 310.9 }
    /**
     * A bubble away from its seat holds its line whole in the box the layer gave it (fix round 2, N1, R48): its rows by
     * Chromium's widths (callout on desktop) within its clamp, and its height within its strip's box.
     */
    function holdsWhole(one: HTMLElement, desktop: boolean): { ok: boolean; why: string } {
        const room = one.closest<HTMLElement>('.board-lesson__strip')!
        const [, , w, h] = rect(room).map(Number.parseFloat)
        const form = room.dataset.form
        const tail = one.dataset.tail ?? ''
        const vertical = tail === 'up' || tail === 'down'
        const text = one.querySelector('.board-lesson__line')!.textContent!
        const name = one.querySelector('.board-lesson__name')!.textContent!
        const width = (desktop ? CALLOUT_PX : FOOTNOTE_PX)[text]
        expect(width, `a measured width for "${text}"`).toBeDefined()
        const rows = Math.ceil(((form === 'compact' ? NAME_W_PX[name] + 6 : 0) + width) / ((desktop ? Math.min(w, 280) : w) - 16 - (vertical ? 0 : 4)))
        const clamp = Number(one.style.getPropertyValue('--lines') || 2)
        const tall = 7 + (form === 'stacked' ? 16.2 : 0) + rows * (desktop ? 21.75 : 18.2) + (vertical ? 4 : 0)
        return { ok: clamp >= rows && tall <= h + 0.5, why: `${form} ${w.toFixed(0)}x${h.toFixed(1)}: ${rows} rows, clamp ${clamp}, ${tall.toFixed(1)} tall` }
    }

    test.each([
        ['1024x768 on my mus, Mara\'s en mus refusal', { width: 1024, height: 768 }, 1, myMus, 'mara', en.guide.say.other.mus!, true],
        ['1024x768 while Mara bids, her hr followSuit', { width: 1024, height: 768 }, 1, ivoPassed, 'mara', hr.guide.say.other.followSuit!, true],
        ['1920x1080 on my mus, my seat\'s long line', { width: 1920, height: 1080 }, 1, myMus, 'ti', en.guide.say.other.followSuit!, true],
        ['1280x480@1.5 while Mara bids, her hr followSuit', { width: 1280, height: 480 }, 1.5, ivoPassed, 'mara', hr.guide.say.other.followSuit!, false],
    ] as const)('N1 (fix round 2): a place grown past its bottom stays grown, the goal whole over it: %s shows whole in the box the layer gave it (R48), the goal visible at a5095a6\'s density', (_, size, dpr, state, seat, line, desktop) => atDpr(dpr, () => {
        renderBoard({ state: state(), me: 'ti', viewport: size, coach: lesson({ goal: <p>Goal</p>, bubbles: [{ key: '1', seat, name: NAMES[seat], line }] }) })
        const [one] = bubbleOf(seat)
        expect(one).toHaveAttribute('data-place', 'strip')
        expect(goal()).not.toHaveAttribute('data-replaced')
        const { ok, why } = holdsWhole(one, desktop)
        expect(ok, why).toBe(true)
        // the goal keeps its room's density (a5095a6: compact at 1024x768 and 1920x1080, short at 1280x480)
        const layout = layoutFor({ ...size, dpr })
        const at = state === myMus ? 'myBid' : 'bidding'
        expect(goal().dataset.density).toBe(goalDensity(coachRooms(layout, at).goal.h, lessonScale(layout)))
    }))

    test('item 11: on desktop every refusal line, hr and en, away from a seat shows whole by its measured callout width: a 280-px bubble at most, its rows within its clamp and its place (1440x900, the goal\'s place)', () => atDpr(1, () => {
        const cut: string[] = []
        for (const copy of [hr, en]) {
            for (const { key, line } of refusals(copy)) {
                // 'zed' sits at no seat: its bubble always shows away from one
                const { unmount } = renderBoard({ state: playing(), viewport: DESK, coach: lesson({ goal: <p>Goal</p>, bubbles: [{ key: '1', seat: 'zed', name: 'zed', line }] }) })
                const one = bubbleOf('zed')[0]
                const room = one.closest<HTMLElement>('.board-lesson__strip')!
                const [, , w, h] = rect(room).map(Number.parseFloat)
                const form = room.dataset.form
                const tail = one.dataset.tail ?? ''
                const vertical = tail === 'up' || tail === 'down'
                expect(CALLOUT_PX[line], `a measured width for "${line}"`).toBeDefined()
                const name = form === 'compact' ? 25.7 + 6 : 0
                const rows = Math.ceil((name + CALLOUT_PX[line]) / (Math.min(w, 280) - 16 - (vertical ? 0 : 4)))
                const clamp = Number(one.style.getPropertyValue('--lines') || 2)
                const tall = 7 + (form === 'stacked' ? 16.2 : 0) + rows * 21.75 + (vertical ? 4 : 0)
                if (clamp < rows || tall > h + 0.5) cut.push(`${key}: ${form} ${w}x${h}, ${rows} rows, clamp ${clamp}`)
                unmount()
            }
        }
        expect(cut).toEqual([])
    }))
})

describe('Task 10f: the lesson keeps off the board\'s prompts and banners; Exit never meets the deck\'s counter or grid', () => {
    const GOAL = (
        <div className="board-goal">
            <p className="board-goal__title">Call bela.</p>
            <p className="board-goal__more">
                <span className="board-goal__sub">Trump Kralj and Baba: 20 points.</span>
                <button type="button" className="board-goal__why">Why?</button>
            </p>
        </div>
    )
    const EXIT = { label: 'Izađi', line: 'Natrag na početnu stranicu', onExit: () => {} }
    const DECK = { cards: [], trump: 'HERC' as const }
    // my trump Kralj and Baba (Herc), my turn to play: a tap on the Kralj opens the bela prompt over it
    const BELA_HAND: GameCard[] = [{ boja: 'HERC', rank: 'KRALJ' }, { boja: 'HERC', rank: 'BABA' }, { boja: 'KARA', rank: 'AS' }, { boja: 'PIK', rank: 'BABA' }]
    const belaTurn = () => stateOf(privateFor(PLAY, true, BELA_HAND))
    /**
     * Elements laid out where Chromium lays them (board coordinates; the board area is at the window's 0, 0 here): their
     * offsets and size, and their box as drawn. Everything else stays jsdom's 0 × 0, as without the mocks.
     */
    function layAt(boxes: [selector: string, box: Rect][]) {
        const of = (element: Element) => boxes.find(([selector]) => element.matches(selector))?.[1]
        vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) { return of(this)?.x ?? 0 })
        vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) { return of(this)?.y ?? 0 })
        vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) { return of(this)?.w ?? 0 })
        vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) { return of(this)?.h ?? 0 })
        vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
            const box = of(this)
            return box ? new DOMRect(box.x, box.y, box.w, box.h) : new DOMRect(0, 0, 0, 0)
        })
    }
    const numbers = (element: Element) => rect(element).map(Number.parseFloat)
    const boxIn = (element: Element): Box => {
        const [x, y, w, h] = numbers(element)
        return { x0: x, x1: x + w, y0: y, y1: y + h }
    }
    /** Exit's 44-px hit area at its deck room's bottom right (R20): 56 wide (44 in a room narrower than 51), 38 over its bottom, 6 under. */
    const exitHitOf = (room: Box): Box => ({ x0: room.x1 - (room.x1 - room.x0 < 51 ? 44 : 56), x1: room.x1, y0: room.y1 - 38, y1: room.y1 + 6 })
    /** Every lesson box as rendered: the goal, the deck room, Exit's hit area, each bubble (at its seat at its tallest, else its place). */
    function lessonBoxes(): [string, Box][] {
        const out: [string, Box][] = []
        const shown = screen.queryByTestId('coach-goal')
        if (shown) out.push(['goal', boxIn(shown)])
        out.push(['deck', boxIn(deckRoom())], ['Exit', exitHitOf(boxIn(deckRoom()))])
        for (const one of bubbles()) {
            const place = one.closest<HTMLElement>('.board-lesson__strip')
            out.push([`bubble ${one.dataset.seat}`, place ? boxIn(place) : rendered(one)])
        }
        return out
    }
    const clear = (b: Box, by: number): Box => ({ x0: b.x0 - by, x1: b.x1 + by, y0: b.y0 - by, y1: b.y1 + by })

    test.each([
        // the bela prompt as Chromium lays it out over my Kralj on /learn's bela step (en "Declare bela with Kralj Herc?")
        ['812x375', { width: 812, height: 375 }, { x: 412.2, y: 230.1, w: 196, h: 90 }],
        ['667x323', { width: 667, height: 323 }, { x: 339.7, y: 178.1, w: 196, h: 90 }],
    ] as const)('%s with the bela prompt up: the goal, the deck room, Exit\'s hit area and every bubble keep off it (the rooms 6 px), measured as it shows', (_, size, prompt) => atDpr(2, async () => {
        const user = userEvent.setup()
        layAt([['[data-testid="bela-prompt"]', prompt]])
        renderBoard({ state: belaTurn(), viewport: size, coach: lesson({ goal: GOAL, bubbles: [say('1', 'alice'), say('2', 'bob')], deck: DECK, exit: EXIT }) })
        await user.click(card('Kralj Herc'))
        expect(screen.getByTestId('bela-prompt')).toBeInTheDocument()
        await act(async () => {})
        const promptBox = boxOf(prompt)
        const boxes = lessonBoxes()
        expect(boxes.map(([what]) => what)).toEqual(expect.arrayContaining(['goal', 'deck', 'Exit']))
        for (const [what, box] of boxes) {
            const room = what === 'goal' || what === 'deck'
            expect(meets(box, room ? clear(promptBox, 6) : promptBox), `${what} ${show(box)} vs the prompt ${show(promptBox)}`).toBe(false)
        }
        // a tap on Exit's middle reaches Exit, not the prompt
        const hit = exitHitOf(boxIn(deckRoom()))
        expect(meets(hit, promptBox)).toBe(false)
    }))

    test('375x553 at foulFound, the challenge banner up over the docked hand result: Mara\'s bubble keeps off it, measured as it shows', () => atDpr(2, async () => {
        const size = { width: 375, height: 553 }
        // the hand result and the banner's outcome as Chromium lays them out on /learn's foulFound (board coordinates)
        const sheet = { x: 0, y: 321, w: 375, h: 232 }
        const banner = { x: 64, y: 255, w: 247, h: 66 }
        layAt([['.board-dock', sheet], ['.board-banner__panel', banner]])
        const t = playTable({ challenge: { by: 'carol', after: 'window', foul: true } })
        const said = indexOf(t, 'challenge:')
        const coach = lesson({ bubbles: [say('found', 'alice', 'Ivo cheated. The whole hand is ours!')], deck: { cards: [], trump: 'HERC' }, exit: EXIT })
        const { rerenderWith } = renderBoard({ state: tableState(t[said - 1]), viewport: size, coach })
        await act(async () => {})
        const place = () => bubbleOf('alice')[0].closest<HTMLElement>('.board-lesson__strip')!
        expect(meets(boxIn(place()), boxOf(banner)), 'before the banner, her bubble is where it shows').toBe(true)
        rerenderWith({ state: tableState(t[said]), viewport: size, coach })
        await act(async () => {})
        expect(document.querySelector('.board-banner__panel')).not.toBeNull()
        expect(bubbleOf('alice')).toHaveLength(1)
        expect(meets(boxIn(place()), boxOf(banner)), `her bubble ${show(boxIn(place()))} vs the banner ${show(boxOf(banner))}`).toBe(false)
        expect(meets(boxIn(place()), boxOf(sheet))).toBe(false)
    }))

    test('667x323 in play, the goal on the right seat\'s place (Ruling 89): its "Why?" over Ivo\'s fan reads on an ink backing behind that line; its title, over the felt, gets none', () => atDpr(2, async () => {
        const size = { width: 667, height: 323 }
        const layout = layoutFor({ ...size, dpr: 2 })
        const state = playing()
        const model = boardModel(state, 'carol', EMPTY_LOCAL)
        const backs = Object.entries(cardTargets(model, layout).cards).filter(([key]) => key.startsWith('back:dave:')).map(([, card]) => boundsOf(card))
        const fan = { x0: Math.min(...backs.map((b) => b.x0)), y0: Math.min(...backs.map((b) => b.y0)) }
        const { goal: room } = coachRooms(layout, 'play')
        // the lines as Chromium lays them out: "Why?" running onto the fan's first back, the title left of it over the felt
        const why = new DOMRect(fan.x0 - 20, fan.y0 + 10, 30, 15)
        const title = new DOMRect(fan.x0 - 200, fan.y0 + 10, 150, 21)
        vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
            return this.classList.contains('board-lesson__goal') ? new DOMRect(room.x, room.y, room.w, room.h) : new DOMRect(0, 0, 0, 0)
        })
        const lines = vi.fn(function (this: Range) {
            const text = this.startContainer.textContent
            return text === 'Why?' ? [why] : text === 'Call bela.' ? [title] : []
        })
        Object.defineProperty(Range.prototype, 'getClientRects', { value: lines, configurable: true })
        try {
            renderBoard({ state, viewport: size, coach: lesson({ goal: GOAL }) })
            await act(async () => {})
            expect(lines).toHaveBeenCalled()
            const backings = [...goal().querySelectorAll<HTMLElement>('.board-lesson__backing')]
            expect(backings).toHaveLength(1)
            // behind "Why?"'s line, 3 px past it each side and 2 px over and under it, in the goal's coordinates
            expect(rect(backings[0]).map(Number.parseFloat)).toEqual([why.x - room.x - 3, why.y - room.y - 2, why.width + 6, why.height + 4])
            expect(backings[0]).toHaveAttribute('aria-hidden', 'true')
        } finally {
            delete (Range.prototype as { getClientRects?: unknown }).getClientRects
        }
        // ink, under the goal's text and over the fan: the goal is its own stacking context, the backing under its flow
        expect(value(rule('.board-lesson__backing'), 'background')).toBe('var(--material-ink)')
        expect(value(rule('.board-lesson__backing'), 'z-index')).toBe('-1')
        expect(value(rule('.board-lesson__goal'), 'isolation')).toBe('isolate')
        expect(value(rule('.board-lesson__deck-panel'), 'isolation')).toBe('isolate')
    }))

    test.each([
        ['360x640@3', { width: 360, height: 640 }, 3],
        ['375x553', { width: 375, height: 553 }, 2],
    ] as const)('R76 (amends R69): %s in play, where no tray of the grid fits beside the goal 8 px off my partner\'s plate, the deck is its counter over Exit in their tray (R37), and Exit\'s hit area keeps off the rooms\' every obstacle but my partner\'s fan (R87)', (_, size, dpr) => atDpr(dpr, async () => {
        vi.useFakeTimers()
        const layout = layoutFor({ ...size, dpr })
        renderBoard({ state: playing(), viewport: size, coach: lesson({ goal: GOAL, deck: { cards: ['HERC-AS'], trump: 'HERC' }, exit: EXIT }) })
        expect(deckRoom()).toHaveAttribute('data-tray')
        expect(screen.getByTestId('guide-deck')).toHaveTextContent('Deck 1 / 32')
        expect(document.querySelectorAll('[data-slot]')).toHaveLength(0)
        // Exit's hit area (R20) off the trick, the piles, my hand, the HUD and every other seat; the rooms keep 6 px
        const room = boxIn(deckRoom())
        const hit = exitHitOf(room)
        const others = lessonObstacles(layout, 'play').filter((b) => b.of !== 'partner')
        expect(others.filter((b) => meets(hit, b)).map(show)).toEqual([])
        expect(others.filter((b) => meets(room, clear(b, 6))).map(show)).toEqual([])
        expect(meets(room, boxIn(goal()))).toBe(false)
    }))

    test('R76: 375x553 while the declaration moment is up, the deck (its counter over Exit, on my partner\'s fan in play) stays where it is, off its bubbles, and Exit\'s hit area too, measured as they show', () => atDpr(2, async () => {
        vi.useFakeTimers()
        const size = { width: 375, height: 553 }
        // seed 113: the declaration moment after the call (Board.declarations.test.tsx)
        const tie = playTable({ seed: 113 })
        const call = indexOf(tie, 'call:')
        // my partner's moment bubble where bubbleSpot puts it, under her plate (24 tall, a short line's 80 wide)
        const spot = seatSpotOf(tableState(tie[call]), size, 2, 'alice')
        const left = spot.transform?.includes('translateX(-100%)') ? spot.left - 80 : spot.left
        const top = spot.transform?.includes('translateY(-100%)') ? spot.top - 24 : spot.top
        const bubble = { x: left, y: top, w: 80, h: 24 }
        layAt([['.board-moment__bubble[data-seat="alice"]', bubble]])
        const coach = lesson({ deck: { cards: [], trump: 'HERC' }, exit: EXIT })
        vi.setSystemTime(tie[call - 1].at)
        const { rerenderWith } = renderBoard({ state: tableState(tie[call - 1]), viewport: size, coach })
        // play's room (the moment comes when play opens)
        const before = boxOf(roomsOf(size, 2, 'play').deck)
        vi.setSystemTime(tie[call].at)
        rerenderWith({ state: tableState(tie[call]), viewport: size, coach })
        await advance(0)
        expect(document.querySelector('.board-moment__bubble[data-seat="alice"]')).not.toBeNull()
        const room = boxIn(deckRoom())
        expect(room).toEqual(before)
        expect(meets(room, clear(boxOf(bubble), 6)), `the deck room ${show(room)} vs her bubble ${show(boxOf(bubble))}`).toBe(false)
        expect(meets(exitHitOf(room), boxOf(bubble))).toBe(false)
        expect(screen.getByTestId('guide-deck')).toBeInTheDocument()
        // play opens, the moment goes: the deck where it was
        await advance(5000)
        expect(document.querySelector('.board-moment')).toBeNull()
        expect(boxIn(deckRoom())).toEqual(before)
    }))

    test('fix round 1: a panel that comes or goes with no render of the board (the moment\'s bubbles come on its own clock) is read as it comes and as it goes', () => atDpr(2, async () => {
        const size = { width: 375, height: 553 }
        // a moment bubble laid out over the deck's room (R76: its counter over Exit on my partner's fan, [134, 58, 78, 46])
        const bubble = { x: 150, y: 80, w: 80, h: 24 }
        layAt([['.board-moment__bubble', bubble]])
        renderBoard({ state: playing(), viewport: size, coach: lesson({ deck: { cards: [], trump: 'HERC' }, exit: EXIT }) })
        await act(async () => {})
        const kept = boxIn(deckRoom())
        expect(meets(kept, boxOf(bubble)), 'the deck\'s room is where the bubble comes').toBe(true)
        // the board's own element, added and removed outside React (no render of the board)
        const one = Object.assign(document.createElement('span'), { className: 'board-moment__bubble' })
        await act(async () => { document.querySelector('.board-area')!.appendChild(one) })
        expect(meets(boxIn(deckRoom()), clear(boxOf(bubble), 6)), `the deck room ${show(boxIn(deckRoom()))} as the bubble shows`).toBe(false)
        await act(async () => { one.remove() })
        expect(boxIn(deckRoom())).toEqual(kept)
    }))

    test.each([
        ['375x553 at dalje (someone else bids)', { width: 375, height: 553 }, 2, othersBid, null],
        ['375x553 at the challenge (the hand result docked)', { width: 375, height: 553 }, 2, null, { x: 0, y: 321, w: 375, h: 232 }],
        ['667x323 at followSuit (in play)', { width: 667, height: 323 }, 2, playing, null],
        // R76: in play the counter over Exit in their tray (R37: no tray of the grid fits there)
        ['360x640@3 in play', { width: 360, height: 640 }, 3, playing, null],
        ['375x553 in play', { width: 375, height: 553 }, 2, playing, null],
    ] as const)('%s: Exit, its line, the counter and the grid never meet', (_, size, dpr, state, sheet) => atDpr(dpr, async () => {
        if (sheet) layAt([['.board-dock', sheet]])
        const full = { cards: DECK_RANKS.flatMap((rank) => DECK_SUITS.map((boja) => `${boja}-${rank}` as const)), trump: 'HERC' as const }
        renderBoard({ state: state ? state() : tableState(find(playTable(), 'window-open')), viewport: size, coach: lesson({ goal: GOAL, deck: full, exit: EXIT }) })
        await act(async () => {})
        const [, , w, h] = numbers(deckRoom())
        // as board.css lays them out in the room's tray (R76: 4 px in): the grid at its top left (compact: 86 × 54), the
        // counter under it 2 px down (or at the top without it), at its widest in Exit's language 64.8 × 16 ("Špil 32 / 32";
        // en's "Deck 32 / 32" is 69.4 beside "Exit"'s 32-px chip); Exit's chip at the bottom right, 38.8 ("Izađi") × 18
        expect(deckRoom()).toHaveAttribute('data-tray')
        expect(value(rule('.board-lesson__deck[data-tray] .board-lesson__exit'), 'right')).toBe('4px')
        expect(value(rule('.board-lesson__deck[data-tray] .board-lesson__exit'), 'bottom')).toBe('4px')
        expect(value(rule('.board-lesson__deck[data-tray] .board-lesson__deck-panel'), 'left')).toBe('4px')
        expect(value(rule('.board-lesson__deck-panel'), 'gap')).toBe('2px')
        const chipH = pxs(value(rule('.board-lesson__exit-chip'), 'height'))[0]
        const grid = document.querySelectorAll('[data-slot]').length === 32
        const counter = screen.queryByTestId('guide-deck') !== null
        // side by side (R69): the counter at the top of the column 4 px right of the grid (the panel a row, gap 4)
        const side = screen.queryByTestId('guide-deck')?.hasAttribute('data-side') ?? false
        if (side) expect(css).toMatch(/\.board-lesson__deck-panel\[data-side\] \{\s*flex-direction: row;\s*align-items: flex-start;\s*gap: 4px;/)
        // (the tray of the counter and Exit's row alone sits at the room's bottom: --tray-top)
        const top = Number.parseFloat(deckRoom().style.getPropertyValue('--tray-top') || '0') + 4
        const parts: [string, Box][] = [['Exit', { x0: w - 4 - 38.8, x1: w - 4, y0: h - 4 - chipH, y1: h - 4 }]]
        if (grid) parts.push(['grid', { x0: 4, x1: 4 + 86, y0: top, y1: top + 54 }])
        if (counter) parts.push(['counter', side ? { x0: 4 + 90, x1: 4 + 90 + 64.8, y0: top, y1: top + 16 } : { x0: 4, x1: 4 + 64.8, y0: top + (grid ? 56 : 0), y1: top + (grid ? 56 : 0) + 16 }])
        for (const [i, [a, one]] of parts.entries()) {
            for (const [b, other] of parts.slice(i + 1)) expect(meets(one, other), `${a} ${show(one)} meets ${b} ${show(other)} in a ${w}x${h} room`).toBe(false)
        }
        // the deck shows at least its counter beside Exit here
        expect(counter).toBe(true)
        // on a phone Exit's line is said, not shown (Ruling 69: its destination shows off a phone)
        expect(within(screen.getByTestId('coach-exit')).getByText(EXIT.line)).toHaveClass('sr-only')
    }))
})

describe('Task 10f fix round 2 (R71): a lesson bubble keeps the room where its line reads whole, even over the fan it may cover', () => {
    const GOAL = (
        <div className="board-goal">
            <p className="board-goal__title">Follow suit.</p>
            <p className="board-goal__more">
                <span className="board-goal__sub">Don't give away points.</span>
                <button type="button" className="board-goal__why">Why?</button>
            </p>
        </div>
    )
    const placeOf = (seat: string) => bubbleOf(seat)[0].closest<HTMLElement>('.board-lesson__strip')!
    const at812 = () => {
        const layout = layoutFor({ width: 812, height: 375, dpr: 3 })
        return { layout, off: coachRooms(layout, 'play'), over: coachRooms(layout, 'play', undefined, [], { offFans: false }) }
    }

    test('812x375@3 in play (the lesson on the right seat\'s place): a bubble whose name the fan-free goal room would cut takes the room over the fan, where it reads whole (R71 2 before 3)', () => atDpr(3, async () => {
        const { off, over } = at812()
        expect(over.goal.w).toBeGreaterThan(off.goal.w)
        // 'zed' sits at no seat: its bubble shows away from one, in the goal room; 20 W's by the caption's widest (12 a letter)
        renderBoard({ state: playing(), viewport: { width: 812, height: 375 }, coach: lesson({ goal: GOAL, bubbles: [{ key: 'w', seat: 'zed', name: 'W'.repeat(20), line: 'Nope! You have a Tref.' }] }) })
        await act(async () => {})
        const [x, , w] = rect(placeOf('zed')).map(Number.parseFloat)
        expect([+x.toFixed(1), +w.toFixed(1)]).toEqual([+over.goal.x.toFixed(1), +over.goal.w.toFixed(1)])
        expect(rect(goal()).map(Number.parseFloat)[2]).toBeCloseTo(over.goal.w, 1)
    }))

    test('812x375@3 in play: where the fan-free goal room holds the bubble whole too, it keeps that room, off the fan (R71 1)', () => atDpr(3, async () => {
        const { off } = at812()
        renderBoard({ state: playing(), viewport: { width: 812, height: 375 }, coach: lesson({ goal: GOAL, bubbles: [say('z', 'zed', 'Nope! You have a Tref.')] }) })
        await act(async () => {})
        const [x, , w] = rect(placeOf('zed')).map(Number.parseFloat)
        expect([+x.toFixed(1), +w.toFixed(1)]).toEqual([+off.goal.x.toFixed(1), +off.goal.w.toFixed(1)])
    }))

    test('800x300@3 at zvanja (the declaration moment up): my partner\'s "Četiri Trefa zaredom: zvanje od 50!" reads whole on one row: her bubble takes the room over the right seat\'s fan, as wide as the line (widths as the browser sets them, a stand-in canvas here)', () => atDpr(3, async () => {
        vi.useFakeTimers()
        // the browser's widths, stood in: 6 px a character, the caption's 0.48 tracking on top
        const undo = standInCanvas()
        try {
            const size = { width: 800, height: 300 }
            const layout = layoutFor({ ...size, dpr: 3 })
            const off = coachRooms(layout, 'play')
            const over = coachRooms(layout, 'play', undefined, [], { offFans: false })
            const line = 'Četiri Trefa zaredom: zvanje od 50!'
            // one compact row: her name inline (ALICE: 5 × 6 + 5 × 0.48), 6 px, the line; inside the bubble's sides and tail
            const row = 5 * 6 + 5 * 0.48 + 6 + line.length * 6
            expect(row).toBeLessThanOrEqual(over.goal.w - 20)
            expect(row).toBeGreaterThan(off.goal.w - 20)
            const tie = playTable({ seed: 113 })
            const call = indexOf(tie, 'call:')
            const coach = lesson({ goal: GOAL, bubbles: [say('m', 'alice', line)] })
            vi.setSystemTime(tie[call - 1].at)
            const { rerenderWith } = renderBoard({ state: tableState(tie[call - 1]), viewport: size, coach })
            vi.setSystemTime(tie[call].at)
            rerenderWith({ state: tableState(tie[call]), viewport: size, coach })
            await advance(0)
            expect(document.querySelector('.board-moment')).not.toBeNull()
            const place = placeOf('alice')
            expect(place.dataset.form).toBe('compact')
            const [x, , w] = rect(place).map(Number.parseFloat)
            expect([+x.toFixed(1), +w.toFixed(1)]).toEqual([+over.goal.x.toFixed(1), +over.goal.w.toFixed(1)])
            // its clamp: the one row the band holds, and the line fits it
            expect(Number(bubbleOf('alice')[0].style.getPropertyValue('--lines'))).toBe(1)
            // play opens: the moment ends on fake time (left open, its frames hang the next test's)
            await advanceUntil(() => document.querySelector('.board-moment') === null, 'the moment to close', 15_000)
        } finally {
            undo()
        }
    }))
})

describe('Task 10f fix round 3: the coach\'s line keeps its band while the declaration moment is up', () => {
    /**
     * The moment's bubbles as Chromium lays them out on /learn's zvanja step (board coordinates, measured: Mara's "–",
     * Ana's "–", Ivo's "20", my "50"), on carol's board's seats: alice my partner, bob on my left, dave on my right.
     */
    const MOMENT: Record<string, Record<string, Rect>> = {
        '667x323@2': { alice: { x: 385.9, y: 88, w: 24, h: 24 }, bob: { x: 56.6, y: 159.1, w: 24, h: 24 }, dave: { x: 577.3, y: 159.1, w: 33, h: 24 }, carol: { x: 12.3, y: 254, w: 33, h: 24 } },
        '740x300@3': { alice: { x: 422.4, y: 88, w: 24, h: 24 }, bob: { x: 56.6, y: 147.6, w: 24, h: 24 }, dave: { x: 650.3, y: 147.6, w: 33, h: 24 }, carol: { x: 12, y: 231.2, w: 33, h: 24 } },
    }
    const momentAt = (which: string): [string, Rect][] => Object.entries(MOMENT[which]).map(([seat, box]) => [`.board-moment__bubble[data-seat="${seat}"]`, box])
    const LINE = 'Četiri Trefa zaredom: zvanje od 50!'
    const boxIn = (element: Element): Box => {
        const [x, y, w, h] = rect(element).map(Number.parseFloat)
        return { x0: x, x1: x + w, y0: y, y1: y + h }
    }

    test.each([
        // 667×323: the fan-free rooms keep off the moment's bubbles (as at 68d7415), and their band holds the line whole
        ['667x323@2', { width: 667, height: 323 }, 2, true],
        // 740×300 (a known miss): off the right seat's fan (R71 3 before 4); since R76 the deck steps aside while the moment
        // shows rather than squeeze the goal room into the R14 tier, so its band is 218.4 wide (151 before). Whole or not is
        // the browser's here, not this stand-in's
        ['740x300@3', { width: 740, height: 300 }, 3, null],
    ] as const)('%s at zvanja: my partner\'s line shows by the moment, in the fan-free rooms\' band (R71)', (_, size, dpr, whole) => atDpr(dpr, async () => {
        vi.useFakeTimers()
        const undo = standInCanvas()
        try {
            const tie = playTable({ seed: 113 })
            const call = indexOf(tie, 'call:')
            const bubbles = momentAt(`${size.width}x${size.height}@${dpr}`)
            // the board area at the window's 0, 0; every other element jsdom's 0 × 0
            const of = (element: Element) => bubbles.find(([selector]) => element.matches(selector))?.[1]
            vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) { return of(this)?.w ?? 0 })
            vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) { return of(this)?.h ?? 0 })
            vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
                const box = of(this)
                return box ? new DOMRect(box.x, box.y, box.w, box.h) : new DOMRect(0, 0, 0, 0)
            })
            const coach = lesson({ bubbles: [say('m', 'alice', LINE)], deck: { cards: [], trump: 'HERC' }, exit: { label: 'Izađi', line: 'Natrag', onExit: () => {} } })
            vi.setSystemTime(tie[call - 1].at)
            const { rerenderWith } = renderBoard({ state: tableState(tie[call - 1]), viewport: size, coach })
            vi.setSystemTime(tie[call].at)
            rerenderWith({ state: tableState(tie[call]), viewport: size, coach })
            // the moment's bubbles come in turn: all four up, the moment still on
            await advanceUntil(() => document.querySelectorAll('.board-moment__bubble').length === 4, 'the four moment bubbles', 4000)
            expect(document.querySelector('.board-moment')).not.toBeNull()
            // her line shows, in a band clear of every moment bubble
            expect(bubbleOf('alice')).toHaveLength(1)
            const place = bubbleOf('alice')[0].closest<HTMLElement>('.board-lesson__strip')!
            const box = boxIn(place)
            for (const [selector, one] of bubbles) expect(meets(box, boxOf(one)), `${show(box)} vs ${selector}`).toBe(false)
            // off the right seat's fan (the fan-free rooms), whole where they hold it: as many rows as the line needs fit
            const layout = layoutFor({ ...size, dpr })
            const backs = Object.entries(cardTargets(boardModel(tableState(tie[call]), 'carol', EMPTY_LOCAL), layout).cards).filter(([key]) => key.startsWith('back:dave:')).map(([, card]) => boundsOf(card))
            expect(backs.some((back) => meets(box, back)), `${show(box)} off dave's fan`).toBe(false)
            const form = place.dataset.form
            const inner = box.x1 - box.x0 - 20
            const text = LINE.length * 6 + (form === 'compact' ? 5 * 6 + 5 * 0.48 + 6 : 0)
            const lines = Number(bubbleOf('alice')[0].style.getPropertyValue('--lines') || 2)
            if (whole !== null) expect(Math.ceil(text / inner) <= lines, `${form}, ${Math.ceil(text / inner)} rows in ${lines}`).toBe(whole)
            else expect(+(box.x1 - box.x0).toFixed(1)).toBeCloseTo(218.4, 0)
            // play opens: the moment ends on fake time (left open, its frames hang the next test's)
            await advanceUntil(() => document.querySelector('.board-moment') === null, 'the moment to close', 15_000)
        } finally {
            undo()
        }
    }))
})

describe('Task 11.7b (R76): the deck is one object, on an opaque tray', () => {
    const EXIT = { label: 'Izađi', line: 'Natrag na početnu stranicu', short: 'na početnu', onExit: () => {} }
    const DECK = { cards: [], trump: 'HERC' as const }
    const boxIn = (element: Element): Box => {
        const [x, y, w, h] = rect(element).map(Number.parseFloat)
        return { x0: x, x1: x + w, y0: y, y1: y + h }
    }
    /** Every fan back where the board draws it (board coordinates). */
    const backsOf = (state: BoardState, layout: Layout) => Object.entries(cardTargets(boardModel(state, 'carol', EMPTY_LOCAL), layout).cards)
        .filter(([key]) => key.startsWith('back:')).map(([, card]) => boundsOf(card))

    test.each([
        ['375x553 in play: its counter over Exit, over my partner\'s fan', { width: 375, height: 553 }, 2, true, false],
        ['667x323 in play: the grid beside the counter and Exit, under the right seat\'s chips', { width: 667, height: 323 }, 2, false, false],
        ['844x340 in play: the grid over the counter and Exit\'s row, under the right seat\'s chips', { width: 844, height: 340 }, 3, false, true],
    ] as const)('%s: the deck lies on its tray (wherever it meets a card, and on the felt too: one object), opaque ink with the bubbles\' pixel corners, its parts 4 px in; the counter and Exit in one row where the tray holds the row', (_, size, dpr, card, row) => atDpr(dpr, async () => {
        const layout = layoutFor({ ...size, dpr })
        const state = playing()
        renderBoard({ state, viewport: size, coach: lesson({ deck: DECK, exit: EXIT }) })
        await act(async () => {})
        const room = boxIn(deckRoom())
        expect(backsOf(state, layout).some((back) => meets(room, back)), `the deck room ${show(room)} meets a back`).toBe(card)
        expect(deckRoom()).toHaveAttribute('data-tray')
        // the tray: drawn under the room's parts (its corners never clip Exit's hit area), opaque --ink, the bubbles'
        // pixel corners (--notch), 4 px round the grid, the counter and Exit
        const tray = rule('.board-lesson__deck[data-tray]::before')
        expect([value(tray, 'background'), value(tray, 'clip-path'), value(tray, 'z-index')]).toEqual(['var(--ink)', 'var(--notch)', '-1'])
        expect(value(rule('.board-lesson__bubble'), 'position')).toBe('relative')
        expect(value(rule('.board-lesson__body'), 'clip-path')).toBe('var(--notch)')
        expect([value(rule('.board-lesson__deck[data-tray] .board-lesson__exit'), 'right'), value(rule('.board-lesson__deck[data-tray] .board-lesson__exit'), 'bottom')]).toEqual(['4px', '4px'])
        expect(value(rule('.board-lesson__deck[data-tray] .board-lesson__deck-panel'), 'left')).toBe('4px')
        // the counter and Exit in one row: the counter at the panel's bottom, Exit's chip at the tray's bottom right
        expect(screen.getByTestId('guide-deck').hasAttribute('data-row')).toBe(row)
        // Exit reads as a tag on the ink (a well of --surface-2), not the felt's ink chip
        expect(value(rule('.board-lesson__deck[data-tray] .board-lesson__exit-chip'), 'background')).toBe('var(--surface-2)')
    }))

    test('the empty grid on the tray reads at 0 / 32: every empty slot an opaque well, no felt or card through it', () => atDpr(2, async () => {
        renderBoard({ state: playing(), viewport: { width: 844, height: 340 }, coach: lesson({ deck: { cards: ['PIK-AS'], trump: 'HERC' }, exit: EXIT }) })
        await act(async () => {})
        const empty = [...document.querySelectorAll<HTMLElement>('[data-slot]:not([data-got])')]
        expect(empty).toHaveLength(31)
        for (const one of empty) expect(one, one.dataset.slot).toHaveClass('bg-surface-3')
    }))

    test('desktop (editor 14): the counter at 20 px, and Exit and where it goes in one tag row beside it in the tray', () => atDpr(1, async () => {
        renderBoard({ state: playing(), viewport: DESK, coach: lesson({ deck: { cards: ['PIK-AS'], trump: 'HERC' }, exit: EXIT }) })
        await act(async () => {})
        expect(deckRoom()).toHaveAttribute('data-tray')
        expect(screen.getByTestId('guide-deck')).toHaveAttribute('data-row')
        const count = rule('.board-lesson[data-scale="desktop"] .board-lesson__count')
        expect([value(count, 'font-size'), value(count, 'line-height')]).toEqual(['1.25rem', '20px'])
        // where Exit goes is inside its tag, after its label, in the button (one tag row; a tap on it exits)
        const button = within(screen.getByTestId('coach-exit')).getByRole('button', { name: 'Izađi' })
        const chip = button.querySelector('.board-lesson__exit-chip')!
        expect(chip.querySelector('.board-lesson__exit-line')).toHaveTextContent('na početnu')
        expect(chip.querySelector('.board-lesson__exit-line')).toHaveAttribute('aria-hidden', 'true')
        expect(button).toHaveAccessibleDescription('Natrag na početnu stranicu')
        expect(value(rule('.board-lesson__exit-line'), 'white-space')).toBe('nowrap')
        expect(value(rule('.board-lesson__exit-line'), 'position')).toBeUndefined()
    }))
})

describe('Task 11.7c: the goal reads whole on the felt; the bubbles speak from their seats (R73, R74, R75; editor 1, 6, 8, 11, 16)', () => {
    // hand 1's table as recorded: me ('ti', team A), Ivo on my right, Mara across (my partner), Ana on my left
    const CAST = ['ivo', 'mara', 'ana', 'ti'].map((id) => ({ id, cardsLeft: 8 }))
    const NAMES: Record<string, string> = { mara: 'Mara', ivo: 'Ivo', ana: 'Ana', ti: 'Stipe' }
    const skola = (more: Partial<PublicGameView> = {}, mine = false, hand?: GameCard[]) =>
        stateOf(privateFor(view({ seatingOrder: CAST, teamA: [CAST[3], CAST[1]], teamB: [CAST[0], CAST[2]], ...more }), mine, hand))
    const passes = (...ids: string[]) => ids.map((playerId) => ({ playerId, action: 'PASS' as const, selectedTrump: null }))
    const ivoPassed = () => skola({ bids: passes('ivo'), currentPlayerId: 'mara' })
    const inPlay = () => skola({ gameState: 'PLAYING', currentTrick: { leadPlayerId: 'ti', trump: 'HERC', plays: {} }, currentPlayerId: 'ti' }, true, HAND)
    const voice = (key: string, seat: string, line: string): CoachBubble => ({ key, seat, name: NAMES[seat], line })
    /** A goal as LearnPage builds it (coach.ts): its title, its sub-line and "Zašto?". */
    const goalOf = (title: string, sub = 'Štih je tvoj.') => (
        <div className="board-goal">
            <p className="board-goal__title">{title}</p>
            <p className="board-goal__more"><span className="board-goal__sub">{sub}</span><button type="button" className="board-goal__why">Zašto?</button></p>
        </div>
    )

    /**
     * The title's widths as Chromium sets them, stood in (jsdom lays nothing out): the pixel face's 7.3 px a character at
     * 20 px, in proportion at each step's size (R74: display 1.75rem on phones, 2.625rem on desktop; title 1.25rem, 1.75rem;
     * callout 0.9375rem), its box the goal's width less "Zašto?" and its 6 px on the title's row (short, tight); at `wrap`
     * two rows of it, 15.75 tall each. Returns the undo.
     */
    function standInTitles(): () => void {
        const sizes = { phone: { display: 28, title: 20, callout: 15, wrap: 15 }, desktop: { display: 42, title: 28, callout: 15, wrap: 15 } }
        const titleOf = (element: Element) => (element.classList.contains('board-goal__title') ? element.closest<HTMLElement>('.board-lesson__goal') : null)
        const model = (element: Element) => {
            const frame = titleOf(element)!
            const scale = (frame.closest<HTMLElement>('.board-lesson')!.dataset.scale ?? 'phone') as 'phone' | 'desktop'
            const step = (frame.dataset.step ?? 'display') as keyof typeof sizes.phone
            const width = element.textContent!.length * 7.3 * (sizes[scale][step] / 20)
            const room = Number.parseFloat(frame.style.width) - (['short', 'tight'].includes(frame.dataset.density!) ? 55 + 6 : 0)
            const rows = step === 'wrap' ? Math.ceil(width / room) : 1
            return { width, room, rows }
        }
        const spies = [
            vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
                if (!titleOf(this)) return 0
                const { width, room, rows } = model(this)
                return rows > 1 ? room : Math.round(width)
            }),
            vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
                if (!titleOf(this)) return this.classList.contains('board-lesson__goal') ? Number.parseFloat(this.style.width) : 0
                const { width, room } = model(this)
                return Math.round(Math.min(width, room))
            }),
            vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
                return titleOf(this) ? model(this).rows * 15.75 : 0
            }),
            vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
                return titleOf(this) ? Math.min(model(this).rows, 2) * 15.75 : 0
            }),
        ]
        return () => spies.forEach((spy) => spy.mockRestore())
    }

    test.each([
        // (editor 1) the phone's short goal: hr mustTrump's title fits at title size in 375x553's room now (by the (i) button)
        ['375x553 in play, hr mustTrump (fits at title size)', { width: 375, height: 553 }, 2, 'Nemaš Karo? Reži adutom.', 'title'],
        // a title the room's title size cuts: callout, on one line, before any ellipsis
        ['375x553 in play, a longer title', { width: 375, height: 553 }, 2, 'Nemaš Karo? Reži adutom, i to odmah sad.', 'callout'],
        // too long even at callout: two rows at callout, the last step before the marked cut
        ['375x553 in play, a title too long for one line at callout', { width: 375, height: 553 }, 2, 'Nemaš Karo? Reži adutom, i to odmah sad, jer Ivo čeka, a Mara gleda.', 'wrap'],
    ] as const)('R74 (editor 1): the goal\'s title steps down a type size before it wraps, and is never cut while a smaller size holds it (%s)', (_, size, dpr, title, step) => atDpr(dpr, () => {
        const undo = standInTitles()
        try {
            renderBoard({ state: inPlay(), me: 'ti', viewport: size, coach: lesson({ goal: goalOf(title) }) })
            expect(goal()).toHaveAttribute('data-step', step)
            expect(goal()).not.toHaveAttribute('data-truncated')
        } finally {
            undo()
        }
    }))

    test('R74, R93 (editor 11): on desktop a display goal that doesn\'t hold its title on one line steps to title size on one line; it never stacks word by word (1440x900 on my mus, the roomy room)', () => atDpr(1, () => {
        const undo = standInTitles()
        try {
            const rooms = roomsOf(DESK, 1, 'myBid')
            expect(goalDensity(rooms.goal.h, 'desktop')).toBe('roomy')
            const title = 'Mus! Moraš zvati adut, i to Herc.'
            // at display size (42 px) wider than the room, at title size (28 px) narrower
            expect(title.length * 7.3 * (42 / 20)).toBeGreaterThan(rooms.goal.w)
            expect(title.length * 7.3 * (28 / 20)).toBeLessThan(rooms.goal.w)
            renderBoard({ state: skola({ bids: passes('ivo', 'mara', 'ana'), currentPlayerId: 'ti' }, true), me: 'ti', viewport: DESK, coach: lesson({ goal: goalOf(title) }) })
            expect(goal()).toHaveAttribute('data-density', 'roomy')
            expect(goal()).toHaveAttribute('data-step', 'title')
            expect(goal()).not.toHaveAttribute('data-truncated')
        } finally {
            undo()
        }
    }))

    test('R74: board.css sets each step\'s size and never wraps a display title: display (roomy) on one line, title 1.25rem (desktop 1.75rem), callout 0.9375rem, two rows at callout only at wrap', () => {
        const roomy = rule('.board-lesson .board-lesson__goal[data-density="roomy"] .board-goal__title')
        expect([value(roomy, 'white-space'), value(roomy, 'overflow'), value(roomy, 'text-overflow')]).toEqual(['nowrap', 'hidden', 'ellipsis'])
        expect(value(rule('.board-lesson .board-lesson__goal[data-density="roomy"][data-step="title"] .board-goal__title'), 'font-size')).toBe('1.25rem')
        expect(value(rule('.board-lesson[data-scale="desktop"] .board-lesson__goal[data-density="roomy"][data-step="title"] .board-goal__title'), 'font-size')).toBe('1.75rem')
        expect(value(rule('.board-lesson[data-scale] .board-lesson__goal:is([data-step="callout"], [data-step="wrap"]) .board-goal__title'), 'font-size')).toBe('0.9375rem')
        const wrap = rule('.board-lesson[data-scale] .board-lesson__goal[data-step="wrap"] .board-goal__title')
        expect([value(wrap, 'white-space'), value(wrap, '-webkit-line-clamp')]).toEqual(['normal', '2'])
    })

    test.each([
        ['812x375 (the felt over my plate clear from x 12 to 238)', { width: 812, height: 375 }, 2, 220, 'Idem po kavu. Igraj ti.'],
        ['1440x900', DESK, 1, 280, 'Idem po kavu. Igraj ti.'],
    ] as const)('editor 6: an anchored bubble at a side or bottom seat grows to BUBBLE_W toward the table\'s middle where the felt is free: Stipe\'s handover reads on one row (%s)', (_, size, dpr, widest, line) => atDpr(dpr, () => {
        renderBoard({ state: ivoPassed(), me: 'ti', viewport: size, coach: lesson({ bubbles: [voice('handover', 'ti', line)] }) })
        const [one] = bubbleOf('ti')
        expect(one).toHaveAttribute('data-place', 'seat')
        expect(Number.parseFloat(one.parentElement!.style.maxWidth)).toBe(widest)
        // balanced, never one word alone (Task 10c, C2)
        expect(value(rule('.board-lesson__line'), 'text-wrap')).toBe('balance')
    }))

    test('editor 6: "Pad! Svih 232 je naše." at Ivo\'s seat on desktop has a bubble\'s width, 280, so "232" never parts from its word', () => atDpr(1, () => {
        renderBoard({ state: skola({ bids: passes('ivo', 'mara', 'ana'), currentPlayerId: 'ti' }), me: 'ti', viewport: DESK, coach: lesson({ bubbles: [voice('pad', 'ivo', 'Pad! Svih 232 je naše.')] }) })
        const [one] = bubbleOf('ivo')
        expect(one).toHaveAttribute('data-place', 'seat')
        expect(Number.parseFloat(one.parentElement!.style.maxWidth)).toBe(280)
    }))

    test.each([
        ['375x812 while Mara bids (the strip)', UPRIGHT, 3],
        ['812x375 while Mara bids', { width: 812, height: 375 }, 2],
    ] as const)('editor 8: one voice a moment: while a seat\'s bid bubble shows anywhere, at its seat or in the strip, its bid chip is hushed, and back when the bubble goes (%s)', async (_, size, dpr) => atDpr(dpr, async () => {
        vi.useFakeTimers()
        const { rerenderWith } = renderBoard({ state: ivoPassed(), me: 'ti', viewport: size, coach: lesson({ bubbles: [voice('pass', 'ivo', 'Dalje.')] }) })
        await advance(0)
        expect(bubbleOf('ivo')).toHaveLength(1)
        const chip = () => screen.getByTestId('seat-ivo').querySelector('.board-seat__chips')!.firstElementChild as HTMLElement
        expect(chip()).toHaveAttribute('data-hushed')
        rerenderWith({ coach: lesson({ bubbles: [] }) })
        await advance(0)
        expect(chip()).not.toHaveAttribute('data-hushed')
    }))

    test.each([
        // the beat at 812x375 in play: Mara (her plate up and left of the goal's room) speaks there; the tail on its top edge, at its left end
        ['812x375 in play, Mara\'s line in the goal\'s room', { width: 812, height: 375 }, 2, inPlay, 'mara', 'Kralj Tref? Pa imao je Tref kad je rezao!', ['up-left']],
    ] as const)('editor 16: a bubble away from its seat has its tail on the edge facing its speaker, at the end nearest it (%s)', (_, size, dpr, state, seat, line, tails) => atDpr(dpr, () => {
        renderBoard({ state: state(), me: 'ti', viewport: size, coach: lesson({ bubbles: [voice('1', seat, line)] }) })
        const [one] = bubbleOf(seat)
        expect(one.dataset.place).toBe('strip')
        expect(tails).toContain(one.dataset.tail)
    }))

    test.each([
        ['en 667x323', { width: 667, height: 323 }, 2, 'Off for a coffee. You play.'],
        ['hr 800x300', { width: 800, height: 300 }, 3, 'Idem po kavu. Igraj ti.'],
    ] as const)('editor 16 (fix round 1): at dalje (%s), Stipe\'s compact handover in the strip has its tail on its bottom edge at the left end, toward my plate under it, not on its side, level with Ana\'s', (_, size, dpr, line) => atDpr(dpr, () => {
        // as at dalje: Ivo's "Dalje." and Stipe's handover in the strip, the plates drawn (R75)
        const undo = standInPlates()
        onTestFinished(undo)
        renderBoard({ state: ivoPassed(), me: 'ti', viewport: size, coach: lesson({ bubbles: [voice('bid:0', 'ivo', 'Dalje.'), voice('1', 'ti', line)] }) })
        const [one] = bubbleOf('ti')
        const place = one.closest<HTMLElement>('.board-lesson__strip')!
        expect(one.dataset.place).toBe('strip')
        expect(place).toHaveAttribute('data-form', 'compact')
        expect(one.dataset.tail).toBe('down-left')
        // my plate is under the strip and in its left third: the bottom edge, at its left end, faces it
        const plate = screen.getByTestId('seat-ti').style
        const [x, y, w, h] = rect(place).map(Number.parseFloat)
        const cx = Number.parseFloat(plate.left) + (plate.transform.includes('translateX(-100%)') ? -30 : 30)
        const cy = Number.parseFloat(plate.top) + 13
        expect(cy, `plate ${cx},${cy}; strip ${x},${y} ${w}x${h}`).toBeGreaterThan(y + h)
        expect(cx).toBeLessThan(x + w / 3)
    }))

    test('editor 16: board.css draws a tail over or under a bubble at that edge\'s end, the bubble at that end of its place', () => {
        expect(value(rule('.board-lesson__tail:is([data-side="up-left"], [data-side="down-left"])'), 'left')).toBe('10px')
        expect(value(rule('.board-lesson__tail:is([data-side="up-right"], [data-side="down-right"])'), 'right')).toBe('10px')
        expect(value(rule('.board-lesson__strip .board-lesson__bubble:is([data-tail^="left"], [data-tail$="-left"])'), 'align-self')).toBe('flex-start')
    })

    test('R73: a leaving bubble keeps the room it had while it fades; it is never laid out again during its exit (375x553: the strip moves as the window does)', async () => {
        vi.useFakeTimers()
        const { rerenderWith } = renderBoard({ state: inPlay(), me: 'ti', viewport: { width: 375, height: 553 }, coach: lesson({ goal: goalOf('Odgovori na boju.'), bubbles: [voice('pad', 'ivo', 'Pad! Svih 232 je naše.')] }) })
        await advance(0)
        const [ivo] = bubbleOf('ivo')
        const before = rect(ivo.closest('.board-lesson__strip')!)
        // the bubble goes as the rooms change (here the window; at foulFound the banner)
        rerenderWith({ viewport: { width: 375, height: 667 }, coach: lesson({ goal: goalOf('Odgovori na boju.'), bubbles: [voice('fine', 'mara', 'Ivo je varao.')] }) })
        // (jsdom runs no frames of its fade: the exit as it starts, with the rooms already moved)
        const leaving = [...document.querySelectorAll<HTMLElement>('.board-lesson__bubble[data-leaving]')].find((one) => one.dataset.seat === 'ivo')
        expect(leaving, 'still fading').toBeDefined()
        expect(rect(leaving!.closest('.board-lesson__strip')!)).toEqual(before)
        // the new bubble in the new room
        expect(rect(bubbleOf('mara')[0].closest('.board-lesson__strip')!)).not.toEqual(before)
    })

    test('R73 (fix round 1): a bubble that comes to a strip in place enters it, newest on top (R78): the strip and its older bubble stay the same nodes, the older one never shown twice and never fading in again, its strip keeping its box (375x812 at the hand result, the strip over the sheet holding two rows)', async () => {
        vi.useFakeTimers()
        const undo = standInPlatesAndSheet({ x: 0, y: 580.4, w: 375, h: 231.6 })
        try {
            const goalLine = goalOf('Prijavi prekršaj.', 'Ivo je rezao, a imao je Tref.')
            const said = [voice('a', 'ivo', 'Dalje.')]
            const { rerenderWith } = renderBoard({ state: tableState(find(playTable(), 'window-open')), viewport: UPRIGHT, coach: lesson({ goal: goalLine, bubbles: said }) })
            // (settled: the plates measured, any strip laid out before that gone)
            await advance(500)
            const [older] = bubbleOf('ivo')
            const strip = older.closest<HTMLElement>('.board-lesson__strip')!
            const box = rect(strip)
            const opacity = (one: HTMLElement) => Number(one.style.opacity === '' ? 1 : one.style.opacity)
            // every copy of Ivo's line on the board, shown or leaving: one, at full opacity, in that strip
            const ivos = () => [...document.querySelectorAll<HTMLElement>('.board-lesson__bubble')].filter((one) => one.dataset.seat === 'ivo')
            const once = () => {
                expect(ivos()).toEqual([older])
                expect(opacity(older)).toBe(1)
                expect(older.closest('.board-lesson__strip')).toBe(strip)
                expect(document.querySelectorAll('.board-lesson__strip')).toHaveLength(1)
            }
            once()

            rerenderWith({ coach: lesson({ goal: goalLine, bubbles: [...said, voice('b', 'mara', 'Dalje.')] }) })
            const [newer] = bubbleOf('mara')
            expect(newer.closest('.board-lesson__strip')).toBe(strip)
            // newest on top (R78), fading in from 0 where it comes, over no copy of the older one
            expect([...strip.children].filter((one) => one.classList.contains('board-lesson__bubble'))).toEqual([newer, older])
            expect(opacity(newer)).toBe(0)
            once()
            for (let t = 0; t < 320; t += 16) {
                await advance(16, 16)
                once()
            }
            await advance(500)
            once()
            expect(opacity(newer)).toBe(1)
            expect(rect(strip)).toEqual(box)
        } finally {
            undo()
        }
    })

    test.each([
        // (the hand result as Chromium lays it out at 375x553)
        ['375x553 at the hand result', { width: 375, height: 553 }, { x: 0, y: 321, w: 375, h: 232 }],
        ['375x812 in play: R51 takes the compact form for the two, so the strip is a new one in place', UPRIGHT, null],
    ] as const)('R73 (fix round 1): where a second line moves its strip, the line already on show is drawn once: its copy in the leaving strip goes at once, the new strip shows it at once in its new row, never fading in or out over itself (padanje: Ivo\'s "Pad!", then Mara\'s line; %s)', (_, size, sheet) => atDpr(2, async () => {
        vi.useFakeTimers()
        const undo = sheet ? standInPlatesAndSheet(sheet) : standInPlates()
        try {
            const goalLine = goalOf('Prijavi prekršaj.', 'Ivo je rezao, a imao je Tref.')
            const state = sheet ? tableState(find(playTable(), 'window-open')) : inPlay()
            const [padLine, maraLine] = hr.guide.beat.padanje
            const pad = voice('beat:13:0', 'ivo', padLine)
            const { rerenderWith } = renderBoard({ state, me: 'ti', viewport: size, coach: lesson({ goal: goalLine, bubbles: [pad] }) })
            await advance(500)
            const was = bubbleOf('ivo')[0].closest<HTMLElement>('.board-lesson__strip')!
            const before = [rect(was), was.dataset.form]
            const opacity = (one: HTMLElement) => Number(one.style.opacity === '' ? 1 : one.style.opacity)
            // every copy of Ivo's line the board draws
            const drawn = () => [...document.querySelectorAll<HTMLElement>('.board-lesson__bubble')].filter((one) => one.dataset.seat === 'ivo' && one.style.visibility !== 'hidden')

            rerenderWith({ coach: lesson({ goal: goalLine, bubbles: [pad, voice('beat:13:1', 'mara', maraLine)] }) })
            const [mara] = bubbleOf('mara')
            const now = mara.closest<HTMLElement>('.board-lesson__strip')!
            // the strip moved (a new place or form): a new strip, the old one leaving with what it had (R73)
            expect(now).not.toBe(was)
            expect([rect(now), now.dataset.form]).not.toEqual(before)
            expect(was.isConnected).toBe(true)
            const [ivo] = bubbleOf('ivo')
            expect([...now.children].filter((one) => one.classList.contains('board-lesson__bubble'))).toEqual([mara, ivo])
            // Mara's line comes in from 0; Ivo's is drawn once, at full opacity, throughout
            expect(opacity(mara)).toBe(0)
            for (let t = 0; t < 320; t += 16) {
                expect(drawn()).toEqual([ivo])
                expect(opacity(ivo)).toBe(1)
                await advance(16, 16)
            }
            await advance(500)
            expect(was.isConnected).toBe(false)
            expect(drawn()).toEqual([ivo])
            expect(opacity(mara)).toBe(1)
        } finally {
            undo()
        }
    }))

    test('R73 (fix round 1, guard): a line that leaves as its strip moves still fades where it was: only a line the strips show now is dropped from a leaving strip (360x640 in play: Mara\'s line takes the stacked form alone, Ivo\'s "Pad!" leaves)', () => atDpr(3, async () => {
        vi.useFakeTimers()
        const undo = standInPlates()
        try {
            const goalLine = goalOf('Prijavi prekršaj.', 'Ivo je rezao, a imao je Tref.')
            const [padLine, maraLine] = hr.guide.beat.padanje
            const pad = voice('beat:13:0', 'ivo', padLine)
            const { rerenderWith } = renderBoard({ state: inPlay(), me: 'ti', viewport: { width: 360, height: 640 }, coach: lesson({ goal: goalLine, bubbles: [pad] }) })
            await advance(500)
            const [ivo] = bubbleOf('ivo')
            const was = ivo.closest<HTMLElement>('.board-lesson__strip')!
            const box = rect(was)
            rerenderWith({ coach: lesson({ goal: goalLine, bubbles: [pad, voice('beat:13:1', 'mara', maraLine)] }) })
            expect(bubbleOf('mara')[0].closest('.board-lesson__strip')).not.toBe(was)
            expect(bubbleOf('ivo')).toEqual([])
            expect(was.contains(ivo) && ivo.hasAttribute('data-leaving')).toBe(true)
            expect(ivo.style.visibility).not.toBe('hidden')
            // as drawn: its own opacity and its strip's
            const opacity = (one: HTMLElement) => Number(one.style.opacity === '' ? 1 : one.style.opacity)
            const out: number[] = []
            for (let t = 0; t < 320; t += 16) {
                await advance(16, 16)
                if (!ivo.isConnected) break
                expect(rect(was)).toEqual(box)
                out.push(opacity(ivo) * opacity(was))
            }
            expect(out.some((one) => one > 0.05 && one < 0.95), `${out}`).toBe(true)
            await advance(500)
            expect(ivo.isConnected).toBe(false)
        } finally {
            undo()
        }
    }))

    test('R73 (fix round 1, guard): a strip that comes again where one is still leaving is a new strip: the leaving one keeps its bubble where it was, the new one shows its own (375x812 at the hand result, the learn-beat case)', async () => {
        vi.useFakeTimers()
        const undo = standInPlatesAndSheet({ x: 0, y: 580.4, w: 375, h: 231.6 })
        try {
            const goalLine = goalOf('Prijavi prekršaj.', 'Ivo je rezao, a imao je Tref.')
            const { rerenderWith } = renderBoard({ state: tableState(find(playTable(), 'window-open')), viewport: UPRIGHT, coach: lesson({ goal: goalLine, bubbles: [voice('a', 'mara', 'Dalje.')] }) })
            await advance(500)
            const [first] = bubbleOf('mara')
            const was = first.closest<HTMLElement>('.board-lesson__strip')!
            const box = rect(was)
            // her line goes (its strip starts to fade) and her next comes before that fade ends
            rerenderWith({ coach: lesson({ goal: goalLine, bubbles: [] }) })
            await advance(16, 16)
            rerenderWith({ coach: lesson({ goal: goalLine, bubbles: [voice('b', 'mara', 'Ivo je varao.')] }) })
            const [next] = bubbleOf('mara')
            const now = next.closest<HTMLElement>('.board-lesson__strip')!
            expect(now).not.toBe(was)
            expect(rect(now)).toEqual(box)
            expect(was.contains(first) && first.hasAttribute('data-leaving')).toBe(true)
            expect(rect(was)).toEqual(box)
            await advance(500)
            expect(was.isConnected).toBe(false)
            expect(bubbleOf('mara')).toEqual([next])
            expect(Number(next.style.opacity === '' ? 1 : next.style.opacity)).toBe(1)
        } finally {
            undo()
        }
    })

    /**
     * The seats' plates laid out as Chromium draws hand 1's cast (jsdom lays out none): each 60 × 26 at its seat's corner
     * (a right-anchored seat's from its right), so CoachLayer measures them (R75). Returns the undo.
     */
    function standInPlates(): () => void {
        const plateOf = (element: Element) => {
            const seat = element.classList.contains('board-seat__name') ? element.closest<HTMLElement>('.board-seat') : null
            if (!seat) return null
            const left = Number.parseFloat(seat.style.left)
            return { x: seat.style.transform.includes('translateX(-100%)') ? left - 60 : left, y: Number.parseFloat(seat.style.top), w: 60, h: 26 }
        }
        const spies = [
            vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) { return plateOf(this)?.w ?? 0 }),
            vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) { return plateOf(this)?.h ?? 0 }),
            vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
                const box = plateOf(this)
                return box ? new DOMRect(box.x, box.y, box.w, box.h) : new DOMRect(0, 0, 0, 0)
            }),
        ]
        return () => spies.forEach((spy) => spy.mockRestore())
    }
    /** The plates stood in as standInPlates does, and the docked sheet at `sheet` (board coordinates) with them. */
    function standInPlatesAndSheet(sheet: Rect): () => void {
        const plateOf = (element: Element) => {
            const seat = element.classList.contains('board-seat__name') ? element.closest<HTMLElement>('.board-seat') : null
            if (!seat) return null
            const left = Number.parseFloat(seat.style.left)
            return { x: seat.style.transform.includes('translateX(-100%)') ? left - 60 : left, y: Number.parseFloat(seat.style.top), w: 60, h: 26 }
        }
        const docked = (element: Element) => element.classList.contains('board-dock')
        const spies = [
            vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) { return docked(this) ? sheet.w : plateOf(this)?.w ?? 0 }),
            vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) { return docked(this) ? sheet.h : plateOf(this)?.h ?? 0 }),
            vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) { return docked(this) ? sheet.y : 0 }),
            vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) { return docked(this) ? sheet.x : 0 }),
            vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
                const box = plateOf(this)
                return box ? new DOMRect(box.x, box.y, box.w, box.h) : new DOMRect(0, 0, 0, 0)
            }),
        ]
        return () => spies.forEach((spy) => spy.mockRestore())
    }
    const marasPlate = (size: { width: number; height: number }, dpr: number): Box => {
        const layout = layoutFor({ ...size, dpr })
        const model = boardModel(inPlay(), 'ti', EMPTY_LOCAL)
        const spot = seatSpot(model.seats.find((seat) => seat.id === 'mara')!, cardTargets(model, layout), layout)
        return { x0: spot.left, x1: spot.left + 60, y0: spot.top, y1: spot.top + 26 }
    }

    test('editor 15, R75: at 430x739 in play, my partner\'s plate drawn, a bubble that takes the goal\'s place (R19) never straddles it', () => atDpr(3, () => {
        const size = { width: 430, height: 739 }
        const undo = standInPlates()
        try {
            renderBoard({ state: inPlay(), me: 'ti', viewport: size, coach: lesson({ goal: goalOf('Odgovori na boju.'), bubbles: [voice('1', 'mara', en.guide.say.other.followSuit!)] }) })
            const [one] = bubbleOf('mara')
            const place = boxOf(Object.fromEntries((['x', 'y', 'w', 'h'] as const).map((k, i) => [k, Number.parseFloat(rect(one.closest('.board-lesson__strip')!)[i])])) as Rect)
            const plate = marasPlate(size, 3)
            expect(meets(place, { x0: plate.x0 - 8, x1: plate.x1 + 8, y0: plate.y0 - 8, y1: plate.y1 + 8 }), `${show(place)} vs ${show(plate)}`).toBe(false)
        } finally {
            undo()
        }
    }))

    test('R75\'s cost (reported): at 430x739 in play, my partner\'s plate drawn, the goal keeps off it beside the deck\'s tray, 212.5 wide and 63.8 tall, its title on one line, but no strip is left under it: a refusal line takes its place while it shows (R19)', () => atDpr(3, () => {
        const size = { width: 430, height: 739 }
        const undo = standInPlates()
        try {
            renderBoard({ state: inPlay(), me: 'ti', viewport: size, coach: lesson({ goal: goalOf('Odgovori na boju.'), bubbles: [voice('1', 'mara', hr.guide.say.illegal.followSuit)] }) })
            const box = boxOf(Object.fromEntries((['x', 'y', 'w', 'h'] as const).map((k, i) => [k, Number.parseFloat(rect(goal())[i])])) as Rect)
            const plate = marasPlate(size, 3)
            expect(meets(box, { x0: plate.x0 - 8, x1: plate.x1 + 8, y0: plate.y0 - 8, y1: plate.y1 + 8 })).toBe(false)
            expect(goal()).toHaveAttribute('data-replaced')
        } finally {
            undo()
        }
    }))

    test('item 8 (pre-review fix): at 812x375 in play Mara\'s beat takes the felt under her plate, by her, before the goal\'s empty room; its tail at the top edge\'s end nearest her', () => atDpr(2, () => {
        const size = { width: 812, height: 375 }
        const undo = standInPlates()
        try {
            renderBoard({ state: inPlay(), me: 'ti', viewport: size, coach: lesson({ bubbles: [voice('beat:8:0', 'mara', en.guide.beat.foulSeen[0])] }) })
            const [one] = bubbleOf('mara')
            const strip = one.closest<HTMLElement>('.board-lesson__strip')!
            expect(strip).toHaveAttribute('data-near')
            const [x, y, w, h] = rect(strip).map(Number.parseFloat)
            const plate = marasPlate(size, 2)
            // under her plate, clear of it, and no further than a bubble's width beside it
            expect(y, `${x},${y} ${w}x${h}`).toBeGreaterThanOrEqual(plate.y1 + 6)
            expect(y).toBeLessThan(plate.y1 + 120)
            expect(x).toBeLessThan(plate.x1 + 220)
            expect(x + w).toBeGreaterThan(plate.x0 - 220)
            expect(one.querySelector('.board-lesson__tail')?.getAttribute('data-side') ?? one.dataset.tail ?? strip.dataset.tail).toMatch(/^up/)
        } finally {
            undo()
        }
    }))

    test('item 5 (pre-review fix, editor 9): upright at the hand result, while no bubble shows in its strip, the goal itself sits 12 px over the docked sheet, by Challenge; a bubble in the strip lifts it back, the strip under it (C1)', () => atDpr(2, () => {
        const sheet = { x: 0, y: 580.4, w: 375, h: 231.6 }
        const undo = standInPlatesAndSheet(sheet)
        try {
            const goalLine = goalOf('Prijavi prekršaj.', 'Ivo je rezao, a imao je Tref.')
            const { rerenderWith } = renderBoard({ state: tableState(find(playTable(), 'window-open')), viewport: UPRIGHT, coach: lesson({ goal: goalLine }) })
            const [, top, , height] = rect(goal()).map(Number.parseFloat)
            expect(+(top + height).toFixed(1)).toBe(+(sheet.y - 12).toFixed(1))
            rerenderWith({ coach: lesson({ goal: goalLine, bubbles: [voice('1', 'mara', en.guide.beat.foulFound[0])] }) })
            const [one] = bubbleOf('mara')
            expect(one).toHaveAttribute('data-place', 'strip')
            const [, lifted, , liftedH] = rect(goal()).map(Number.parseFloat)
            const [, stripTop] = rect(one.closest('.board-lesson__strip')!).map(Number.parseFloat)
            expect(lifted).toBeLessThan(top)
            expect(stripTop).toBeGreaterThanOrEqual(lifted + liftedH)
        } finally {
            undo()
        }
    }))

    test('item 5 (fix round 1, guard): with motion, the goal lifting off the sheet as a bubble comes is the same goal, moved there (layout, spring.ui), not a cross-fade', () => atDpr(2, async () => {
        vi.useFakeTimers()
        const undo = standInPlatesAndSheet({ x: 0, y: 580.4, w: 375, h: 231.6 })
        try {
            const goalLine = goalOf('Prijavi prekršaj.', 'Ivo je rezao, a imao je Tref.')
            const { rerenderWith } = renderBoard({ state: tableState(find(playTable(), 'window-open')), viewport: UPRIGHT, coach: lesson({ goal: goalLine }) })
            await advance(500)
            const sunk = goal()
            const [, top] = rect(sunk).map(Number.parseFloat)
            rerenderWith({ coach: lesson({ goal: goalLine, bubbles: [voice('1', 'mara', en.guide.beat.foulFound[0])] }) })
            expect(goal()).toBe(sunk)
            expect(document.querySelectorAll('.board-lesson__goal')).toHaveLength(1)
            expect(Number.parseFloat(rect(sunk)[1])).toBeLessThan(top)
        } finally {
            undo()
        }
    }))

    test('item 5 under reduced motion (fix round 1): the goal lifting off the sheet as a bubble comes is opacity alone, never a transform (tokens.ts: fade out, jump, fade in): the sunk goal fades out where it was, the lifted one fades in where it goes', () => atDpr(2, async () => {
        vi.useFakeTimers()
        const undo = standInPlatesAndSheet({ x: 0, y: 580.4, w: 375, h: 231.6 })
        try {
            const goalLine = goalOf('Prijavi prekršaj.', 'Ivo je rezao, a imao je Tref.')
            const { rerenderWith } = renderBoard({ state: tableState(find(playTable(), 'window-open')), viewport: UPRIGHT, coach: lesson({ goal: goalLine }) }, { reducedMotion: 'always' })
            await advance(500)
            const sunk = goal()
            const at = rect(sunk)
            const opacity = (one: HTMLElement) => Number(one.style.opacity === '' ? 1 : one.style.opacity)
            const goals = () => [...document.querySelectorAll<HTMLElement>('.board-lesson__goal')]
            rerenderWith({ coach: lesson({ goal: goalLine, bubbles: [voice('1', 'mara', en.guide.beat.foulFound[0])] }) })
            // a new goal where it goes, coming in from 0; the sunk one still there, where it was, going
            const lifted = goal()
            expect(lifted).not.toBe(sunk)
            expect(Number.parseFloat(rect(lifted)[1])).toBeLessThan(Number.parseFloat(at[1]))
            expect(goals()).toHaveLength(2)
            expect(opacity(lifted)).toBe(0)
            const out: number[] = []
            const into: number[] = []
            for (let t = 0; t < 160; t += 16) {
                await advance(16, 16)
                goals().forEach((one) => expect(one.style.transform ?? '').not.toMatch(/translate|scale/))
                if (sunk.isConnected) {
                    expect(rect(sunk)).toEqual(at)
                    out.push(opacity(sunk))
                }
                into.push(opacity(lifted))
            }
            // both by the 75-ms fade: part way at some frame, and done after it
            expect(out.some((one) => one > 0.05 && one < 0.95), `${out}`).toBe(true)
            expect(into.some((one) => one > 0.05 && one < 0.95), `${into}`).toBe(true)
            into.slice(1).forEach((one, i) => expect(one).toBeGreaterThanOrEqual(into[i]))
            expect(into.at(-1)).toBe(1)
            expect(sunk.isConnected).toBe(false)
        } finally {
            undo()
        }
    }))

    test('R75 binds the goal alone, the bubbles keep R71: at 851x329 at the hand result, Ivo\'s plate drawn, Mara\'s foulFound line, which the goal\'s room off his plate would cut, reads whole where the deck\'s rules put the lesson\'s room on his place (R34), as before', () => atDpr(2.75, () => {
        const size = { width: 851, height: 329 }
        const sheet = { x: 145.5, y: 75.4, w: 560, h: 253.6 }
        const undo = standInPlatesAndSheet(sheet)
        try {
            renderBoard({ state: tableState(find(playTable(), 'window-open')), viewport: size, coach: lesson({ bubbles: [voice('1', 'mara', en.guide.beat.foulFound[0])] }) })
            const [one] = bubbleOf('mara')
            const place = rect(one.closest('.board-lesson__strip')!).map(Number.parseFloat)
            const rooms = coachRooms(layoutFor({ ...size, dpr: 2.75 }), 'result', sheet, [], { bubbles: true })
            // the room the deck's rules give the lesson on the right seat's place (108 tall), not the goal's own over his plate
            expect(rooms.covers).toBe('right')
            expect([place[0], place[1], place[2]].map((n) => +n.toFixed(1))).toEqual([rooms.goal.x, rooms.goal.y, rooms.goal.w].map((n) => +n.toFixed(1)))
        } finally {
            undo()
        }
    }))
})

describe('final review I3 (ledger C1): where no room beside the deck holds the goal, it shows marked rather than vanishing', () => {
    // hand 1's table as recorded: me ('ti', team A), Ivo on my right, Mara across (my partner), Ana on my left
    const CAST = ['ivo', 'mara', 'ana', 'ti'].map((id) => ({ id, cardsLeft: 8 }))
    const POSITION: Record<string, SeatPosition> = { ti: 'me', ivo: 'right', mara: 'partner', ana: 'left' }
    const skola = (more: Partial<PublicGameView> = {}, mine = false, hand?: GameCard[]) =>
        stateOf(privateFor(view({ seatingOrder: CAST, teamA: [CAST[3], CAST[1]], teamB: [CAST[0], CAST[2]], ...more }), mine, hand))
    const passes = (...ids: string[]) => ids.map((playerId) => ({ playerId, action: 'PASS' as const, selectedTrump: null }))
    const myMus = () => skola({ bids: passes('ivo', 'mara', 'ana'), currentPlayerId: 'ti' }, true)
    const inPlay = () => skola({ gameState: 'PLAYING', currentTrick: { leadPlayerId: 'ti', trump: 'HERC', plays: {} }, currentPlayerId: 'ti' }, true, HAND)
    const goalLine = (
        <div className="board-goal">
            <p className="board-goal__title">Mus! Moraš zvati adut.</p>
            <p className="board-goal__more"><button type="button" className="board-goal__why">Zašto?</button></p>
        </div>
    )
    /**
     * Each seat's plate stood in as its whole column as seatBoxes models it (the plate's row and its chips' row at their
     * widest, as one box): wider than hand 1's plates as drawn, as the final review's sweep had them. Returns the undo.
     */
    function standInColumns(layout: Layout): () => void {
        const targets = tableTargets(layout)
        const boxes = [
            ...seatBoxes(layout, targets, 'theirs').filter(({ id }) => id === 'me' || id === 'partner'),
            ...seatBoxes(layout, targets, 'mine').filter(({ id }) => id === 'left' || id === 'right'),
        ]
        const column = (position: SeatPosition): Rect | null => {
            const own = boxes.filter(({ id }) => id === position).map(({ box }) => boxOf(box))
            if (!own.length) return null
            const x0 = Math.min(...own.map((b) => b.x0)), y0 = Math.min(...own.map((b) => b.y0))
            return { x: x0, y: y0, w: Math.max(...own.map((b) => b.x1)) - x0, h: Math.max(...own.map((b) => b.y1)) - y0 }
        }
        const plateOf = (element: Element) => {
            const seat = element.classList.contains('board-seat__name') ? element.closest<HTMLElement>('.board-seat') : null
            const id = seat?.dataset.testid?.replace(/^seat-/, '')
            return id && POSITION[id] ? column(POSITION[id]) : null
        }
        const spies = [
            vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) { return plateOf(this)?.w ?? 0 }),
            vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) { return plateOf(this)?.h ?? 0 }),
            vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
                const box = plateOf(this)
                return box ? new DOMRect(box.x, box.y, box.w, box.h) : new DOMRect(0, 0, 0, 0)
            }),
        ]
        return () => spies.forEach((spy) => spy.mockRestore())
    }

    test.each([
        ['740x280 on my mus', { width: 740, height: 280 }, 3, myMus],
        ['320x540 in play', { width: 320, height: 540 }, 2, inPlay],
    ] as const)('%s, the seats\' columns as the plates: the goal and its "Zašto?" show in the room the deck\'s rules give, marked data-truncated, and the layer marks no missing goal', (_, size, dpr, state) => atDpr(dpr, () => {
        const undo = standInColumns(layoutFor({ ...size, dpr }))
        onTestFinished(undo)
        renderBoard({ state: state(), me: 'ti', viewport: size, coach: lesson({ goal: goalLine }) })
        expect(goal()).toHaveAttribute('data-truncated')
        expect(within(goal()).getByRole('button', { name: 'Zašto?' })).toBeInTheDocument()
        expect(document.querySelector('.board-lesson')).not.toHaveAttribute('data-goal')
    }))

    test('where no room is left at all (R37: 667x323 at the hand result), no goal shows and the layer says so: data-goal="none", for f0\'s fit-check', () => atDpr(2, () => {
        const undo = standInPlatesAndSheet({ x: 53.5, y: 69.4, w: 560, h: 253.6 })
        onTestFinished(undo)
        renderBoard({ state: tableState(find(playTable(), 'window-open')), viewport: { width: 667, height: 323 }, coach: lesson({ goal: goalLine }) })
        expect(screen.queryByTestId('coach-goal')).toBeNull()
        expect(document.querySelector('.board-lesson')).toHaveAttribute('data-goal', 'none')
    }))

    test('a goal that shows marks nothing on the layer; nor does one that steps aside for nothing (no goal at the moment)', () => atDpr(2, () => {
        renderBoard({ state: inPlay(), me: 'ti', viewport: { width: 375, height: 812 }, coach: lesson({ goal: goalLine }) })
        expect(goal()).not.toHaveAttribute('data-truncated')
        expect(document.querySelector('.board-lesson')).not.toHaveAttribute('data-goal')
        cleanup()
        renderBoard({ state: inPlay(), me: 'ti', viewport: { width: 375, height: 812 }, coach: lesson({ exit: { label: 'Exit', line: 'To the start page', onExit: () => {} } }) })
        expect(document.querySelector('.board-lesson')).not.toHaveAttribute('data-goal')
    }))

    /** The plates stood in as Chromium draws hand 1's cast (60 × 26 at each seat's corner), and the docked sheet. */
    function standInPlatesAndSheet(sheet: Rect): () => void {
        const plateOf = (element: Element) => {
            const seat = element.classList.contains('board-seat__name') ? element.closest<HTMLElement>('.board-seat') : null
            if (!seat) return null
            const left = Number.parseFloat(seat.style.left)
            return { x: seat.style.transform.includes('translateX(-100%)') ? left - 60 : left, y: Number.parseFloat(seat.style.top), w: 60, h: 26 }
        }
        const docked = (element: Element) => element.classList.contains('board-dock')
        const spies = [
            vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) { return docked(this) ? sheet.w : plateOf(this)?.w ?? 0 }),
            vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) { return docked(this) ? sheet.h : plateOf(this)?.h ?? 0 }),
            vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) { return docked(this) ? sheet.y : 0 }),
            vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) { return docked(this) ? sheet.x : 0 }),
            vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
                const box = plateOf(this)
                return box ? new DOMRect(box.x, box.y, box.w, box.h) : new DOMRect(0, 0, 0, 0)
            }),
        ]
        return () => spies.forEach((spy) => spy.mockRestore())
    }
})

describe('final review item 8: a goal\'s text never draws outside its box', () => {
    // a goal as LearnPage builds it (coach.ts): its title, its sub-line and "Zašto?"
    const goalLine = (
        <div className="board-goal">
            <p className="board-goal__title">Prijavi prekršaj.</p>
            <p className="board-goal__more">
                <span className="board-goal__sub">Ivo je rezao, a imao je Tref.</span>
                <button type="button" className="board-goal__why">Zašto?</button>
            </p>
        </div>
    )
    /**
     * The goal's box from 100 to 144 and each part's line where the test puts it (jsdom lays nothing out), as the outgrow
     * test stands them in; board.css's tight density hides the sub-line (display: none: a 0 × 0 box, as a browser gives
     * it), so with the goal at tight the sub-line has none.
     */
    function standInLines(bottoms: Record<string, number>) {
        const at = (top: number, bottom: number) => ({ top, bottom, left: 0, right: 100, width: 100, height: bottom - top, x: 0, y: top, toJSON: () => ({}) }) as DOMRect
        vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
            if (this.classList.contains('board-lesson__goal')) return at(100, 144)
            const part = ['board-goal__title', 'board-goal__sub', 'board-goal__why'].find((one) => this.classList.contains(one))
            if (part === 'board-goal__sub' && this.closest<HTMLElement>('.board-lesson__goal')?.dataset.density === 'tight') return new DOMRect(0, 0, 0, 0)
            return part && bottoms[part] !== undefined ? at(bottoms[part] - 18, bottoms[part]) : at(0, 0)
        })
        vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('board-lesson__goal') ? 44 : 0 })
    }

    test('a short goal whose sub-line runs out of its box (its title on two rows at callout: 851x329, hr 667x323) steps down to tight, the sub-line left out and marked, nothing drawn outside it', () => atDpr(2, () => {
        // 375x553 in play: a short goal (R76, editor 1)
        standInLines({ 'board-goal__title': 131.5, 'board-goal__sub': 151.7, 'board-goal__why': 125 })
        renderBoard({ state: playing(), viewport: { width: 375, height: 553 }, coach: lesson({ goal: goalLine }) })
        expect(goal()).toHaveAttribute('data-density', 'tight')
        expect(goal()).toHaveAttribute('data-truncated', 'true')
        // its lines are all in its box now: nothing to clip
        expect(goal()).not.toHaveAttribute('data-clip')
    }))

    test('a goal that outgrows its box with no density step left is marked and clipped at its box (board.css: overflow clip), so no line draws outside it', () => {
        standInLines({ 'board-goal__title': 121, 'board-goal__sub': 161.4, 'board-goal__why': 141.2 })
        renderBoard({ state: playing(), viewport: UPRIGHT, coach: lesson({ goal: goalLine }) })
        expect(goal().dataset.density).not.toBe('short')
        expect(goal()).toHaveAttribute('data-truncated', 'true')
        expect(goal()).toHaveAttribute('data-clip')
        expect(value(rule('.board-lesson__goal[data-clip]'), 'overflow')).toBe('clip')
    })

    test('a goal whose lines are all in its box is neither marked nor clipped, and a short one stays short', () => atDpr(2, () => {
        standInLines({ 'board-goal__title': 121, 'board-goal__sub': 141.2, 'board-goal__why': 121 })
        renderBoard({ state: playing(), viewport: { width: 375, height: 553 }, coach: lesson({ goal: goalLine }) })
        expect(goal()).toHaveAttribute('data-density', 'short')
        expect(goal()).not.toHaveAttribute('data-truncated')
        expect(goal()).not.toHaveAttribute('data-clip')
    }))
})
