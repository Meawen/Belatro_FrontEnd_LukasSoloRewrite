import { describe, test, expect, vi, afterEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { MotionProvider } from '../../motion/MotionProvider'
import { en } from '../../i18n/catalog/en'
import { resizableWindow, windowOf } from '../../guide/testing'
import { ApiError } from '../../services/api'
import { authService } from '../../services/authService'
import { userService } from '../../services/userService'
import { Finish, type FinishProps } from './Finish'

// hand 2's start (spec §6): its request is botGame's own test's; here a stub
const bots = vi.hoisted(() => ({ startBotGame: vi.fn() }))
vi.mock('../../services/botGame', () => ({ startBotGame: bots.startBotGame }))

// The finish (redesign §5.9, Task 10b): the full deck with its points, the hand's score, Stipe back with the coffee,
// and the ways on, every one of them on screen at every size (editor review M1, M3, S1, C3, C4, C8)

const SUITS = ['HERC', 'KARA', 'PIK', 'TREF']
const RANKS = ['SEDMICA', 'OSMICA', 'DEVETKA', 'DESETKA', 'DECKO', 'BABA', 'KRALJ', 'AS']
const ALL = SUITS.flatMap((suit) => RANKS.map((rank) => `${suit}-${rank}`))

afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    bots.startBotGame.mockReset()
})

const props = (more: Partial<FinishProps> = {}): FinishProps => ({
    deck: ALL,
    trump: 'HERC',
    score: { us: 232, them: 0 },
    speaker: 'Stipe',
    signedOut: true,
    onAgain: vi.fn(),
    exit: { line: 'Back to the start page', onExit: vi.fn() },
    ...more,
})

function renderFinish(more: Partial<FinishProps> = {}) {
    return render(<MemoryRouter><MotionProvider><Finish {...props(more)} /></MotionProvider></MemoryRouter>)
}

const finish = () => screen.getByTestId('guide-finish')
const deckGroup = () => within(finish()).getByRole('group', { name: 'Deck 32 / 32' })
const points = () => screen.getByTestId('guide-points')
const column = (which: 'deck' | 'actions') => finish().querySelector<HTMLElement>(`[data-column="${which}"]`)!
// Stipe's seat at the finish: his bubble over his plate (11.7a, editor 13)
const stipe = () => screen.getByTestId('guide-stipe')
// a short phone's first row: Stipe beside the heading and the score (11.7a, editor 10)
const header = () => finish().querySelector<HTMLElement>('[data-header]')!
const ACTIONS = ['Play hand 2', 'Replay Bela school', 'Exit']

