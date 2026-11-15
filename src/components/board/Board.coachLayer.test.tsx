import { describe, test, expect, vi, afterEach, beforeEach } from 'vitest'
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { actions, privateFor, renderBoard, stateOf, tableState, view } from './testing'
import { advance, click } from '../../guide/testing'
import { find, indexOf, playTable } from '../../test/fixtures/views/table'
import { coachRooms, type LessonAt, type LessonRooms } from './coachRooms'
import { bubbleSpot } from './seatSpot'
import { layoutFor } from './model/fit'
import { cardTargets, trickCentre, type Rect } from './model/cardTargets'
import { boardModel, EMPTY_LOCAL } from './model/boardModel'
import { GOAL_HEIGHT, goalDensity, type CoachBubble, type Coach } from './coach'
import type { BoardState } from './model/accept'
import type { GameCard } from '../../types/game'

// board.css as written (Vitest doesn't load CSS); not new URL(…, import.meta.url), which Vite turns into an import
const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'board.css'), 'utf8')

// the whole board renders in every test: slower than a 5-s default on a busy machine
vi.setConfig({ testTimeout: 20_000 })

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
/** The goal's box (R18): its room, upright on the strip; elsewhere from the room's top, as tall as its density takes. */
const goalBox = (rooms: LessonRooms): Rect => (rooms.strip ? rooms.goal : { ...rooms.goal, h: Math.min(rooms.goal.h, GOAL_HEIGHT[goalDensity(rooms.goal.h)]) })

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
            expect(rect(goal()), `${size.width}x${size.height} ${at}`).toEqual(px(goalBox(rooms)))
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
        for (const seat of ['alice', 'bob', 'dave', 'carol']) {
            const [one] = bubbleOf(seat)
            expect(one, seat).toHaveAttribute('data-place', 'seat')
            const spot = seatSpotOf(playing(), DESK, 3, seat)
            const at = one.parentElement!.style
            expect([at.left, at.top, at.transform], seat).toEqual([`${spot.left}px`, `${spot.top}px`, spot.transform ?? ''])
            // the speaker's name over the line, at most 220 wide
            expect(one).toHaveTextContent(`${seat}${seat} says`)
            expect(Number.parseFloat(at.maxWidth)).toBeLessThanOrEqual(220)
        }
        expect(strip()).toBeNull()
        unmount()

        // upright: one strip under the goal, its two rows; the newest on top, at most two
        renderBoard({ state: playing(), viewport: UPRIGHT, coach: lesson({ goal: <p>Goal</p>, bubbles: [say('1', 'alice'), say('2', 'bob'), say('3', 'dave')] }) })
        const rooms = roomsOf(UPRIGHT, 3, 'play')
        expect(rooms.strip).not.toBeNull()
        expect(rect(strip()!)).toEqual(px(rooms.strip!))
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

    test('a covered seat\'s bubble goes under the goal line, the others stay at their seats (812x375 in play: the right seat is taken)', () => atDpr(3, () => {
        const size = { width: 812, height: 375 }
        const rooms = roomsOf(size, 3, 'play')
        expect(rooms.covers).toBe('right')
        renderBoard({ state: playing(), viewport: size, coach: lesson({ goal: <p>Goal</p>, bubbles: [say('1', 'dave'), say('2', 'alice')] }) })
        expect(bubbleOf('dave')[0]).toHaveAttribute('data-place', 'strip')
        expect(rect(strip()!)).toEqual(px(rooms.goal))
        expect(bubbleOf('alice')[0]).toHaveAttribute('data-place', 'seat')
    }))

    test('a new viewport re-places goal, bubbles and deck', () => atDpr(2, () => {
        const coach = lesson({ goal: <p>Goal</p>, bubbles: [say('1', 'alice')], deck: { cards: ['HERC-AS'], trump: 'HERC' } })
        const { rerenderWith } = renderBoard({ state: playing(), viewport: DESK, coach })
        const check = (size: { width: number; height: number }, place: string) => {
            const rooms = roomsOf(size, 2, 'play')
            expect(rect(goal()), `${size.width} goal`).toEqual(px(goalBox(rooms)))
            expect(rect(deckRoom()), `${size.width} deck`).toEqual(px(rooms.deck))
            expect(bubbleOf('alice').map((one) => one.dataset.place), `${size.width} bubble`).toEqual([place])
            expect(screen.getByTestId('guide-deck')).toHaveAttribute('data-count', '1')
        }
        check(DESK, 'seat')
        // rotated upright: the strip; and back
        rerenderWith({ viewport: UPRIGHT })
        check(UPRIGHT, 'strip')
        expect(rect(strip()!)).toEqual(px(roomsOf(UPRIGHT, 2, 'play').strip!))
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
        for (const mini of flying()) {
            const transform = mini.style.transform
            const x = Number(/translateX\((-?[\d.]+)px\)/.exec(transform)?.[1] ?? 0)
            const y = Number(/translateY\((-?[\d.]+)px\)/.exec(transform)?.[1] ?? 0)
            expect(room.x + Number.parseFloat(mini.style.left) + 4.5 + x, mini.dataset.fly).toBeCloseTo(centre.x, 0)
            expect(room.y + Number.parseFloat(mini.style.top) + 6 + y, mini.dataset.fly).toBeCloseTo(centre.y, 0)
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

    test('at the result the rooms keep off the docked sheet, measured once by a ResizeObserver and then kept', async () => {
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
            expect(rect(goal())).toEqual(px(goalBox(coachRooms(layout, 'result', sheet))))
            expect(rect(deckRoom())).toEqual(px(coachRooms(layout, 'result', sheet).deck))
            // read once: the observer is gone, and a sheet that grows later moves nothing
            expect(sheetObservers()).toHaveLength(1)
            expect(observed.every((one) => one.disconnected)).toBe(true)
            sheetHeight = 400
            await act(async () => observed.forEach(({ callback }) => callback([], {} as ResizeObserver)))
            expect(rect(goal())).toEqual(px(goalBox(coachRooms(layout, 'result', sheet))))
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

    test.each([
        [DESK, 1, 'roomy'], [UPRIGHT, 3, 'compact'], [{ width: 390, height: 844 }, 3, 'compact'],
        [{ width: 375, height: 553 }, 2, 'short'], [{ width: 667, height: 323 }, 2, 'short'], [{ width: 360, height: 640 }, 2, 'short'],
    ] as const)('R18, R21: the goal\'s density follows its room (%o @%d: %s)', (size, dpr, density) => atDpr(dpr, () => {
        renderBoard({ state: playing(), viewport: size, coach: lesson({ goal: GOAL }) })
        const rooms = roomsOf(size, dpr, 'play')
        expect(goalDensity(rooms.goal.h)).toBe(density)
        expect(goal()).toHaveAttribute('data-density', density)
        expect(rect(goal())).toEqual(px(goalBox(rooms)))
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

    test('fix round 2: in short and tight the title row never wraps; at 360x640\'s 218-px room the HR mustTrump title gives way, the goal keeps to 44 px, and it is marked data-truncated', () => atDpr(2, () => {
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

        const size = { width: 360, height: 640 }
        const rooms = roomsOf(size, 2, 'play')
        expect([+rooms.goal.w.toFixed(1), goalDensity(rooms.goal.h)]).toEqual([218, 'short'])
        // measured in Chromium with board.css: the title at 1.25rem is 188 px, "Zašto?" 43.4, 6 apart: 237.4 > 218, so
        // the title gives way (its column 169 wide, cut by its ellipsis); the goal is two rows, 21 + 2 + 18.2 = 41.2 tall
        expect(188 + 6 + 43.4).toBeGreaterThan(rooms.goal.w)
        expect(1.05 * 20 + 2 + 1.4 * 13).toBeLessThanOrEqual(GOAL_HEIGHT.short)
        vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('board-goal__title') ? 188 : 0 })
        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('board-goal__title') ? 169 : 0 })
        const mustTrump = (
            <div className="board-goal">
                <p className="board-goal__title">Nemaš Karo? Reži adutom.</p>
                <p className="board-goal__more">
                    <span className="board-goal__sub">Čuvaj belu.</span>
                    <button type="button" className="board-goal__why">Zašto?</button>
                </p>
            </div>
        )
        renderBoard({ state: playing(), viewport: size, coach: lesson({ goal: mustTrump }) })
        expect(goal()).toHaveAttribute('data-density', 'short')
        // upright: the goal's box is its room (44.1), on the strip under it; the goal's 41.2 within it
        expect(rooms.strip).not.toBeNull()
        expect(rect(goal())).toEqual(px(goalBox(rooms)))
        expect(rooms.goal.h).toBeGreaterThanOrEqual(1.05 * 20 + 2 + 1.4 * 13)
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
    ] as const)('R19: where the goal room has no row left under the goal (812x375 in play, the right seat taken), a bubble replaces the goal while it shows (%s)', (_, reducedMotion) => atDpr(3, async () => {
        vi.useFakeTimers()
        const size = { width: 812, height: 375 }
        const rooms = roomsOf(size, 3, 'play')
        expect([rooms.covers, rooms.strip, goalDensity(rooms.goal.h)]).toEqual(['right', null, 'roomy'])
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
        expect([rooms.strip, goalDensity(rooms.goal.h)]).toEqual([null, 'compact'])
        expect(rooms.goal.h - GOAL_HEIGHT.compact).toBeGreaterThanOrEqual(40)
        renderBoard({ state: othersBid(), viewport: size, coach: lesson({ goal: GOAL, bubbles: [say('1', 'alice')] }) })
        expect(goal()).not.toHaveAttribute('data-replaced')
        expect(rect(goal())).toEqual(px({ ...rooms.goal, h: GOAL_HEIGHT.compact }))
        expect(rect(strip()!)).toEqual(px({ ...rooms.goal, y: rooms.goal.y + GOAL_HEIGHT.compact, h: rooms.goal.h - GOAL_HEIGHT.compact }))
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

    test('R19: a seat bubble that would meet the goal room, the deck room or a seat kept before it speaks under the goal line', () => {
        // 1280x720 while someone else bids: my partner's bubble at its seat would reach into the goal room
        const { unmount } = renderBoard({ state: othersBid(), viewport: { width: 1280, height: 720 }, coach: lesson({ bubbles: [say('1', 'alice'), say('2', 'bob'), say('3', 'dave')] }) })
        expect(Object.fromEntries(bubbles().map((one) => [one.dataset.seat, one.dataset.place]))).toEqual({ alice: 'strip', bob: 'seat', dave: 'seat' })
        unmount()
        // 1366x641: mine over my plate would meet the left seat's (kept first: the opponents before me)
        renderBoard({ state: playing(), viewport: { width: 1366, height: 641 }, coach: lesson({ bubbles: [say('1', 'carol'), say('2', 'bob')] }) })
        expect(Object.fromEntries(bubbles().map((one) => [one.dataset.seat, one.dataset.place]))).toEqual({ carol: 'strip', bob: 'seat' })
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
        expect(rooms.strip!.h).toBe(80)
        // the strip's type: a line is the footnote's 18.2 (the inherited strut made two lines 50); two lines and the
        // 1-px padding each side, 38.4
        const body = css.slice(css.indexOf('.board-lesson__strip .board-lesson__body {'))
        const rules = body.slice(0, body.indexOf('}'))
        expect(rules).toMatch(/font-size: 0\.8125rem;/)
        expect(rules).toMatch(/line-height: 1\.4;/)
        expect(rules).toMatch(/-webkit-line-clamp: 2;/)
        expect(rules).toMatch(/padding: 1px 8px;/)
        expect(css).not.toMatch(/\.board-lesson__strip \.board-lesson__bubble \{[^}]*(max-height|overflow)/)
        expect(css).toMatch(/\.board-lesson__strip \.board-lesson__bubble \{[^}]*flex-shrink: 0;/)
        bubbleHeights({ [LONG]: 38.4 })
        renderBoard({ state: playing(), viewport: UPRIGHT, coach: lesson({ goal: GOAL, bubbles: [say('1', 'alice', LONG)] }) })
        expect(bubbleOf('alice')).toHaveLength(1)
        expect(bubbleOf('alice')[0]).toHaveTextContent(LONG)
        expect(bubbleOf('alice')[0]).toHaveAttribute('data-place', 'strip')
    }))

    test('two bubbles that don\'t both fit the strip show only the newest; the older one comes back when the newest goes', () => atDpr(3, () => {
        // each 50 tall: 50 + 2 + 50 > 80
        bubbleHeights({ [LONG]: 50, 'Dalje, i to je to.': 50 })
        renderBoard({ state: playing(), viewport: UPRIGHT, coach: lesson({ goal: GOAL, bubbles: [say('1', 'alice', LONG), say('2', 'bob', 'Dalje, i to je to.')] }) })
        expect(bubbles().map((one) => one.dataset.seat)).toEqual(['bob'])
        // both fit when they're lower: 38.4 + 2 + 38.4 ≤ 80, newest on top
        cleanup()
        vi.restoreAllMocks()
        bubbleHeights({ [LONG]: 38.4, 'Dalje, i to je to.': 38.4 })
        const two = renderBoard({ state: playing(), viewport: UPRIGHT, coach: lesson({ goal: GOAL, bubbles: [say('1', 'alice', LONG), say('2', 'bob', 'Dalje, i to je to.')] }) })
        expect(bubbles().map((one) => one.dataset.seat)).toEqual(['bob', 'alice'])
        two.unmount()
        // back to the 50s: the newest leaves, and the older one shows alone
        vi.restoreAllMocks()
        bubbleHeights({ [LONG]: 50, 'Dalje, i to je to.': 50 })
        const again = renderBoard({ state: playing(), viewport: UPRIGHT, coach: lesson({ goal: GOAL, bubbles: [say('1', 'alice', LONG), say('2', 'bob', 'Dalje, i to je to.')] }) })
        expect(bubbles().map((one) => one.dataset.seat)).toEqual(['bob'])
        again.rerenderWith({ coach: lesson({ goal: GOAL, bubbles: [say('1', 'alice', LONG)] }) })
        expect(bubbles().map((one) => one.dataset.seat)).toEqual(['alice'])
    }))
})
