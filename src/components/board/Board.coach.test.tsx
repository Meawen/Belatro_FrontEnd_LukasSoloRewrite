import { describe, test, expect, vi, afterEach, beforeEach } from 'vitest'
import { act, cleanup, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { actions, privateFor, renderBoard, stateOf, tableState, view } from './testing'
import { advance, click } from '../../guide/testing'
import { find, playTable } from '../../test/fixtures/views/table'
import type { CoachMove } from './coach'
import type { GameCard } from '../../types/game'
import { setLang } from '../../i18n/lang'
import { coachSpot } from './coachSpot'
import { layoutFor } from './model/fit'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// board.css as written (Vitest doesn't load CSS); not new URL(…, import.meta.url), which Vite turns into an import
const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'board.css'), 'utf8')

// the whole board renders in every test: slower than a 5-s default on a busy machine
vi.setConfig({ testTimeout: 20_000 })

beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})
afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
})

const table = playTable()
// my playing turn, trump Herc, nothing on the table: Kralj Herc and Baba Herc are a bela pair (Board.input.test.tsx)
const PLAY = view({ gameState: 'PLAYING', currentTrick: { leadPlayerId: 'carol', trump: 'HERC', plays: {} } })
const HAND: GameCard[] = [
    { boja: 'HERC', rank: 'KRALJ' },
    { boja: 'HERC', rank: 'BABA' },
    { boja: 'KARA', rank: 'AS' },
    { boja: 'PIK', rank: 'BABA' },
]
const playing = () => stateOf(privateFor(PLAY, true, HAND))
const bidding = () => stateOf(privateFor(view(), true))
const othersBid = () => stateOf(privateFor(view(), false))
// carol to play in mid-trick, Challenge available in the HUD; the open window, the hand result's Challenge
const challenging = () => tableState(find(table, 'play:bob:PIK-BABA'))
const inTheWindow = () => tableState(find(table, 'window-open'))

const AS_KARO: CoachMove = { kind: 'play', card: { boja: 'KARA', rank: 'AS' }, bela: false }
const card = (name: string) => screen.getByRole('button', { name })
const handCards = () => screen.getAllByTestId('hand-card')

/** A confirm that answers when the test says so (inside act: it sets state after the click's own act). */
function deferredConfirm() {
    let answer: (yes: boolean) => void = () => {}
    const confirm = vi.fn(() => new Promise<boolean>((resolve) => { answer = resolve }))
    return { confirm, settle: (yes: boolean) => act(async () => { answer(yes) }) }
}

