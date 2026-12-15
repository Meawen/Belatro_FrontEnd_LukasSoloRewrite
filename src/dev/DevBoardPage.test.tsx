import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { MotionGlobalConfig } from 'motion/react'
import DevBoardPage from './DevBoardPage'
import { RECORDINGS } from './recordings'
import { playTable } from '../test/fixtures/views/table'
import { en } from '../i18n/catalog/en'
import { hr } from '../i18n/catalog/hr'
import { setLang } from '../i18n/lang'

// the whole board renders in every test: slower than a 5-s default on a busy machine
vi.setConfig({ testTimeout: 20_000 })

// one recording, as Task 11.1's recorder writes them: what carol's tab received, in the server's order
vi.mock('./recordings', async () => {
    const { deliveries, playTable } = await import('../test/fixtures/views/table')
    const frames = deliveries(playTable(), 'carol').map((delivery, i) => ({ ...delivery, at: i * 800 }))
    return { RECORDINGS: { 'recorded-test': { format: 'stiglja-recorded-views/1', gameId: 'g1', me: 'carol', frames } } }
})

beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})
afterEach(() => {
    window.history.replaceState({}, '', '/')
    MotionGlobalConfig.skipAnimations = false
    vi.restoreAllMocks()
})

function open(search: string) {
    window.history.replaceState({}, '', `/dev/board${search}`)
    return render(<MemoryRouter><DevBoardPage /></MemoryRouter>)
}

