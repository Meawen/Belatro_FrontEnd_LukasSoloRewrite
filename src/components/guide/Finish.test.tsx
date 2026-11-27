import { describe, test, expect, vi, afterEach } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { MotionProvider } from '../../motion/MotionProvider'
import { en } from '../../i18n/catalog/en'
import { windowOf } from '../../guide/testing'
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
            // Stipe heads the right column there: over the heading the left column has no room for him at 667×323
            expect(actions.firstElementChild).toBe(screen.getByTestId('guide-coffee'))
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

    test.each([[360, 640], [375, 667], [390, 664]])(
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
            expect(deck.firstElementChild).toBe(screen.getByTestId('guide-coffee'))
            expect(within(deck).getByTestId('guide-score')).toBeInTheDocument()
            expect(deckGroup().querySelector('[data-trump-tag]')).not.toBeNull()
            expect(deckGroup()).toHaveAttribute('data-size', 'finish')
            expect(within(deck).getByTestId('guide-points')).toBeInTheDocument()
            expect(within(actions).getByText(en.guide.finish.tap)).toBeInTheDocument()
            for (const name of ACTIONS) expect(within(actions).getByRole('button', { name }), name).toBeInTheDocument()
        },
    )

    test('upright phones 740 tall and up keep the roomier one column', () => {
        for (const [width, height] of [[375, 812], [360, 740]]) {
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

    test.each([[1280, 720], [1440, 790], [800, 600], [1440, 819]])(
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
            expect(actions.firstElementChild).toBe(screen.getByTestId('guide-coffee'))
            expect(screen.getByTestId('guide-coffee').querySelector('.board-lesson__line')).toHaveClass('t-callout')
        },
    )

    test('the one column comes back where it fits (820 tall and up), and where two columns with the 44-px faces don\'t fit (under 800 wide)', () => {
        for (const [width, height] of [[1440, 820], [1440, 900], [799, 700]]) {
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
        // the numerals in the pixel face at callout size, the words in the system font
        expect([...points().querySelectorAll('.font-pix')].map((one) => one.textContent)).toEqual(['20', '2'])
        // at the face's own weight (fix round 1, I2): Jersey 10 has only a 400 face, so the line's semibold would be faked
        expect(points()).toHaveClass('font-semibold')
        points().querySelectorAll('.font-pix').forEach((one) => expect(one).toHaveClass('font-normal'))
        expect(points()).toHaveClass('t-callout')
        expect(points().querySelector('.font-pix')!.parentElement).toBe(points())
        fireEvent.click(within(deckGroup()).getByRole('button', { name: '9 Karo' }))
        expect(points()).toHaveTextContent(/^9 Karo: 14 in trump, 0 otherwise$/)
        // the card's own digit isn't a point: only the two numbers are pixel numerals
        expect([...points().querySelectorAll('.font-pix')].map((one) => one.textContent)).toEqual(['14', '0'])
        expect(within(deckGroup()).getAllByRole('button', { pressed: true })).toEqual([within(deckGroup()).getByRole('button', { name: '9 Karo' })])
        // the keyboard as before: Enter on a slot picks it
        within(deckGroup()).getByRole('button', { name: '10 Tref' }).focus()
        await user.keyboard('{Enter}')
        expect(points()).toHaveTextContent(/^10 Tref: 10 in trump, 10 otherwise$/)
        expect(within(deckGroup()).getByRole('button', { name: '10 Tref' })).toHaveAttribute('aria-pressed', 'true')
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
        // the page's live region says it (LearnPage); the bubble is for the eye
        expect(bubble).toHaveAttribute('aria-hidden', 'true')
        expect(bubble).toHaveClass('board-lesson__bubble')
        // his name in his team's colour (my team, A) over the line; the pixel tail at its bottom left, as at his seat
        expect(bubble.querySelector('.board-lesson__name')).toHaveTextContent(/^Stipe$/)
        expect(bubble.querySelector('.board-lesson__name')).toHaveClass('t-caption', 'text-team-a')
        expect(bubble.querySelector('.board-lesson__line')).toHaveTextContent(en.guide.finish.coffee)
        expect(bubble.querySelector('.board-lesson__line')).toHaveClass('t-footnote')
        expect(bubble.querySelector('.board-lesson__tail')).toHaveAttribute('data-side', 'bottom-left')
        expect(bubble).toHaveStyle({ maxWidth: '220px' })
        // right over the heading
        expect(bubble.nextElementSibling).toBe(within(finish()).getByRole('heading', { level: 1 }))
        expect(screen.getAllByTestId('guide-coffee')).toHaveLength(1)
    })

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
            screen.getByTestId('guide-coffee'),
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