describe('Board: the coach (open beta §7.2, §7.3)', () => {
    test('without a coach: no marks, no slot, the names as today', async () => {
        const user = userEvent.setup()
        const moves = actions()
        renderBoard({ state: playing(), actions: moves })
        expect(document.querySelector('[data-marked]')).toBeNull()
        expect(screen.queryByTestId('coach-panel')).toBeNull()
        await user.click(card('As Karo'))
        expect(moves.play).toHaveBeenCalledWith({ boja: 'KARA', rank: 'AS' }, false)
    })

    test('a refused card sends nothing and changes nothing; the coach says why', async () => {
        const user = userEvent.setup()
        const moves = actions()
        const coach = { allowed: vi.fn(() => false), onRefused: vi.fn() }
        renderBoard({ state: playing(), actions: moves, coach })
        await user.click(card('As Karo'))
        expect(coach.onRefused).toHaveBeenCalledTimes(1)
        expect(coach.onRefused).toHaveBeenCalledWith(AS_KARO)
        expect(moves.play).not.toHaveBeenCalled()
        expect(card('As Karo').querySelector('[data-pending]')).toBeNull()
        handCards().forEach((one) => expect(one).toBeEnabled())
        // Enter on the focused card is the same press
        card('As Karo').focus()
        await user.keyboard('{Enter}')
        expect(coach.onRefused).toHaveBeenCalledTimes(2)
        expect(coach.onRefused).toHaveBeenLastCalledWith(AS_KARO)
        expect(moves.play).not.toHaveBeenCalled()
        expect(document.querySelector('[data-pending]')).toBeNull()
        handCards().forEach((one) => expect(one).toBeEnabled())
    })

    test('a refused bid or pass sends nothing; the buttons stay enabled', async () => {
        const user = userEvent.setup()
        const moves = actions()
        const coach = { allowed: vi.fn(() => false), onRefused: vi.fn() }
        renderBoard({ state: bidding(), actions: moves, coach })
        await user.click(card('Call Herc'))
        expect(coach.onRefused).toHaveBeenLastCalledWith({ kind: 'bid', trump: 'HERC' })
        expect(moves.bidTrump).not.toHaveBeenCalled()
        await user.click(card('Pass'))
        expect(coach.onRefused).toHaveBeenLastCalledWith({ kind: 'pass' })
        expect(moves.passBid).not.toHaveBeenCalled()
        expect(coach.onRefused).toHaveBeenCalledTimes(2)
        expect(card('Call Herc')).toBeEnabled()
        expect(card('Pass')).toBeEnabled()
    })

    test('a refused Challenge sends nothing, in the HUD and in the hand result', async () => {
        const user = userEvent.setup()
        const moves = actions()
        const coach = { allowed: vi.fn(() => false), onRefused: vi.fn() }
        renderBoard({ state: challenging(), actions: moves, coach })
        await user.click(card('Challenge'))
        expect(coach.onRefused).toHaveBeenCalledTimes(1)
        expect(coach.onRefused).toHaveBeenCalledWith({ kind: 'challenge' })
        expect(moves.challenge).not.toHaveBeenCalled()
        expect(card('Challenge')).toBeEnabled()
        expect(card('Challenge')).not.toHaveAttribute('aria-busy')
        cleanup()

        renderBoard({ state: inTheWindow(), actions: moves, coach })
        const sheet = () => within(screen.getByTestId('hand-result')).getByRole('button', { name: 'Challenge' })
        await user.click(sheet())
        expect(coach.onRefused).toHaveBeenCalledTimes(2)
        expect(coach.onRefused).toHaveBeenLastCalledWith({ kind: 'challenge' })
        expect(moves.challenge).not.toHaveBeenCalled()
        expect(sheet()).toBeEnabled()
        expect(sheet()).not.toHaveAttribute('aria-busy')
    })

    test('an allowed move goes out through actions', async () => {
        const user = userEvent.setup()
        const moves = actions()
        const coach = { allowed: vi.fn(() => true), onRefused: vi.fn() }
        renderBoard({ state: playing(), actions: moves, coach })
        await user.click(card('As Karo'))
        expect(moves.play).toHaveBeenCalledTimes(1)
        expect(moves.play).toHaveBeenCalledWith({ boja: 'KARA', rank: 'AS' }, false)
        // it lifts and the hand locks, as today
        expect(card('As Karo').querySelector('[data-pending]')).not.toBeNull()
        handCards().forEach((one) => expect(one).toBeDisabled())
        cleanup()

        const { rerenderWith } = renderBoard({ state: bidding(), actions: moves, coach })
        await user.click(card('Call Karo'))
        expect(moves.bidTrump).toHaveBeenCalledWith('KARA')
        rerenderWith({ state: bidding() })
        await user.click(card('Pass'))
        expect(moves.passBid).toHaveBeenCalledTimes(1)
        cleanup()

        renderBoard({ state: challenging(), actions: moves, coach })
        await user.click(card('Challenge'))
        expect(moves.challenge).toHaveBeenCalledTimes(1)
        expect(card('Challenge')).toBeDisabled()

        expect(coach.allowed.mock.calls).toEqual([[AS_KARO], [{ kind: 'bid', trump: 'KARA' }], [{ kind: 'pass' }], [{ kind: 'challenge' }]])
        expect(coach.onRefused).not.toHaveBeenCalled()
    })

    test('bela: a card refused at the tap opens no prompt; a refused answer keeps the prompt; Play + Bela goes as {kind: play, bela: true}', async () => {
        const user = userEvent.setup()
        const moves = actions()
        const coach = {
            allowed: vi.fn((move: CoachMove) => move.kind === 'play' && move.card.rank === 'BABA' && move.card.boja === 'HERC' && move.bela),
            onRefused: vi.fn(),
        }
        renderBoard({ state: playing(), actions: moves, coach })
        await user.click(card('Kralj Herc'))
        expect(coach.onRefused).toHaveBeenCalledTimes(1)
        expect(coach.onRefused).toHaveBeenCalledWith({ kind: 'play', card: { boja: 'HERC', rank: 'KRALJ' }, bela: false })
        expect(screen.queryByTestId('bela-prompt')).toBeNull()

        await user.click(card('Baba Herc'))
        expect(screen.getByTestId('bela-prompt')).toBeInTheDocument()
        expect(coach.onRefused).toHaveBeenCalledTimes(1)

        await user.click(card('Play'))
        expect(coach.onRefused).toHaveBeenCalledTimes(2)
        expect(coach.onRefused).toHaveBeenLastCalledWith({ kind: 'play', card: { boja: 'HERC', rank: 'BABA' }, bela: false })
        expect(moves.play).not.toHaveBeenCalled()
        expect(screen.getByTestId('bela-prompt')).toBeInTheDocument()

        await user.click(card('Play + Bela'))
        expect(moves.play).toHaveBeenCalledTimes(1)
        expect(moves.play).toHaveBeenCalledWith({ boja: 'HERC', rank: 'BABA' }, true)
        expect(coach.onRefused).toHaveBeenCalledTimes(2)
    })

    test('marked cards carry the mark and a name suffix, in both languages', async () => {
        const user = userEvent.setup()
        const moves = actions()
        // TREF-AS isn't in my hand: it marks nothing
        renderBoard({ state: playing(), actions: moves, coach: { allowed: () => true, marked: ['KARA-AS', 'PIK-BABA', 'TREF-AS'] } })
        expect(document.querySelectorAll('[data-marked]')).toHaveLength(2)
        expect(card('As Karo, highlighted')).toHaveAttribute('data-marked')
        expect(card('Baba Pik, highlighted')).toHaveAttribute('data-marked')
        expect(card('Kralj Herc')).not.toHaveAttribute('data-marked')
        await user.click(card('As Karo, highlighted'))
        expect(moves.play).toHaveBeenCalledWith({ boja: 'KARA', rank: 'AS' }, false)
        cleanup()

        // the bela prompt keeps the plain name
        renderBoard({ state: playing(), coach: { allowed: () => true, marked: ['HERC-BABA'] } })
        await user.click(card('Baba Herc, highlighted'))
        expect(screen.getByRole('group', { name: 'Declare bela with Baba Herc?' })).toBeInTheDocument()
        cleanup()

        setLang('hr')
        try {
            renderBoard({ state: playing(), coach: { allowed: () => true, marked: ['KARA-AS'] } })
            expect(card('As Karo, označeno')).toHaveAttribute('data-marked')
        } finally {
            setLang('en')
        }

        expect(css).toMatch(/\.board-hand-card\[data-marked\] \.board-card__ring \{[^}]*box-shadow: 0 0 0 3px var\(--success\);[^}]*opacity: 1;/)
    })

    test('confirm: false sends nothing; true sends the move once, from the newest model', async () => {
        const user = userEvent.setup()
        const moves = actions()
        const { confirm, settle } = deferredConfirm()
        const coach = { allowed: vi.fn(() => true), confirm, onRefused: vi.fn() }
        renderBoard({ state: playing(), actions: moves, coach })
        await user.click(card('As Karo'))
        expect(confirm).toHaveBeenCalledTimes(1)
        expect(confirm).toHaveBeenCalledWith(AS_KARO)
        expect(moves.play).not.toHaveBeenCalled()
        expect(document.querySelector('[data-pending]')).toBeNull()

        // one confirm at a time: another press is ignored while it is open
        await user.click(card('Baba Pik'))
        expect(coach.allowed).toHaveBeenCalledTimes(1)
        expect(confirm).toHaveBeenCalledTimes(1)

        await settle(false)
        expect(moves.play).not.toHaveBeenCalled()
        handCards().forEach((one) => expect(one).toBeEnabled())

        await user.click(card('As Karo'))
        expect(confirm).toHaveBeenCalledTimes(2)
        await settle(true)
        expect(moves.play).toHaveBeenCalledTimes(1)
        expect(moves.play).toHaveBeenCalledWith({ boja: 'KARA', rank: 'AS' }, false)
        expect(card('As Karo').querySelector('[data-pending]')).not.toBeNull()
        handCards().forEach((one) => expect(one).toBeDisabled())
        expect(coach.onRefused).not.toHaveBeenCalled()
        cleanup()

        // the bid path
        const bid = deferredConfirm()
        renderBoard({ state: bidding(), actions: moves, coach: { allowed: () => true, confirm: bid.confirm } })
        await user.click(card('Pass'))
        expect(bid.confirm).toHaveBeenCalledWith({ kind: 'pass' })
        expect(moves.passBid).not.toHaveBeenCalled()
        await bid.settle(true)
        expect(moves.passBid).toHaveBeenCalledTimes(1)
    })

    test('a confirm that answers after my turn passed, or after the board is gone, sends nothing', async () => {
        const user = userEvent.setup()
        const moves = actions()
        const first = deferredConfirm()
        const { rerenderWith } = renderBoard({ state: playing(), actions: moves, coach: { allowed: () => true, confirm: first.confirm } })
        await user.click(card('As Karo'))
        expect(first.confirm).toHaveBeenCalledTimes(1)
        rerenderWith({ state: stateOf(privateFor(PLAY, false, HAND)) })
        await first.settle(true)
        expect(moves.play).not.toHaveBeenCalled()
        cleanup()

        const second = deferredConfirm()
        const { unmount } = renderBoard({ state: playing(), actions: moves, coach: { allowed: () => true, confirm: second.confirm } })
        await user.click(card('As Karo'))
        expect(second.confirm).toHaveBeenCalledTimes(1)
        unmount()
        await second.settle(true)
        expect(moves.play).not.toHaveBeenCalled()
    })

    test('the panel renders inside the board, under the HUD, without blocking the hand', async () => {
        const user = userEvent.setup()
        const moves = actions()
        renderBoard({ state: playing(), actions: moves, coach: { allowed: () => true, panel: <p>Lesson</p> } })
        const panel = within(screen.getByRole('region', { name: 'Game table' })).getByTestId('coach-panel')
        expect(panel).toHaveTextContent('Lesson')
        expect(panel.parentElement).toHaveClass('board-region', 'board-coach')
        expect(panel.closest('.board-area')).not.toBeNull()
        // after my hand, before the HUD: painted above the cards' regions, below what comes later
        expect(screen.getByTestId('hand').compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        expect(panel.compareDocumentPosition(document.querySelector('.board-hud')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        await user.click(card('As Karo'))
        expect(moves.play).toHaveBeenCalledWith({ boja: 'KARA', rank: 'AS' }, false)
        cleanup()

        renderBoard({ state: playing(), coach: { allowed: () => true } })
        expect(screen.queryByTestId('coach-panel')).toBeNull()

        // the region takes no taps; only the panel does; it scrolls past its room (LessonPanel scrolls its parentElement)
        expect(css).toMatch(/\.board-region \{[^}]*pointer-events: none;/)
        expect(css).toMatch(/\.board-coach \{[^}]*z-index: var\(--z-chips\);/)
        expect(css).toMatch(/\.board-coach__panel \{[^}]*position: absolute;[^}]*overflow: auto;[^}]*pointer-events: auto;/)
        // no fixed place in CSS: board-fit's layout decides it (coachSpot)
        expect(css).not.toMatch(/\.board-coach__panel \{[^}]*(top|max-height|translate):/)
        expect(css).not.toMatch(/:has\(\.board-(bid|challenge--hud)\) \.board-coach__panel/)
    })

    test.each([
        [{ width: 375, height: 812 }, 2], [{ width: 375, height: 553 }, 2], [{ width: 812, height: 375 }, 2], [{ width: 1280, height: 720 }, 1],
    ])('the panel sits where board-fit\'s layout leaves room for it (coachSpot): in play, while someone else bids, and with my bid panel up: %o @%d', (size, dpr) => {
        const before = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio')
        Object.defineProperty(window, 'devicePixelRatio', { value: dpr, configurable: true })
        try {
            const layout = layoutFor({ ...size, dpr })
            // in play; while someone else bids (no bid panel); on my bid turn, my bid panel up
            for (const [state, where] of [[playing(), 'play'], [othersBid(), 'bidding'], [bidding(), 'myBid']] as const) {
                const { unmount } = renderBoard({ state, viewport: size, coach: { allowed: () => true, panel: <p>Lesson</p> } })
                expect(screen.queryByRole('group', { name: 'Your bid' }) !== null, where).toBe(where === 'myBid')
                const at = coachSpot(layout, where)
                const panel = screen.getByTestId('coach-panel')
                expect([panel.style.left, panel.style.top, panel.style.width, panel.style.maxHeight], `${size.width}x${size.height} ${where}`)
                    .toEqual([`${at.left}px`, `${at.top}px`, `${at.width}px`, `${at.maxHeight}px`])
                unmount()
            }
        } finally {
            if (before) Object.defineProperty(window, 'devicePixelRatio', before)
            else delete (window as { devicePixelRatio?: number }).devicePixelRatio
        }
    })

    test('while the bid panel shows, it comes later (and on --z-bid): the panel\'s spot keeps off it (coachSpot), the lesson scrolls in its room', () => {
        renderBoard({ state: bidding(), coach: { allowed: () => true, panel: <p>Lesson</p> } })
        const panel = screen.getByTestId('coach-panel')
        const bid = screen.getByRole('group', { name: 'Your bid' })
        expect(bid).toHaveClass('board-bid')
        expect(panel.compareDocumentPosition(bid) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        // the bid panel's centre per layout, as coachSpot's BID reads it (if it moves, move it there too)
        expect(css).toMatch(/\.board-bid \{\s*left: 50%;\s*top: 44%;/)
        expect(css).toMatch(/\.board\[data-layout="landscape"\] \.board-bid \{\s*top: 46%;/)
        expect(css).toMatch(/\.board\[data-layout="portrait"\] \.board-bid \{\s*top: 36%;/)
    })

    test('a confirm that throws or rejects sends nothing and clears the guard: the next press asks again and goes', async () => {
        const user = userEvent.setup()
        const moves = actions()
        const unhandled = vi.fn()
        process.on('unhandledRejection', unhandled)
        try {
            const confirm = vi.fn<(move: CoachMove) => Promise<boolean>>()
                .mockImplementationOnce(() => { throw new Error('the warning broke') })
                .mockImplementationOnce(() => Promise.reject(new Error('the warning closed')))
                .mockImplementation(() => Promise.resolve(true))
            renderBoard({ state: playing(), actions: moves, coach: { allowed: () => true, confirm } })
            await user.click(card('As Karo'))
            await act(async () => {})
            expect(confirm).toHaveBeenCalledTimes(1)
            expect(moves.play).not.toHaveBeenCalled()
            handCards().forEach((one) => expect(one).toBeEnabled())

            await user.click(card('As Karo'))
            await act(async () => {})
            expect(confirm).toHaveBeenCalledTimes(2)
            expect(moves.play).not.toHaveBeenCalled()

            await user.click(card('As Karo'))
            await act(async () => {})
            expect(confirm).toHaveBeenCalledTimes(3)
            expect(moves.play).toHaveBeenCalledTimes(1)
            expect(moves.play).toHaveBeenCalledWith({ boja: 'KARA', rank: 'AS' }, false)
            // a rejection reports as unhandled only after the microtasks: wait a task
            await new Promise((done) => setTimeout(done, 0))
            expect(unhandled).not.toHaveBeenCalled()
        } finally {
            process.off('unhandledRejection', unhandled)
        }
    })

    test('a bela answer and the Challenge each go through confirm', async () => {
        const user = userEvent.setup()
        const moves = actions()
        const bela = deferredConfirm()
        renderBoard({ state: playing(), actions: moves, coach: { allowed: () => true, confirm: bela.confirm } })
        // the prompt opens without asking (nothing leaves yet); its answer asks
        await user.click(card('Baba Herc'))
        expect(bela.confirm).not.toHaveBeenCalled()
        await user.click(card('Play + Bela'))
        expect(bela.confirm).toHaveBeenCalledWith({ kind: 'play', card: { boja: 'HERC', rank: 'BABA' }, bela: true })
        expect(moves.play).not.toHaveBeenCalled()
        expect(screen.getByTestId('bela-prompt')).toBeInTheDocument()
        await bela.settle(true)
        expect(moves.play).toHaveBeenCalledTimes(1)
        expect(moves.play).toHaveBeenCalledWith({ boja: 'HERC', rank: 'BABA' }, true)
        expect(screen.queryByTestId('bela-prompt')).toBeNull()
        cleanup()

        const challenge = deferredConfirm()
        renderBoard({ state: challenging(), actions: moves, coach: { allowed: () => true, confirm: challenge.confirm } })
        await user.click(card('Challenge'))
        expect(challenge.confirm).toHaveBeenCalledWith({ kind: 'challenge' })
        expect(moves.challenge).not.toHaveBeenCalled()
        // nothing waits while it is open: the button stays as it was
        expect(card('Challenge')).toBeEnabled()
        expect(card('Challenge')).not.toHaveAttribute('aria-busy')
        await challenge.settle(true)
        expect(moves.challenge).toHaveBeenCalledTimes(1)
        expect(card('Challenge')).toBeDisabled()
    })
})

describe('lift, dim and slide-back (Škola bele redesign §5.4)', () => {
    // Motion steps on jsdom's animation frames, a setInterval that the first outstanding frame request starts: a frame
    // asked for on real time never comes on fake time, and one asked for on fake time is dropped with the fake timers,
    // stalling Motion for the rest of the file. So each test starts with no frame outstanding (the last test's has
    // come) and ends with Motion at rest.
    beforeEach(async () => {
        await new Promise((done) => requestAnimationFrame(() => done(undefined)))
    })
    afterEach(async () => {
        if (vi.isFakeTimers()) await advance(2000)
    })

    // my playing turn, trump Herc: hand 1's followSuit, the 9 and the 10 Tref allowed
    const TREFS: GameCard[] = [
        { boja: 'TREF', rank: 'DEVETKA' },
        { boja: 'TREF', rank: 'DESETKA' },
        { boja: 'KARA', rank: 'AS' },
        { boja: 'PIK', rank: 'BABA' },
    ]
    const followSuit = () => stateOf(privateFor(PLAY, true, TREFS))
    const LIFTED = ['TREF-DEVETKA', 'TREF-DESETKA']
    const handCard = (id: string) => handCards().find((one) => one.dataset.card === id)!
    const pend = (id: string) => handCard(id).querySelector<HTMLElement>('.board-card__pend')!
    /** The pend layer's translate, in px: [x, y] (0 where it has none). */
    const shift = (id: string) => {
        const transform = pend(id).style.transform
        const x = /translateX\((-?[\d.]+)px\)/.exec(transform)
        const y = /translateY\((-?[\d.]+)px\)/.exec(transform)
        return [x ? Number(x[1]) : 0, y ? Number(y[1]) : 0]
    }
    const atRest = (id: string) => {
        const transform = pend(id).style.transform
        expect(transform === '' || transform === 'none' || shift(id).every((px) => Math.abs(px) < 0.5), `${id}: ${transform}`).toBe(true)
    }

    test('lifted cards are marked and lifted; the rest are dimmed', async () => {
        vi.useFakeTimers()
        renderBoard({ state: followSuit(), coach: { allowed: () => true, lifted: LIFTED } })
        // the lift springs up (spring.quick)
        await advance(500)
        for (const id of LIFTED) {
            expect(handCard(id)).toHaveAttribute('data-marked', 'true')
            expect(handCard(id)).toHaveAttribute('data-lifted', 'true')
            expect(handCard(id)).not.toHaveAttribute('data-dimmed')
        }
        expect(card('9 Tref, highlighted')).toBe(handCard('TREF-DEVETKA'))
        expect(card('10 Tref, highlighted')).toBe(handCard('TREF-DESETKA'))
        // the lift is the pend layer's −12 px
        LIFTED.forEach((id) => expect(shift(id).map(Math.round)).toEqual([0, -12]))
        for (const [id, name] of [['KARA-AS', 'As Karo'], ['PIK-BABA', 'Baba Pik']]) {
            expect(handCard(id)).toHaveAttribute('data-dimmed', 'true')
            expect(handCard(id)).not.toHaveAttribute('data-lifted')
            expect(handCard(id)).not.toHaveAttribute('data-marked')
            // the plain name, still pressable
            expect(handCard(id)).toHaveAttribute('aria-label', name)
            expect(handCard(id)).toBeEnabled()
            atRest(id)
        }
        // the dim is the art's filter, under the hand card (as the declarations' dim, keeping the card's shadow)
        expect(css).toMatch(/\.board-hand-card\[data-dimmed\] \.ui-card[^{]*\{[^}]*filter: [^;]*brightness\(\.45\) saturate\(\.6\);/)
    })

    test('without lifted nothing lifts or dims (hand 2\'s coach: marked only)', async () => {
        vi.useFakeTimers()
        renderBoard({ state: followSuit(), coach: { allowed: () => true, marked: LIFTED } })
        await advance(500)
        expect(handCard('TREF-DEVETKA')).toHaveAttribute('data-marked', 'true')
        expect(document.querySelector('[data-dimmed]')).toBeNull()
        expect(document.querySelector('[data-lifted]')).toBeNull()
        LIFTED.forEach(atRest)
    })

    test('a refused card slides when slideBack is on', () => {
        const moves = actions()
        const coach = { allowed: vi.fn(() => false), onRefused: vi.fn(), slideBack: true }
        renderBoard({ state: followSuit(), actions: moves, coach })
        click(card('As Karo'))
        expect(coach.onRefused).toHaveBeenCalledTimes(1)
        expect(coach.onRefused).toHaveBeenCalledWith(AS_KARO)
        Object.values(moves).forEach((move) => expect(move).not.toHaveBeenCalled())
        expect(handCard('KARA-AS')).toHaveAttribute('data-slide', '1')
        expect(document.querySelectorAll('[data-slide]')).toHaveLength(1)
        expect(document.querySelector('[data-pending]')).toBeNull()
        handCards().forEach((one) => expect(one).toBeEnabled())
    })

    test('a refused card without slideBack does not slide (as today)', () => {
        const coach = { allowed: vi.fn(() => false), onRefused: vi.fn() }
        renderBoard({ state: followSuit(), coach })
        click(card('As Karo'))
        expect(coach.onRefused).toHaveBeenCalledTimes(1)
        expect(document.querySelector('[data-slide]')).toBeNull()
    })

    test('a second refused tap while a dimmed card slides back re-targets from where it is and ends at rest', async () => {
        vi.useFakeTimers()
        const moves = actions()
        const coach = { allowed: vi.fn(() => false), onRefused: vi.fn(), slideBack: true, lifted: ['TREF-DEVETKA'] }
        renderBoard({ state: followSuit(), actions: moves, coach })
        expect(handCard('KARA-AS')).toHaveAttribute('data-dimmed', 'true')
        const y = () => shift('KARA-AS')[1]
        click(card('As Karo'))
        // out toward my trick slot (up the felt), then on its way back: sample it once it is 25 px back from its turn
        let turn = 0
        let last = 0
        for (let t = 0; t < 1000 && !(turn < 0 && y() > turn + 25); t += 16) {
            last = y()
            await advance(16, 16)
            turn = Math.min(turn, y())
        }
        const sample = y()
        expect(turn).toBeLessThan(-60)
        expect(sample, 'heading back toward rest').toBeGreaterThan(last)
        expect(sample, 'still well out').toBeLessThan(-30)

        click(card('As Karo'))
        // a frame or two later it is about where it was: re-targeted from the screen, not restarted from its place
        await advance(20, 20)
        expect(Math.abs(y() - sample)).toBeLessThan(8)
        // then out again, past the sample: the second refusal played
        await advance(60, 20)
        expect(y()).toBeLessThan(sample - 10)

        await advance(1500)
        expect(handCard('KARA-AS')).toHaveAttribute('data-slide', '2')
        expect(coach.onRefused).toHaveBeenCalledTimes(2)
        Object.values(moves).forEach((move) => expect(move).not.toHaveBeenCalled())
        atRest('KARA-AS')
    })

    test('a slide goes back to the lift: a refused lifted card ends at −12 px', async () => {
        vi.useFakeTimers()
        const coach = { allowed: vi.fn(() => false), onRefused: vi.fn(), slideBack: true, lifted: LIFTED }
        renderBoard({ state: followSuit(), coach })
        click(card('10 Tref, highlighted'))
        expect(handCard('TREF-DESETKA')).toHaveAttribute('data-slide', '1')
        await advance(1000)
        expect(shift('TREF-DESETKA').map(Math.round)).toEqual([0, -12])
    })

    test('a card lifted mid-slide comes back to its lift, not where it started', async () => {
        vi.useFakeTimers()
        const coach = { allowed: vi.fn(() => false), onRefused: vi.fn(), slideBack: true, lifted: ['TREF-DEVETKA'] }
        const { rerenderWith } = renderBoard({ state: followSuit(), coach })
        click(card('As Karo'))
        await advance(60)
        expect(shift('KARA-AS')[1]).toBeLessThan(0)
        rerenderWith({ coach: { ...coach, lifted: ['KARA-AS'] } })
        await advance(1000)
        expect(shift('KARA-AS').map(Math.round)).toEqual([0, -12])
    })

    test.each([
        ['a plain card', undefined],
        ['a dimmed card (a lifted set present)', ['TREF-DEVETKA']],
    ])('reduced motion: %s refused doesn\'t move; its art dips 1 → 0.4 → 1 in 150 ms (Ruling R10)', async (_, lifted) => {
        vi.useFakeTimers()
        const coach = { allowed: vi.fn(() => false), onRefused: vi.fn(), slideBack: true, lifted }
        renderBoard({ state: followSuit(), coach }, { reducedMotion: 'always' })
        const dimmed = lifted ? 'true' : null
        expect(handCard('KARA-AS').getAttribute('data-dimmed')).toBe(dimmed)
        const art = () => handCard('KARA-AS').querySelector<HTMLElement>('.board-card__face .ui-card')!
        const opacity = () => Number(art().style.opacity || 1)
        expect(opacity()).toBe(1)
        click(card('As Karo'))
        expect(handCard('KARA-AS')).toHaveAttribute('data-slide', '1')
        expect(handCard('KARA-AS')).toHaveAttribute('data-flash', 'dim')
        // in 8-ms steps to 144 ms: the art dips to 0.4 and is on its way back; the card never moves
        const seen: number[] = []
        for (let t = 8; t <= 144; t += 8) {
            await advance(8, 8)
            seen.push(opacity())
            expect(pend('KARA-AS').style.transform).not.toMatch(/translate/)
        }
        expect(Math.min(...seen)).toBeCloseTo(0.4, 2)
        expect(seen.at(-1)).toBeGreaterThan(Math.min(...seen))
        await advance(5)
        expect(handCard('KARA-AS')).toHaveAttribute('data-flash', 'dim')
        await advance(1)
        expect(handCard('KARA-AS')).not.toHaveAttribute('data-flash')
        // back to 1 by the next frame or two, still unmoved; a dimmed card stays dimmed (the filter is its state)
        await advance(30)
        expect(opacity()).toBe(1)
        expect(pend('KARA-AS').style.transform).not.toMatch(/translate/)
        expect(handCard('KARA-AS').getAttribute('data-dimmed')).toBe(dimmed)
        // the dip is Motion's, inline: nothing in CSS keys on it (no filter dim for a refusal)
        expect(css).not.toMatch(/data-flash/)
    })

    test('no coach: no lift, dim or slide attributes (G6)', () => {
        const moves = actions()
        renderBoard({ state: followSuit(), actions: moves })
        click(card('As Karo'))
        expect(moves.play).toHaveBeenCalledWith({ boja: 'KARA', rank: 'AS' }, false)
        for (const attribute of ['data-lifted', 'data-dimmed', 'data-slide', 'data-flash', 'data-marked']) {
            expect(document.querySelector(`[${attribute}]`), attribute).toBeNull()
        }
    })
})

describe('rings on the suit buttons and Challenge; my plate\'s name (Škola bele redesign §5.3, §5.4)', () => {
    // as in the block above: start with no animation frame outstanding (Motion stalls in jsdom when a file mixes fake
    // and real timers); these tests run on real time and wait on no animation
    beforeEach(async () => {
        await new Promise((done) => requestAnimationFrame(() => done(undefined)))
    })
    afterEach(async () => {
        if (vi.isFakeTimers()) await advance(2000)
    })

    const SUITS = ['Call Herc', 'Call Karo', 'Call Pik', 'Call Tref']
    const suitButtons = () => screen.getAllByRole('button', { name: /^Call / })
    // hand 1's table: me ('ti') with Mara across, Ivo and Ana beside; bidding, nobody to act yet (the deal)
    const SKOLA = ['ti', 'ivo', 'mara', 'ana'].map((id) => ({ id, cardsLeft: 8 }))
    const opener = () => stateOf(privateFor(view({ seatingOrder: SKOLA, teamA: [SKOLA[0], SKOLA[2]], teamB: [SKOLA[1], SKOLA[3]] }), false))
    const label = (id: string) => screen.getByTestId(`seat-${id}`).querySelector('.board-seat__label')!
    /** Every Challenge on the board: the HUD's, the hand-result sheet's, or both. */
    const challenges = () => screen.getAllByRole('button', { name: 'Challenge' })
    const sheetChallenge = () => within(screen.getByTestId('hand-result')).getByRole('button', { name: 'Challenge' })

    test('liftedBids rings those suit buttons only', async () => {
        const user = userEvent.setup()
        const moves = actions()
        const { rerenderWith } = renderBoard({ state: bidding(), actions: moves, coach: { allowed: () => true, liftedBids: ['HERC', 'KARA', 'PIK', 'TREF'] } })
        expect(suitButtons()).toHaveLength(4)
        SUITS.forEach((name) => expect(card(name), name).toHaveAttribute('data-marked', 'true'))
        expect(card('Pass')).not.toHaveAttribute('data-marked')
        // each keeps focus-inside's outline (the ringed one moved further in, below)
        suitButtons().forEach((one) => expect(one).toHaveClass('focus-inside'))
        // the ring is all it adds: no hand card is marked, and a ringed suit still calls
        expect(document.querySelectorAll('[data-marked]')).toHaveLength(4)
        await user.click(card('Call Herc'))
        expect(moves.bidTrump).toHaveBeenCalledWith('HERC')

        // only those named
        rerenderWith({ state: bidding(), coach: { allowed: () => true, liftedBids: ['HERC'] } })
        expect(card('Call Herc')).toHaveAttribute('data-marked', 'true')
        for (const name of SUITS.slice(1)) expect(card(name), name).not.toHaveAttribute('data-marked')
        expect(card('Pass')).not.toHaveAttribute('data-marked')
        cleanup()

        // only while my bid panel shows: someone else's bid turn rings nothing
        renderBoard({ state: othersBid(), coach: { allowed: () => true, liftedBids: ['HERC', 'KARA', 'PIK', 'TREF'] } })
        expect(screen.queryByRole('group', { name: 'Your bid' })).toBeNull()
        expect(document.querySelector('[data-marked]')).toBeNull()

        // the marked ring's success green, drawn inside the notched button (its clip would cut a ring outside), with a
        // 1-px ink line inside it that parts it from the suit's fill (Ruling R12)
        expect(css).toMatch(/\.board-bid__suit\[data-marked\] \{[^}]*box-shadow: inset 0 0 0 3px var\(--success\), inset 0 0 0 4px var\(--ink\);/)
        // keyboard focus stays visible on a ringed suit: focus-inside's 2-px outline (3–5 px in, ink on Karo and Tref)
        // would sit on the ink line, so it moves in to 5–7 px, with 1 px of the fill between them
        expect(css).toMatch(/\.board-bid__suit\[data-marked\]:focus-visible \{\s*outline-offset: -7px;\s*\}/)
    })

    test('liftChallenge rings Challenge in the HUD and in the hand-result sheet', () => {
        renderBoard({ state: challenging(), coach: { allowed: () => true, liftChallenge: true } })
        expect(card('Challenge')).toHaveAttribute('data-marked', 'true')
        expect(card('Challenge').closest('.board-challenge--hud')).not.toBeNull()
        // the button only: not its info button
        expect(document.querySelectorAll('[data-marked]')).toHaveLength(1)
        cleanup()

        renderBoard({ state: inTheWindow(), coach: { allowed: () => true, liftChallenge: true } })
        expect(sheetChallenge()).toHaveAttribute('data-marked', 'true')
        challenges().forEach((one) => expect(one).toHaveAttribute('data-marked', 'true'))
        cleanup()

        // without it, Challenge has no ring
        renderBoard({ state: inTheWindow(), coach: { allowed: () => true } })
        challenges().forEach((one) => expect(one).not.toHaveAttribute('data-marked'))

        // the marked ring's success green, as the button's edge (drawn inside its notch, §3.4), with its ink line (R12)
        expect(css).toMatch(/\.board-challenge \.ui-btn\[data-marked\] \{[^}]*--btn-edge: inset 0 0 0 3px var\(--success\), inset 0 0 0 4px var\(--ink\);/)
        // the hand cards' marked ring stays as it was (hand 2 relies on it)
        expect(css).toMatch(/\.board-hand-card\[data-marked\] \.board-card__ring \{\s*box-shadow: 0 0 0 3px var\(--success\);\s*opacity: 1;\s*\}/)
    })

    test('names replaces my plate\'s label', () => {
        setLang('hr')
        try {
            renderBoard({ state: opener(), me: 'ti', coach: { allowed: () => true, names: { ti: 'Stipe' } } })
            expect(label('ti')).toHaveTextContent(/^Stipe$/)
            expect(within(screen.getByTestId('seat-ti')).queryByText('Ti')).toBeNull()
            // the others keep their own, as plain text
            expect(label('ivo')).toHaveTextContent(/^ivo$/)
            expect(label('ivo').childElementCount).toBe(0)
            cleanup()

            renderBoard({ state: opener(), me: 'ti', coach: { allowed: () => true } })
            expect(label('ti')).toHaveTextContent(/^Ti$/)
            expect(within(screen.getByTestId('seat-ti')).queryByText('Stipe')).toBeNull()
        } finally {
            setLang('en')
        }
    })

    test.each([
        ['spring.quick', undefined],
        ['reduced motion: a fade', 'always'],
    ] as const)('names going away cross-fades my plate\'s label to Ti, opacity only (%s; Ruling R13)', async (_, reducedMotion) => {
        vi.useFakeTimers()
        setLang('hr')
        try {
            const { rerenderWith } = renderBoard({ state: opener(), me: 'ti', coach: { allowed: () => true, names: { ti: 'Stipe' } } }, { reducedMotion })
            await advance(500)
            expect(label('ti')).toHaveTextContent(/^Stipe$/)
            const shown = (text: string) => [...label('ti').querySelectorAll<HTMLElement>('.board-seat__fade > span')].find((one) => one.textContent === text)
            const opacity = (one: HTMLElement | undefined) => (one ? Number(one.style.opacity === '' ? 1 : one.style.opacity) : null)
            const still = () => ['Ti', 'Stipe'].forEach((text) => expect(shown(text)?.style.transform ?? '', text).not.toMatch(/translate|scale|rotate/))

            rerenderWith({ coach: { allowed: () => true } })
            // the new name comes in at 0, in the same cell as the old one, which is still there
            expect(opacity(shown('Ti'))).toBe(0)
            expect(opacity(shown('Stipe'))).toBe(1)
            const ti: number[] = []
            const stipe: number[] = []
            for (let t = 8; t <= 104; t += 8) {
                await advance(8, 8)
                ti.push(opacity(shown('Ti'))!)
                stipe.push(opacity(shown('Stipe')) ?? 0)
                still()
            }
            // both at once, part way: a cross-fade, not a swap
            expect(ti.some((value, i) => value > 0.1 && value < 0.9 && stipe[i] > 0.1 && stipe[i] < 0.9), `Ti ${ti} / Stipe ${stipe}`).toBe(true)
            ti.slice(1).forEach((value, i) => expect(value).toBeGreaterThanOrEqual(ti[i]))
            stipe.slice(1).forEach((value, i) => expect(value).toBeLessThanOrEqual(stipe[i]))
            // ~100 ms in: the 75-ms fade is done; spring.quick (0.2 s) is still on its way
            if (reducedMotion) expect(ti.at(-1)).toBe(1)
            else expect(ti.at(-1)).toBeLessThan(0.99)

            await advance(1000)
            expect(label('ti')).toHaveTextContent(/^Ti$/)
            expect(shown('Stipe')).toBeUndefined()
            expect(opacity(shown('Ti'))).toBe(1)
            still()
        } finally {
            setLang('en')
        }
    })

    test('no coach: no rings, names as before (G6)', () => {
        renderBoard({ state: bidding() })
        expect(suitButtons()).toHaveLength(4)
        expect(document.querySelector('[data-marked]')).toBeNull()
        cleanup()

        renderBoard({ state: challenging() })
        expect(document.querySelector('[data-marked]')).toBeNull()
        cleanup()

        renderBoard({ state: inTheWindow() })
        expect(sheetChallenge()).toBeInTheDocument()
        expect(document.querySelector('[data-marked]')).toBeNull()
        cleanup()

        // hand 2's coach (marks only) rings no button either
        renderBoard({ state: bidding(), coach: { allowed: () => true, marked: ['HERC-AS'] } })
        suitButtons().forEach((one) => expect(one).not.toHaveAttribute('data-marked'))
        expect(card('Pass')).not.toHaveAttribute('data-marked')
        cleanup()

        setLang('hr')
        try {
            renderBoard({ state: opener(), me: 'ti' })
            expect(label('ti')).toHaveTextContent(/^Ti$/)
            expect(label('mara')).toHaveTextContent(/^mara$/)
            // the plain text, as ever: no cross-fade cell
            expect(document.querySelector('.board-seat__fade')).toBeNull()
            expect(label('ti').childElementCount).toBe(0)
        } finally {
            setLang('en')
        }
    })
})