describe('/dev/board (spec §4.17)', () => {
    test('from the start, Step feeds the real board one frame at a time', async () => {
        const user = userEvent.setup()
        open('?seat=carol')
        expect(screen.getByText('Press Play or Step: no frame has arrived yet.')).toBeInTheDocument()
        await user.click(screen.getByRole('button', { name: 'Step' }))
        expect(screen.getByTestId('game-phase')).toHaveTextContent('Bidding')
        expect(screen.getAllByTestId('hand-card')).toHaveLength(6)
    })

    test('a jump lands on that fan-out as a snapshot, and the URL can ask for one, without controls or animations', async () => {
        const user = userEvent.setup()
        open('?seat=carol&at=deal')
        await user.clear(screen.getByRole('textbox', { name: 'Fan-out index or label' }))
        await user.type(screen.getByRole('textbox', { name: 'Fan-out index or label' }), 'call:')
        await user.click(screen.getByRole('button', { name: 'Jump' }))
        expect(screen.getByTestId('trump').textContent).toBe('Herc')
        expect(screen.getAllByTestId('hand-card')).toHaveLength(8)
    })

    test('fixture= replays a recording frame by frame for the seat that received it, without the synthetic table\'s seat picker and jump', async () => {
        const user = userEvent.setup()
        open('?fixture=recorded-test')
        expect(screen.queryByRole('combobox', { name: 'Seat' })).not.toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Jump' })).not.toBeInTheDocument()
        await user.click(screen.getByRole('button', { name: 'Step' }))
        await user.click(screen.getByRole('button', { name: 'Step' }))
        expect(screen.getByTestId('game-phase')).toHaveTextContent('Bidding')
        const carols = playTable()[0].private.carol.hand.map((card) => `${card.boja}-${card.rank}`).sort()
        expect(screen.getAllByTestId('hand-card').map((card) => card.getAttribute('data-card')).sort()).toEqual(carols)
        expect(screen.getByText(`recorded-test · 2/${RECORDINGS['recorded-test'].frames.length}`)).toBeInTheDocument()
    })

    test('an unknown recording says so', () => {
        open('?fixture=recorded-nope')
        expect(screen.getByText('No recording named recorded-nope under src/test/fixtures/views/.')).toBeInTheDocument()
        expect(screen.queryByTestId('game-phase')).not.toBeInTheDocument()
    })

    test('live=1 draws the fan-out before `at`, then steps into it live: the moment from its start, or t ms in; the challenge banner (gameplay rules §6)', () => {
        const bubbles = () => [...document.querySelectorAll('.board-moment__bubble')].map((bubble) => `${bubble.getAttribute('data-seat')} ${bubble.textContent}`)
        // seed 1254: alice 20, bob 20, carol 100 + 20, dave 20; a jump shows the moment said, a live step from its start
        open('?seat=carol&seed=1254&at=call:&controls=0&skip=1')
        expect(bubbles()).toEqual(['carol 100 + 20', 'dave 20', 'alice 20', 'bob 20'])
        cleanup()
        open('?seat=carol&seed=1254&at=call:&live=1&controls=0&skip=1')
        expect(bubbles()).toEqual(['alice 20'])
        cleanup()
        open('?seat=carol&seed=1254&at=call:&live=1&t=700&controls=0&skip=1')
        expect(bubbles()).toEqual(['alice 20', 'bob 20'])
        cleanup()
        // a snapshot never says a challenge; stepped in live, every screen does
        open('?seat=carol&challenge=bob:2:wrong&at=challenge:&controls=0&skip=1')
        expect(document.querySelector('.board-banner')).toBeNull()
        expect(screen.getByText('bob: no challenge left')).toBeInTheDocument()
        cleanup()
        open('?seat=carol&challenge=bob:2:wrong&at=challenge:&live=1&controls=0&skip=1')
        expect(document.querySelector('.board-banner__panel')).toHaveTextContent('bob challenges!')
    })

    test('controls=0 shows only the board; skip=1 skips every animation', () => {
        open('?seat=dave&at=window-open&controls=0&skip=1')
        expect(screen.queryByRole('button', { name: 'Step' })).not.toBeInTheDocument()
        expect(screen.getByTestId('game-phase')).toHaveTextContent('Hand finished')
        expect(MotionGlobalConfig.skipAnimations).toBe(true)
    })

    test('coach=demo: a stand-in coach marks every other card and shows its panel (open beta §7.2, §7.3)', () => {
        open('?seat=carol&at=play:bob:PIK-BABA&controls=0&skip=1&coach=demo')
        expect(within(screen.getByTestId('coach-panel')).getByRole('button', { name: 'Coach preview' })).toBeInTheDocument()
        expect(document.querySelectorAll('[data-testid="hand-card"][data-marked]')).toHaveLength(4)
        cleanup()
        open('?seat=carol&at=play:bob:PIK-BABA&controls=0&skip=1')
        expect(screen.queryByTestId('coach-panel')).not.toBeInTheDocument()
        expect(document.querySelectorAll('[data-marked]')).toHaveLength(0)
    })

    test('coach=long: the same stand-in with a lesson taller than the room above the bid panel, its button last', () => {
        open('?seat=carol&at=bid:bob:PASS&controls=0&skip=1&coach=long')
        const panel = screen.getByTestId('coach-panel')
        expect(panel.querySelectorAll('p')).toHaveLength(4)
        expect(panel.lastElementChild).toBe(within(panel).getByRole('button', { name: 'Coach preview' }))
        expect(screen.getByRole('group', { name: 'Your bid' })).toBeInTheDocument()
        expect(document.querySelectorAll('[data-testid="hand-card"][data-marked]')).toHaveLength(3)
    })

    test('endReason=MADE_ROOM&guest=1: the game in hand ends cut to make room, and a guest sees the cut sheet (capacity spec §8)', () => {
        open('?seat=carol&at=play:bob:PIK-BABA&controls=0&skip=1&endReason=MADE_ROOM&guest=1')
        const sheet = screen.getByRole('region', { name: 'We needed your seat.' })
        expect(within(sheet).getAllByRole('button').map((button) => button.textContent)).toEqual(['Sign up', 'Back'])
        cleanup()
        // a member's end sheet: the way out is Doma
        open('?seat=carol&at=play:bob:PIK-BABA&controls=0&skip=1&endReason=MADE_ROOM')
        expect(within(screen.getByRole('region', { name: 'We needed your seat.' })).getByRole('button', { name: 'Home' })).toBeInTheDocument()
    })

    test('refusal=guestsPaused&guest=1 at a finished game: the end sheet with the refused rematch and the guest line (capacity spec §8)', () => {
        open('?seat=carol&scores=990,900&at=game-over&controls=0&skip=1&refusal=guestsPaused&guest=1')
        const notice = screen.getByRole('region', { name: 'Lots of players right now' })
        const area = document.querySelector<HTMLElement>('.board-end__rematch')!
        expect(area).toContainElement(notice)
        // Play again is the retry, so the line carries only the guest's Sign up
        expect(within(notice).getAllByRole('button').map((button) => button.textContent)).toEqual(['Sign up'])
        // as after the REFUSED frame (useRematch): the server cleared the votes, so Play again is on again
        expect(screen.getByTestId('rematch-votes').textContent).toBe('0/4 want to play again')
        expect(within(area).getByRole('button', { name: 'Play again' })).toBeEnabled()
        cleanup()
        // without it, the same end has no line
        open('?seat=carol&scores=990,900&at=game-over&controls=0&skip=1&guest=1')
        expect(within(document.querySelector<HTMLElement>('.board-end__rematch')!).getByRole('button', { name: 'Play again' })).toBeInTheDocument()
        expect(screen.queryByRole('region', { name: 'Lots of players right now' })).not.toBeInTheDocument()
    })

    test.each([['en', en], ['hr', hr]] as const)('coach=lesson (%s): a stand-in lesson layer, for fit-check: lifted cards, the longest goal, two bubbles, a 12-card deck and Exit, no panel, in the page\'s language (Škola bele redesign §5.4–§5.8; Task 10d: fit-check\'s en runs measure the English goal)', (lang, copy) => {
        setLang(lang)
        try {
            open('?seat=carol&at=play:bob:PIK-BABA&controls=0&skip=1&coach=lesson')
            expect(screen.queryByTestId('coach-panel')).not.toBeInTheDocument()
            // every other card of my hand lifts; the rest dims
            const cards = screen.getAllByTestId('hand-card')
            expect(cards.filter((card) => card.hasAttribute('data-lifted'))).toHaveLength(4)
            expect(cards.filter((card) => card.hasAttribute('data-dimmed'))).toHaveLength(cards.length - 4)
            // the spec's §5.4 row 4 goal (its longest sub-line), from the catalog's guide keys hand 1 uses, as coach.ts says
            // the page builds it
            const goal = screen.getByTestId('coach-goal')
            expect(within(goal).getByText(copy.guide.goal.lead.goal)).toHaveClass('board-goal__title')
            expect(within(goal).getByText(copy.guide.goal.lead.sub!)).toHaveClass('board-goal__sub')
            expect(within(goal).getByRole('button', { name: copy.guide.why.label })).toHaveClass('board-goal__why')
            // carol's partner is alice and bob sits on her left (turn order alice, bob, carol, dave), each with a hand-1 line
            const bubbles = screen.getAllByTestId('coach-bubble')
            expect(bubbles.map((bubble) => bubble.dataset.seat).sort()).toEqual(['alice', 'bob'])
            expect(bubbles.map((bubble) => bubble.querySelector('.board-lesson__line')?.textContent).sort()).toEqual([copy.guide.say.other.lead, copy.guide.say.illegal.followSuit].sort())
            expect(screen.getByTestId('guide-deck')).toHaveAttribute('data-count', '12')
            const exit = screen.getByTestId('coach-exit')
            expect(within(exit).getByRole('button', { name: copy.guide.exit.label })).toHaveAccessibleDescription(copy.guide.exit.home)
        } finally {
            setLang('en')
        }
    })

    test('coach=lesson: a press on a playable dimmed card is refused and slides back; a lifted one goes', async () => {
        const user = userEvent.setup()
        open('?seat=carol&at=play:bob:PIK-BABA&controls=0&skip=1&coach=lesson')
        const playable = (mark: string) => screen.getAllByTestId('hand-card').find((card) => card.hasAttribute(mark) && !card.hasAttribute('disabled'))!
        const dimmed = playable('data-dimmed')
        await user.click(dimmed)
        expect(dimmed).toHaveAttribute('data-slide', '1')
        expect(document.querySelector('[data-pending]')).toBeNull()
        const lifted = playable('data-lifted')
        await user.click(lifted)
        expect(lifted.querySelector('.board-card__pend')).toHaveAttribute('data-pending')
    })

    test('coach=lesson on my bid turn: the four suit buttons carry the ring, Pass doesn\'t', () => {
        open('?seat=carol&at=bid:bob:PASS&controls=0&skip=1&coach=lesson')
        const bid = screen.getByRole('group', { name: 'Your bid' })
        expect([...bid.querySelectorAll('[data-marked]')].map((button) => button.getAttribute('data-suit')).sort()).toEqual(['HERC', 'KARA', 'PIK', 'TREF'])
    })
})
