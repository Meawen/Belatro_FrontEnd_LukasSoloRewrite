import { describe, test, expect, vi, afterEach, beforeEach } from 'vitest'
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { actions, privateFor, renderBoard, stateOf, tableState, view } from './testing'
import { advance, click } from '../../guide/testing'
import { find, indexOf, playTable } from '../../test/fixtures/views/table'
import { coachRooms, type LessonAt } from './coachRooms'
import { bubbleSpot } from './seatSpot'
import { layoutFor } from './model/fit'
import { cardTargets, trickCentre, type Rect } from './model/cardTargets'
import { boardModel, EMPTY_LOCAL } from './model/boardModel'
import type { CoachBubble, Coach } from './coach'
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
            expect(rect(goal()), `${size.width}x${size.height} ${at}`).toEqual(px(rooms.goal))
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
        // in the strip the name leads its line, so a bubble is one 40-px row
        expect(css).toMatch(/\.board-lesson__strip \.board-lesson__bubble \{[^}]*max-height: 40px;/)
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
            expect(rect(goal()), `${size.width} goal`).toEqual(px(rooms.goal))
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
        const observed: { callback: ResizeObserverCallback; disconnected: boolean }[] = []
        vi.stubGlobal('ResizeObserver', class {
            entry: { callback: ResizeObserverCallback; disconnected: boolean }
            constructor(callback: ResizeObserverCallback) {
                this.entry = { callback, disconnected: false }
                observed.push(this.entry)
            }
            observe() {}
            unobserve() {}
            disconnect() { this.entry.disconnected = true }
        })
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
            expect(rect(goal())).toEqual(px(coachRooms(layout, 'result', sheet).goal))
            expect(rect(deckRoom())).toEqual(px(coachRooms(layout, 'result', sheet).deck))
            // read once: the observer is gone, and a sheet that grows later moves nothing
            expect(observed.every((one) => one.disconnected)).toBe(true)
            sheetHeight = 400
            await act(async () => observed.forEach(({ callback }) => callback([], {} as ResizeObserver)))
            expect(rect(goal())).toEqual(px(coachRooms(layout, 'result', sheet).goal))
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