describe('the finish on every screen (M1, S1)', () => {
    test.each([[812, 375], [667, 323], [844, 340], [851, 329], [915, 332]])(
        'a short landscape window, %i×%i: two columns, the deck on the left, the lines and every action on the right',
        (width, height) => {
            windowOf(width, height)
            renderFinish()
            expect(finish()).toHaveAttribute('data-layout', 'split')
            // about 760 wide, two columns side by side
            expect(finish()).toHaveClass('max-w-[760px]')
            expect(finish().querySelector('[data-columns]')).toHaveClass('grid', 'grid-cols-[auto_minmax(0,1fr)]')
            const deck = column('deck')
            const actions = column('actions')
            expect(within(deck).getByRole('heading', { level: 1, name: en.guide.finish.title })).toBeInTheDocument()
            expect(within(deck).getByTestId('guide-score')).toBeInTheDocument()
            expect(within(deck).getByRole('group', { name: 'Deck 32 / 32' })).toBeInTheDocument()
            expect(within(deck).getByTestId('guide-points')).toBeInTheDocument()
            // the right column: the lines, then the ways on, centred on the deck
            expect(actions).toHaveClass('self-center')
            expect(within(actions).getByText(en.guide.finish.tap)).toBeInTheDocument()
            expect(within(actions).getByText(en.guide.finish.guest)).toBeInTheDocument()
            for (const name of ACTIONS) expect(within(actions).getByRole('button', { name }), name).toBeInTheDocument()
            for (const name of ACTIONS) expect(within(deck).queryByRole('button', { name }), name).toBeNull()
            // the deck isn't shrunk to fit: the 30-px faces
            expect(deckGroup()).toHaveAttribute('data-size', 'finish')
            // Stipe, his bubble over his plate, heads the right column there: over the heading the left column has no room
            // for him at 667×323
            expect(actions.firstElementChild).toBe(stipe())
            // with his plate under it, his line stays on one row (280 at most, the right column holds it), and the ways on
            // closer (4 px), so the right column still fits 667×323 (11.7a)
            expect(screen.getByTestId('guide-coffee')).toHaveStyle({ maxWidth: '280px' })
            expect(actions).toHaveClass('gap-1')
        },
    )

    test('an upright phone, 375×812: one column, the 30-px faces, the panel as wide as the window allows', () => {
        windowOf(375, 812)
        renderFinish()
        expect(finish()).toHaveAttribute('data-layout', 'narrow')
        expect(finish()).toHaveClass('max-w-md', 'p-4')
        expect(finish().querySelector('[data-columns]')).toHaveClass('flex', 'flex-col')
        expect(deckGroup()).toHaveAttribute('data-size', 'finish')
        // the deck first, then the lines and the ways on, in reading order
        expect(column('deck').compareDocumentPosition(column('actions')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        for (const name of ACTIONS) expect(within(column('actions')).getByRole('button', { name }), name).toBeInTheDocument()
    })

    test.each([[360, 640], [375, 667], [390, 664], [360, 740], [375, 769]])(
        'a short upright phone, %i×%i (fix round 1, I1): the one column, tighter, every row kept, the deck not shrunk',
        (width, height) => {
            windowOf(width, height)
            renderFinish()
            expect(finish()).toHaveAttribute('data-layout', 'narrowShort')
            expect(finish()).toHaveClass('max-w-md', 'px-4', 'py-3')
            expect(finish().querySelector('[data-columns]')).toHaveClass('flex', 'flex-col', 'gap-2')
            const deck = column('deck')
            const actions = column('actions')
            expect(deck).toHaveClass('gap-1.5')
            expect(actions).toHaveClass('gap-2')
            // the heading a size down, as in two columns; Stipe, the score, the tag, the 30-px faces and the readout all stay
            expect(within(deck).getByRole('heading', { level: 1, name: en.guide.finish.title })).toHaveClass('t-title')
            // Stipe beside the heading and the score, so his plate costs no row of its own (11.7a)
            expect(deck.firstElementChild).toBe(header())
            expect(within(deck).getByTestId('guide-score')).toBeInTheDocument()
            expect(deckGroup().querySelector('[data-trump-tag]')).not.toBeNull()
            expect(deckGroup()).toHaveAttribute('data-size', 'finish')
            expect(within(deck).getByTestId('guide-points')).toBeInTheDocument()
            expect(within(actions).getByText(en.guide.finish.tap)).toBeInTheDocument()
            for (const name of ACTIONS) expect(within(actions).getByRole('button', { name }), name).toBeInTheDocument()
        },
    )

    test.each([[375, 553], [360, 639], [414, 600]])(
        'a phone under 640 tall, %i×%i (editor 10, Ruling 69): Stipe beside the heading and the slots a step smaller, so Exit stays on screen',
        (width, height) => {
            windowOf(width, height)
            renderFinish()
            expect(finish()).toHaveAttribute('data-layout', 'narrowLow')
            // a little closer than the short phone's (10 px above and under, 6 between the lines and the ways on), so Exit
            // and where it goes stay whole on screen
            expect(finish()).toHaveClass('max-w-md', 'px-4', 'py-2.5')
            const deck = column('deck')
            const actions = column('actions')
            expect(actions).toHaveClass('gap-1.5')
            // one row: Stipe (his bubble over his plate) at its start, then the heading over the score, centred on him
            expect(deck.firstElementChild).toBe(header())
            expect(header()).toHaveClass('flex', 'items-center')
            expect([...header().children].map((one) => one.getAttribute('data-testid') ?? one.tagName)).toEqual(['guide-stipe', 'DIV'])
            const titles = header().lastElementChild!
            expect([...titles.children]).toEqual([within(deck).getByRole('heading', { level: 1, name: en.guide.finish.title }), screen.getByTestId('guide-score')])
            expect(within(deck).getByRole('heading', { level: 1 })).toHaveClass('t-title')
            // the slots one step down: the faces 26 wide (from 30); every row, the tag and the readout stay
            expect(deckGroup()).toHaveAttribute('data-size', 'finishSmall')
            expect(deckGroup().querySelector<HTMLElement>('[data-fill] .ui-card')!.style.width).toBe('26px')
            expect(deckGroup().querySelector('[data-trump-tag]')).not.toBeNull()
            expect(within(deck).getByTestId('guide-points')).toBeInTheDocument()
            // no line is merged or dropped (the copy is the owner's): the tap line, the guest line and every way on
            expect(within(actions).getByText(en.guide.finish.tap)).toBeInTheDocument()
            expect(within(actions).getByText(en.guide.finish.guest)).toBeInTheDocument()
            for (const name of ACTIONS) expect(within(actions).getByRole('button', { name }), name).toBeInTheDocument()
        },
    )

    test('upright phones 770 tall and up keep the roomier one column', () => {
        for (const [width, height] of [[375, 812], [360, 770]]) {
            windowOf(width, height)
            const { unmount } = renderFinish()
            expect(finish(), `${width}×${height}`).toHaveAttribute('data-layout', 'narrow')
            expect(finish().querySelector('[data-columns]'), `${width}×${height}`).toHaveClass('gap-4')
            expect(within(finish()).getByRole('heading', { level: 1 }), `${width}×${height}`).toHaveClass('t-display')
            unmount()
            vi.unstubAllGlobals()
        }
    })

    test('off a phone, 1440×900: one column, the 44-px faces (S1)', () => {
        windowOf(1440, 900)
        renderFinish()
        expect(finish()).toHaveAttribute('data-layout', 'wide')
        expect(finish()).toHaveClass('max-w-md', 'p-6')
        expect(finish().querySelector('[data-columns]')).toHaveClass('flex', 'flex-col')
        expect(deckGroup()).toHaveAttribute('data-size', 'finishLarge')
        expect(deckGroup().querySelector<HTMLElement>('[data-fill] .ui-card')!.style.width).toBe('44px')
    })

    test('a window 479 wide keeps the 30-px faces; 480 and up has room for the 44-px row with its icons', () => {
        windowOf(479, 900)
        const { unmount } = renderFinish()
        expect(deckGroup()).toHaveAttribute('data-size', 'finish')
        unmount()
        windowOf(480, 900)
        renderFinish()
        expect(deckGroup()).toHaveAttribute('data-size', 'finishLarge')
    })

    test.each([[1280, 720], [1440, 790], [800, 600], [1440, 819], [1440, 851]])(
        'a desktop window too short for the one column (R61), %i×%i: two columns, the 44-px faces on the left, every action on the right',
        (width, height) => {
            windowOf(width, height)
            renderFinish()
            expect(finish()).toHaveAttribute('data-layout', 'splitWide')
            expect(finish()).toHaveClass('max-w-[860px]', 'p-6')
            expect(finish().querySelector('[data-columns]')).toHaveClass('grid', 'grid-cols-[auto_minmax(0,1fr)]')
            const deck = column('deck')
            const actions = column('actions')
            // the deck as off a phone: the display heading and the 44-px faces, not shrunk to fit
            expect(within(deck).getByRole('heading', { level: 1, name: en.guide.finish.title })).toHaveClass('t-display')
            expect(within(deck).getByTestId('guide-score')).toBeInTheDocument()
            expect(deckGroup()).toHaveAttribute('data-size', 'finishLarge')
            expect(within(deck).getByTestId('guide-points')).toBeInTheDocument()
            expect(actions).toHaveClass('self-center')
            for (const name of ACTIONS) expect(within(actions).getByRole('button', { name }), name).toBeInTheDocument()
            for (const name of ACTIONS) expect(within(deck).queryByRole('button', { name }), name).toBeNull()
            // Stipe heads the right column, in the desktop's callout type
            expect(actions.firstElementChild).toBe(stipe())
            expect(screen.getByTestId('guide-coffee').querySelector('.board-lesson__line')).toHaveClass('t-callout')
        },
    )

    test('the one column comes back where it fits (852 tall and up), and where two columns with the 44-px faces don\'t fit (under 800 wide)', () => {
        for (const [width, height] of [[1440, 852], [1440, 900], [799, 700]]) {
            windowOf(width, height)
            const { unmount } = renderFinish()
            expect(finish(), `${width}×${height}`).toHaveAttribute('data-layout', 'wide')
            expect(finish().querySelector('[data-columns]'), `${width}×${height}`).toHaveClass('flex', 'flex-col')
            unmount()
            vi.unstubAllGlobals()
        }
    })
})

describe('the finish teaches the points (M3, C4)', () => {
    test('it arrives with the trump Decko picked and its points shown; tapping another card changes them', async () => {
        const user = userEvent.setup()
        renderFinish()
        const jack = within(deckGroup()).getByRole('button', { name: 'Decko Herc' })
        expect(jack).toHaveAttribute('aria-pressed', 'true')
        expect(points()).toHaveTextContent(/^Decko Herc: 20 in trump, 2 otherwise$/)
        expect(points()).toHaveAttribute('aria-live', 'polite')
        // the numerals in the pixel face, the words in the system font
        expect([...points().querySelectorAll('[data-numeral]')].map((one) => one.textContent)).toEqual(['20', '2'])
        // the line's semibold is the words'; the numerals take the pixel face's own weight (Jersey 10 has only a 400 face)
        expect(points()).toHaveClass('font-semibold')
        expect(points()).toHaveClass('t-callout')
        expect(points().querySelector('[data-numeral]')!.parentElement).toBe(points())
        fireEvent.click(within(deckGroup()).getByRole('button', { name: '9 Karo' }))
        expect(points()).toHaveTextContent(/^9 Karo: 14 in trump, 0 otherwise$/)
        // the card's own digit isn't a point: only the two numbers are pixel numerals
        expect([...points().querySelectorAll('[data-numeral]')].map((one) => one.textContent)).toEqual(['14', '0'])
        expect(within(deckGroup()).getAllByRole('button', { pressed: true })).toEqual([within(deckGroup()).getByRole('button', { name: '9 Karo' })])
        // the keyboard as before: Enter on a slot picks it
        within(deckGroup()).getByRole('button', { name: '10 Tref' }).focus()
        await user.keyboard('{Enter}')
        expect(points()).toHaveTextContent(/^10 Tref: 10 in trump, 10 otherwise$/)
        expect(within(deckGroup()).getByRole('button', { name: '10 Tref' })).toHaveAttribute('aria-pressed', 'true')
    })

    test.each([[375, 812], [375, 553], [812, 375]])(
        'the numerals land with weight (editor 12, R77): on a phone, %i×%i, the 20-px pixel numerals, on the words\' baseline',
        (width, height) => {
            windowOf(width, height)
            renderFinish()
            const numerals = [...points().querySelectorAll<HTMLElement>('[data-numeral]')]
            expect(numerals.map((one) => one.textContent)).toEqual(['20', '2'])
            // t-score-sm: Jersey 10 at 1.25rem (20 px), line-height 1, so the line keeps its height; on the words' baseline
            numerals.forEach((one) => expect(one).toHaveClass('t-score-sm', 'align-baseline'))
            numerals.forEach((one) => expect(one).not.toHaveClass('t-score'))
        },
    )

    test.each([[1440, 900], [1280, 720]])('the numerals land with weight on desktop, %i×%i (R77): t-score, the 24-px numerals of the score above', (width, height) => {
        windowOf(width, height)
        renderFinish()
        const numerals = [...points().querySelectorAll<HTMLElement>('[data-numeral]')]
        expect(numerals.map((one) => one.textContent)).toEqual(['20', '2'])
        numerals.forEach((one) => expect(one).toHaveClass('t-score', 'align-baseline'))
        // the score above wears the same class
        expect(screen.getByTestId('guide-score').querySelector('.t-score')).not.toBeNull()
    })

    test('with no trump, nothing is picked and the line keeps its height empty', () => {
        renderFinish({ trump: null })
        expect(within(deckGroup()).queryAllByRole('button', { pressed: true })).toHaveLength(0)
        expect(points().textContent).toBe('')
    })

    test('an invitation to tap replaces the statement line', () => {
        renderFinish()
        expect(within(finish()).getByText(en.guide.finish.tap)).toHaveClass('t-callout')
        expect(within(finish()).queryByText('All 32 cards of one hand are in your deck.')).toBeNull()
    })

    test('each suit row has its icon; the trump row has the trump tag', () => {
        renderFinish({ trump: 'HERC' })
        expect(deckGroup().querySelectorAll('[data-row] > [data-label] img')).toHaveLength(4)
        const tag = deckGroup().querySelector<HTMLElement>('[data-trump-tag]')!
        expect(tag).toHaveTextContent(new RegExp(`^${en.guide.finish.trump}$`))
        expect(tag.nextElementSibling).toHaveAttribute('data-row', 'HERC')
    })
})

describe('the finish closes the story (C3, C8)', () => {
    test('under the heading, the hand\'s score in pixel numerals: Mi, then Vi', () => {
        renderFinish({ score: { us: 232, them: 0 } })
        const heading = within(finish()).getByRole('heading', { level: 1, name: en.guide.finish.title })
        const score = screen.getByTestId('guide-score')
        expect(heading.nextElementSibling).toBe(score)
        expect(score).toHaveTextContent(/^Mi232·Vi0$/)
        expect([...score.querySelectorAll('.t-score')].map((one) => one.textContent)).toEqual(['232', '0'])
        // whatever the recording ended on, not a fixed 232
        renderFinish({ score: { us: 162, them: 70 } })
        expect(screen.getAllByTestId('guide-score')[1]).toHaveTextContent(/^Mi162·Vi70$/)
    })

    test('Stipe comes back with the coffee: one bubble in the lesson\'s form, over the heading, for the eye only', () => {
        windowOf(375, 812)
        renderFinish()
        const bubble = screen.getByTestId('guide-coffee')
        // the page's live region says it (LearnPage); his seat, the bubble and its plate, is for the eye
        expect(stipe()).toHaveAttribute('aria-hidden', 'true')
        expect(bubble).toHaveClass('board-lesson__bubble')
        // his name in his team's colour (my team, A) over the line; the pixel tail at its bottom left, as at his seat
        expect(bubble.querySelector('.board-lesson__name')).toHaveTextContent(/^Stipe$/)
        expect(bubble.querySelector('.board-lesson__name')).toHaveClass('t-caption', 'text-team-a')
        expect(bubble.querySelector('.board-lesson__line')).toHaveTextContent(en.guide.finish.coffee)
        expect(bubble.querySelector('.board-lesson__line')).toHaveClass('t-footnote')
        expect(bubble.querySelector('.board-lesson__tail')).toHaveAttribute('data-side', 'bottom-left')
        expect(bubble).toHaveStyle({ maxWidth: '220px' })
        // his seat right over the heading
        expect(stipe().nextElementSibling).toBe(within(finish()).getByRole('heading', { level: 1 }))
        expect(screen.getAllByTestId('guide-coffee')).toHaveLength(1)
    })

    test.each([[375, 812], [375, 553], [360, 640], [812, 375], [667, 323], [1440, 900], [1280, 720]])(
        'Stipe speaks from a seat (editor 13), %i×%i: his plate under the bubble, at the start of its column, the tail pointing down at it',
        (width, height) => {
            windowOf(width, height)
            renderFinish()
            const bubble = screen.getByTestId('guide-coffee')
            const plate = screen.getByTestId('guide-stipe-plate')
            // the bubble, then his plate under it, both at the seat's start: in one column the panel's padding
            expect([...stipe().children]).toEqual([bubble, plate])
            expect(stipe()).toHaveClass('flex', 'flex-col', 'items-start', 'self-start')
            // the tail at the bubble's bottom, over the plate's start, pointing down at it
            expect(bubble.querySelector('.board-lesson__tail')).toHaveAttribute('data-side', 'bottom-left')
            // the plate the start card's cast wears: ink, notched, his team's square (mine, A) before his name; no D here
            expect(plate).toHaveClass('board-seat__name', 'notch', 't-footnote', 'font-semibold')
            expect(plate.querySelector('.board-seat__team')).toHaveClass('bg-team-a')
            expect(plate.querySelector('.board-seat__label')).toHaveTextContent(/^Stipe$/)
            expect(plate.querySelector('[data-dealer]')).toBeNull()
            // not the board's own plate (Seats, G6): no seat test id, no speaking ring
            expect(plate.closest('[data-testid^="seat-"]')).toBeNull()
            expect(screen.getAllByTestId('guide-stipe-plate')).toHaveLength(1)
        },
    )

    test('off a phone the bubble takes the callout type, 280 wide at most, as the board\'s on desktop', () => {
        windowOf(1440, 900)
        renderFinish()
        const bubble = screen.getByTestId('guide-coffee')
        expect(bubble.querySelector('.board-lesson__line')).toHaveClass('t-callout')
        expect(bubble).toHaveStyle({ maxWidth: '280px' })
    })
})

describe('the finish when hand 2 is refused (R63)', () => {
    test('ALREADY_IN_GAME at 667×323: the alert and its way back come right after Stipe and the two lines, ahead of hand 2, Replay and Exit', async () => {
        windowOf(667, 323)
        // signed out: a guest first, then the refusal, as on /learn (the longest right column: the guest line shows)
        vi.spyOn(authService, 'isAuthenticated').mockReturnValue(false)
        vi.spyOn(authService, 'startGuest').mockResolvedValue({ token: 'g-tok', user: { id: 'g1', username: 'gost_4821', guest: true } } as Awaited<ReturnType<typeof authService.startGuest>>)
        bots.startBotGame.mockRejectedValueOnce(new ApiError({ status: 409, message: 'You already have a game in progress', code: 'ALREADY_IN_GAME' }))
        vi.spyOn(userService, 'getActiveGame').mockResolvedValue('g-old')
        renderFinish()
        fireEvent.click(screen.getByRole('button', { name: 'Play hand 2' }))
        const back = await screen.findByRole('button', { name: 'Return to your game' })
        expect(finish()).toHaveAttribute('data-layout', 'split')
        const actions = column('actions')
        const alert = within(actions).getByRole('alert')
        expect(alert).toHaveTextContent('You already have a game in progress. Go back to it first.')
        // top to bottom: Stipe, the tap line, the guest line, the alert, its way back; then the rest, which may scroll.
        // Taller than the deck's column, the right one starts at the panel's top, so its way back stays on screen
        expect([...actions.children]).toEqual([
            stipe(),
            within(actions).getByText(en.guide.finish.tap),
            within(actions).getByText(en.guide.finish.guest),
            alert,
            back,
            screen.getByRole('button', { name: 'Play hand 2' }),
            screen.getByRole('button', { name: 'Replay Bela school' }),
            screen.getByRole('button', { name: 'Exit' }).parentElement,
        ])
        expect(back).toHaveClass('ui-btn--primary')
    })
})

describe('final review A1: a phone turned at the finish keeps the heading\'s focus (§6)', () => {
    const heading = () => within(finish()).getByRole('heading', { level: 1, name: en.guide.finish.title })

    test.each([[360, 640, 'narrowShort'], [375, 553, 'narrowLow']] as const)(
        '%i×%i (Stipe beside the heading) turned sideways (two columns, the heading under no row) and back: the heading has focus each time',
        async (width, height, upright) => {
            const turn = resizableWindow(width, height)
            renderFinish()
            expect(finish()).toHaveAttribute('data-layout', upright)
            await waitFor(() => expect(heading()).toHaveFocus())
            act(() => turn(height, width))
            expect(finish()).toHaveAttribute('data-layout', 'split')
            expect(heading()).toHaveFocus()
            act(() => turn(width, height))
            expect(finish()).toHaveAttribute('data-layout', upright)
            expect(heading()).toHaveFocus()
        },
    )

    test('focus elsewhere stays where it is: a card picked with the keyboard keeps it through the turn', async () => {
        const turn = resizableWindow(360, 640)
        renderFinish()
        await waitFor(() => expect(heading()).toHaveFocus())
        const slot = within(deckGroup()).getByRole('button', { name: '10 Tref' })
        act(() => slot.focus())
        act(() => turn(640, 360))
        expect(slot).toHaveFocus()
    })
})

describe('final review M4: the finish\'s deck is one tab stop on the way to its actions', () => {
    test('Tab from the grid reaches "Play hand 2" in one step, and the arrows move between the slots', async () => {
        const user = userEvent.setup()
        windowOf(375, 812)
        renderFinish()
        // into the grid: the picked trump Decko is its tab stop
        within(finish()).getByRole('heading', { level: 1 }).focus()
        await user.tab()
        expect(within(deckGroup()).getByRole('button', { name: 'Decko Herc' })).toHaveFocus()
        await user.keyboard('{ArrowRight}')
        expect(within(deckGroup()).getByRole('button', { name: 'Baba Herc' })).toHaveFocus()
        await user.tab()
        expect(screen.getByRole('button', { name: 'Play hand 2' })).toHaveFocus()
        // and back: one Shift+Tab, to the slot last left
        await user.tab({ shift: true })
        expect(within(deckGroup()).getByRole('button', { name: 'Baba Herc' })).toHaveFocus()
    })
})

