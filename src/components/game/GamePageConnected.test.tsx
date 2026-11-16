import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { useState } from 'react'
import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, Route, Routes, useLocation, useNavigationType } from 'react-router-dom'
import GamePageConnected from './GamePageConnected'
import { useGameViews, type GameViews } from '../../hooks/useGameViews'
import type { BoardState } from '../board/model/accept'
import type { PrivateGameView, PublicGameView } from '../../types/game'
import { captureConsole } from '../../test/captureConsole'
import { setLang } from '../../i18n/lang'

// carol, a member unless a test makes her a guest
const auth = vi.hoisted(() => ({ isGuest: false }))
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u3', username: 'carol' }, isGuest: auth.isGuest }) }))
vi.mock('../../hooks/useGameViews', () => ({ useGameViews: vi.fn() }))
// The banner reads the real socket store; here it is a marker that shows where the page mounts it
vi.mock('./ReconnectBanner', () => ({ ReconnectBanner: () => <p>Reconnect banner slot</p> }))
// useRematch holds its own socket channel; here it is a stub the tests read back
const rematchMock = vi.hoisted(() => ({
    useRematch: vi.fn(),
    state: { votes: 0, voted: false, cancelledBy: null, expired: false, refused: null, playAgain: vi.fn(), leave: vi.fn() },
}))
vi.mock('../../hooks/useRematch', () => ({ useRematch: rematchMock.useRematch }))
// the guest's sign-up button reads signup-status (Ruling 6/47); its request is betaService.test's
const beta = vi.hoisted(() => ({ signupStatus: vi.fn() }))
vi.mock('../../services/betaService', () => ({ betaService: beta }))
// useMatchHands asks the REST API for the stored moves; here nothing is stored yet
vi.mock('../../hooks/useMatchHands', () => ({ useMatchHands: () => ({ hands: null, ended: null, loading: false, error: null, refresh: vi.fn() }) }))
const art = vi.hoisted(() => ({ preloadCardArt: vi.fn(() => Promise.resolve()) }))
vi.mock('../../services/cardArt', async (importOriginal) => ({ ...(await importOriginal<object>()), preloadCardArt: art.preloadCardArt }))

const actions = { bidTrump: vi.fn(), passBid: vi.fn(), play: vi.fn(), challenge: vi.fn() }
const seating = ['alice', 'bob', 'carol', 'dave'].map((id) => ({ id, cardsLeft: 6 }))
const publicView = {
    gameId: 'g1', gameState: 'BIDDING', bids: [],
    currentTrick: { leadPlayerId: '_NO_LEAD_', trump: null, plays: {} },
    teamAScore: 0, teamBScore: 0, teamA: [], teamB: [], challengeUsedByPlayer: {}, winnerTeamId: null,
    tieBreaker: false, seatingOrder: seating, declarations: {}, belaDeclaredByPlayer: {}, challengeWindowExpiresAt: null,
} as unknown as PublicGameView

/** What useGameViews returns for these views: the accepted state the board renders, and its two parts. */
function views(pub: PublicGameView | null, priv: PrivateGameView | null = null, more: Partial<GameViews> = {}): GameViews {
    const view: BoardState | null = pub ? { publicView: pub, privateView: priv, receivedAt: 1, skew: 0, source: 'live' } : null
    return {
        view, snapshot: false, publicView: pub, privateView: priv,
        isConnected: true, connectionError: null, error: null, notAvailable: false, actions, ...more,
    }
}

/** Where a way out of the game led. */
function Where() {
    return <p>at {useLocation().pathname}</p>
}

function renderPage() {
    render(
        <MemoryRouter initialEntries={['/game/g1']}>
            <Routes>
                <Route path="/game/:gameId" element={<GamePageConnected />} />
                <Route path="*" element={<Where />} />
            </Routes>
        </MemoryRouter>,
    )
}

/** Like the real hook: the view lives in state, and a new game id does not reset it. */
function useGameStateKeptAcrossIds(gameId: string): GameViews {
    const [view] = useState<PublicGameView>(() => ({
        ...publicView,
        gameId,
        gameState: gameId === 'g1' ? 'COMPLETED' : 'BIDDING',
    }))
    return views(view)
}

/** Stands in for PlayPage (Phase 7): shows the notice the table passed along, and how it got here. */
function PlayPageStub() {
    const location = useLocation()
    const navigationType = useNavigationType()
    return <p data-testid="play-notice" data-navigation={navigationType}>{(location.state as { notice?: string } | null)?.notice}</p>
}

// the whole board renders in every test: slower than a 5-s default on a busy machine
vi.setConfig({ testTimeout: 20_000 })

beforeEach(() => {
    vi.clearAllMocks()
    auth.isGuest = false
    rematchMock.useRematch.mockReturnValue(rematchMock.state)
    beta.signupStatus.mockResolvedValue({ open: true })
    // jsdom draws nothing: no 2D context for the arena's canvas
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})
afterEach(() => {
    vi.restoreAllMocks()
})

describe('GamePageConnected', () => {
    test('waits for the connection and the first snapshot', () => {
        vi.mocked(useGameViews).mockReturnValue(views(null, null, { isConnected: false }))
        renderPage()
        expect(screen.getByText('Shuffling…')).toBeInTheDocument()
        expect(vi.mocked(useGameViews).mock.calls[0][0]).toBe('g1')
    })

    test('every state of the page has one h1, "Game": connecting, the table, not yours, a crash (spec §3.9)', () => {
        const h1s = () => screen.getAllByRole('heading', { level: 1 }).map((heading) => heading.textContent)
        for (const state of [views(null, null, { isConnected: false }), views(publicView), views(null, null, { notAvailable: true })]) {
            vi.mocked(useGameViews).mockReturnValue(state)
            renderPage()
            expect(h1s()).toEqual(['Game'])
            cleanup()
        }
        captureConsole()
        try {
            vi.mocked(useGameViews).mockImplementation(() => { throw new Error('unexpected view shape') })
            renderPage()
            expect(screen.getByRole('heading', { name: 'Something went wrong' })).toBeInTheDocument()
            expect(h1s()).toEqual(['Game'])
        } finally {
            vi.restoreAllMocks()
        }
    })

    test('renders the table for the signed-in player', () => {
        vi.mocked(useGameViews).mockReturnValue(views(publicView))
        renderPage()
        expect(screen.getByTestId('game-phase')).toHaveTextContent('Bidding')
        expect(screen.getAllByTestId(/^seat-/)[0]).toHaveAttribute('data-testid', 'seat-carol')
        expect(art.preloadCardArt).toHaveBeenCalled()
    })

    test("the table's bid buttons call the game's own actions", async () => {
        const user = userEvent.setup()
        vi.mocked(useGameViews).mockReturnValue(views(publicView, { publicPart: publicView, hand: [], yourTurn: true, challengeUsed: false }))
        renderPage()
        await user.click(screen.getByRole('button', { name: 'Pass' }))
        expect(actions.passBid).toHaveBeenCalledTimes(1)
        // the stub says the pass didn't go out (it returns nothing), so the panel stays free for the next bid
        await user.click(screen.getByRole('button', { name: 'Call Karo' }))
        expect(actions.bidTrump).toHaveBeenCalledTimes(1)
        expect(actions.bidTrump).toHaveBeenCalledWith('KARA')
        expect(actions.play).not.toHaveBeenCalled()
        expect(actions.challenge).not.toHaveBeenCalled()
    })

    test("moving to another game id shows that game, never the previous game's view", async () => {
        const user = userEvent.setup()
        vi.mocked(useGameViews).mockImplementation(useGameStateKeptAcrossIds)
        render(
            <MemoryRouter initialEntries={['/game/g1']}>
                <Routes>
                    <Route path="/game/:gameId" element={<><GamePageConnected /><Link to="/game/g2">Next game</Link></>} />
                </Routes>
            </MemoryRouter>,
        )
        expect(screen.getByTestId('game-phase')).toHaveTextContent('Game over')
        await user.click(screen.getByRole('link', { name: 'Next game' }))
        expect(screen.getByTestId('game-phase')).toHaveTextContent('Bidding')
        expect(vi.mocked(useGameViews).mock.lastCall?.[0]).toBe('g2')
    })

    test('the reconnect banner sits on the loading screen and above the table (R-30)', () => {
        vi.mocked(useGameViews).mockReturnValue(views(null, null, { isConnected: false }))
        renderPage()
        expect(screen.getByText('Reconnect banner slot')).toBeInTheDocument()
        cleanup()
        vi.mocked(useGameViews).mockReturnValue(views(publicView))
        renderPage()
        expect(screen.getByText('Reconnect banner slot')).toBeInTheDocument()
        expect(screen.getByTestId('game-phase')).toBeInTheDocument()
    })

    test("a game that isn't yours or has ended: the message and a way back, no spinner (R-35)", async () => {
        const user = userEvent.setup()
        vi.mocked(useGameViews).mockReturnValue(views(null, null, { notAvailable: true }))
        render(
            <MemoryRouter initialEntries={['/game/g1']}>
                <Routes>
                    <Route path="/game/:gameId" element={<GamePageConnected />} />
                    <Route path="/dashboard" element={<p>Dashboard page</p>} />
                </Routes>
            </MemoryRouter>,
        )
        expect(screen.getByText("This game isn't yours or has ended")).toBeInTheDocument()
        expect(screen.queryByText('Shuffling…')).not.toBeInTheDocument()
        await user.click(screen.getByRole('button', { name: 'Back to home' }))
        expect(screen.getByText('Dashboard page')).toBeInTheDocument()
    })

    test('a crash in the table shows the error screen and leaves the app shell standing (R-29)', () => {
        captureConsole()
        try {
            vi.mocked(useGameViews).mockImplementation(() => { throw new Error('unexpected view shape') })
            render(
                <MemoryRouter initialEntries={['/game/g1']}>
                    <nav>App shell</nav>
                    <Routes><Route path="/game/:gameId" element={<GamePageConnected />} /></Routes>
                </MemoryRouter>,
            )
            expect(screen.getByRole('heading', { name: 'Something went wrong' })).toBeInTheDocument()
            expect(screen.getByRole('button', { name: 'Back to home' })).toBeInTheDocument()
            expect(screen.getByText('App shell')).toBeInTheDocument()
        } finally {
            vi.restoreAllMocks()
        }
    })

    test('a declined ranked match goes back to /play with the notice, replacing the game page (R-25)', () => {
        vi.mocked(useGameViews).mockReturnValue(views({ ...publicView, gameState: 'CANCELLED', endReason: 'DECLINED', forfeitTeamId: null }))
        render(
            <MemoryRouter initialEntries={['/game/g1']}>
                <Routes>
                    <Route path="/game/:gameId" element={<GamePageConnected />} />
                    <Route path="/play" element={<PlayPageStub />} />
                </Routes>
            </MemoryRouter>,
        )
        const play = screen.getByTestId('play-notice')
        expect(play).toHaveTextContent("A player declined — you're back in the queue")
        expect(play).toHaveAttribute('data-navigation', 'REPLACE')
    })

    test('the game page in Croatian: the first frame, not yours, the h1, a declined match\'s notice', () => {
        setLang('hr')
        try {
            // connecting, and connected while the first state comes: the same first frame (spec §1.4 Loading)
            for (const isConnected of [false, true]) {
                vi.mocked(useGameViews).mockReturnValue(views(null, null, { isConnected }))
                renderPage()
                expect(screen.getByText('Mešamo karte…')).toBeInTheDocument()
                expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Partija')
                cleanup()
            }
            vi.mocked(useGameViews).mockReturnValue(views(null, null, { notAvailable: true }))
            renderPage()
            expect(screen.getByText('Ova partija nije tvoja ili je već gotova')).toBeInTheDocument()
            expect(screen.getByRole('button', { name: 'Vrati se Doma' })).toBeInTheDocument()
            expect(screen.queryByText('Mešamo karte…')).not.toBeInTheDocument()
            cleanup()
            vi.mocked(useGameViews).mockReturnValue(views({ ...publicView, gameState: 'CANCELLED', endReason: 'DECLINED', forfeitTeamId: null }))
            render(
                <MemoryRouter initialEntries={['/game/g1']}>
                    <Routes>
                        <Route path="/game/:gameId" element={<GamePageConnected />} />
                        <Route path="/play" element={<PlayPageStub />} />
                    </Routes>
                </MemoryRouter>,
            )
            expect(screen.getByTestId('play-notice')).toHaveTextContent('Igrač je odbio partiju — opet ti tražimo pajdaše')
        } finally {
            setLang('en')
        }
    })

    test('a ranked forfeit keeps its table: only a declined match goes back to /play', () => {
        vi.mocked(useGameViews).mockReturnValue(views({ ...publicView, gameState: 'CANCELLED', endReason: 'FORFEIT', forfeitTeamId: 'B' }))
        render(
            <MemoryRouter initialEntries={['/game/g1']}>
                <Routes>
                    <Route path="/game/:gameId" element={<GamePageConnected />} />
                    <Route path="/play" element={<PlayPageStub />} />
                </Routes>
            </MemoryRouter>,
        )
        expect(screen.getByRole('heading', { name: 'Game over' })).toBeInTheDocument()
        expect(screen.getByTestId('end-reason')).toHaveTextContent('Team B forfeited — Team A wins')
        expect(screen.queryByTestId('play-notice')).not.toBeInTheDocument()
    })

    test('the game-over screen gets the rematch, offered only once the game is over (R-45)', async () => {
        const user = userEvent.setup()
        vi.mocked(useGameViews).mockReturnValue(views(publicView))
        renderPage()
        expect(rematchMock.useRematch).toHaveBeenLastCalledWith('g1', false)
        cleanup()
        vi.mocked(useGameViews).mockReturnValue(views({ ...publicView, gameState: 'COMPLETED', winnerTeamId: 'A' }))
        renderPage()
        expect(rematchMock.useRematch).toHaveBeenLastCalledWith('g1', true)
        await user.click(screen.getByRole('button', { name: 'Play again' }))
        expect(rematchMock.state.playAgain).toHaveBeenCalledTimes(1)
    })

    test("a guest's game-over sheet has no Match details (spec §3.3)", () => {
        vi.mocked(useGameViews).mockReturnValue(views({ ...publicView, gameState: 'COMPLETED', winnerTeamId: 'A' }))
        auth.isGuest = true
        renderPage()
        expect(screen.getByRole('button', { name: 'Play again' })).toBeInTheDocument()
        expect(screen.queryByRole('link', { name: 'Match details' })).not.toBeInTheDocument()
        cleanup()
        auth.isGuest = false
        renderPage()
        expect(screen.getByRole('link', { name: 'Match details' })).toHaveAttribute('href', '/matches/g1')
    })
})

describe('the ways out of a game (spec §6)', () => {
    const over = { ...publicView, gameState: 'COMPLETED', winnerTeamId: 'A' } as PublicGameView
    const cancelled = { ...publicView, gameState: 'CANCELLED', endReason: 'CANCELLED', forfeitTeamId: null } as PublicGameView

    test('a member: Home declines a rematch on offer and goes Doma', async () => {
        vi.mocked(useGameViews).mockReturnValue(views(over))
        renderPage()
        await userEvent.setup().click(screen.getByRole('button', { name: 'Home' }))
        expect(rematchMock.state.leave).toHaveBeenCalledTimes(1)
        expect(rematchMock.state.leave).toHaveBeenCalledWith('/dashboard')
    })

    test('a member with no rematch on offer: Home just goes Doma', async () => {
        vi.mocked(useGameViews).mockReturnValue(views(cancelled))
        renderPage()
        await userEvent.setup().click(screen.getByRole('button', { name: 'Home' }))
        expect(screen.getByText('at /dashboard')).toBeInTheDocument()
        expect(rematchMock.state.leave).not.toHaveBeenCalled()
    })

    test('a guest: Back goes to the landing page and Play with people to sign-up, each declining a rematch on offer', async () => {
        const user = userEvent.setup()
        auth.isGuest = true
        vi.mocked(useGameViews).mockReturnValue(views(over))
        renderPage()
        await user.click(screen.getByRole('button', { name: 'Back' }))
        expect(rematchMock.state.leave).toHaveBeenLastCalledWith('/')
        await user.click(screen.getByRole('button', { name: 'Play with people' }))
        expect(rematchMock.state.leave).toHaveBeenLastCalledWith('/signup')
        expect(rematchMock.state.leave).toHaveBeenCalledTimes(2)
    })

    test('a guest with no rematch on offer: Back opens the landing page, Play with people the sign-up page', async () => {
        const user = userEvent.setup()
        auth.isGuest = true
        vi.mocked(useGameViews).mockReturnValue(views(cancelled))
        renderPage()
        await user.click(screen.getByRole('button', { name: 'Back' }))
        expect(screen.getByText('at /')).toBeInTheDocument()
        cleanup()
        renderPage()
        await user.click(screen.getByRole('button', { name: 'Play with people' }))
        expect(screen.getByText('at /signup')).toBeInTheDocument()
        expect(rematchMock.state.leave).not.toHaveBeenCalled()
    })

    test("a guest's game that isn't theirs or has ended: Back opens the landing page, never Doma (review Minor 6)", async () => {
        auth.isGuest = true
        vi.mocked(useGameViews).mockReturnValue(views(null, null, { notAvailable: true }))
        renderPage()
        expect(screen.queryByRole('button', { name: 'Back to home' })).not.toBeInTheDocument()
        await userEvent.setup().click(screen.getByRole('button', { name: 'Back' }))
        expect(screen.getByText('at /')).toBeInTheDocument()
    })

    test("the game menu's way out: a guest's Back opens the landing page, a member's Back to home opens Doma (review Minor 6)", async () => {
        const user = userEvent.setup()
        auth.isGuest = true
        vi.mocked(useGameViews).mockReturnValue(views(publicView))
        renderPage()
        await user.click(screen.getByRole('button', { name: 'Game menu' }))
        const menu = screen.getByRole('dialog', { name: 'Game menu' })
        expect(within(menu).queryByRole('button', { name: 'Back to home' })).not.toBeInTheDocument()
        await user.click(within(menu).getByRole('button', { name: 'Back' }))
        expect(screen.getByText('at /')).toBeInTheDocument()
        cleanup()
        auth.isGuest = false
        renderPage()
        await user.click(screen.getByRole('button', { name: 'Game menu' }))
        await user.click(within(screen.getByRole('dialog', { name: 'Game menu' })).getByRole('button', { name: 'Back to home' }))
        expect(screen.getByText('at /dashboard')).toBeInTheDocument()
    })

    test('a game that stops without a cancel frame takes a member Doma and a guest to the landing page', () => {
        vi.mocked(useGameViews).mockReturnValue(views(publicView))
        renderPage()
        act(() => vi.mocked(useGameViews).mock.lastCall?.[1]?.())
        expect(screen.getByText('at /dashboard')).toBeInTheDocument()
        cleanup()
        auth.isGuest = true
        renderPage()
        act(() => vi.mocked(useGameViews).mock.lastCall?.[1]?.())
        expect(screen.getByText('at /')).toBeInTheDocument()
    })

    test('the ways out in Croatian', () => {
        setLang('hr')
        try {
            vi.mocked(useGameViews).mockReturnValue(views(over))
            renderPage()
            expect(screen.getByRole('button', { name: 'Doma' })).toBeInTheDocument()
            cleanup()
            auth.isGuest = true
            renderPage()
            expect(screen.getByRole('button', { name: 'Igraj s ljudima' })).toBeInTheDocument()
            expect(screen.getByRole('button', { name: 'Natrag' })).toBeInTheDocument()
            cleanup()
            // a guest's game that isn't theirs: Natrag, not Vrati se Doma
            vi.mocked(useGameViews).mockReturnValue(views(null, null, { notAvailable: true }))
            renderPage()
            expect(screen.getByRole('button', { name: 'Natrag' })).toBeInTheDocument()
            expect(screen.queryByRole('button', { name: 'Vrati se Doma' })).not.toBeInTheDocument()
        } finally {
            setLang('en')
        }
    })
})

describe('a guest whose game was cut, and a refused rematch (capacity spec §8)', () => {
    const cut = { ...publicView, gameState: 'CANCELLED', endReason: 'MADE_ROOM', forfeitTeamId: null } as PublicGameView
    const over = { ...publicView, gameState: 'COMPLETED', winnerTeamId: 'B' } as PublicGameView

    test("a guest's cut game: the cut sheet; Sign up opens sign-up, Back the landing page; signup status is asked", async () => {
        const user = userEvent.setup()
        auth.isGuest = true
        vi.mocked(useGameViews).mockReturnValue(views(cut))
        renderPage()
        expect(screen.getByRole('heading', { name: 'We needed your seat.' })).toBeInTheDocument()
        expect(beta.signupStatus).toHaveBeenCalledTimes(1)
        await user.click(screen.getByRole('button', { name: 'Sign up' }))
        expect(screen.getByText('at /signup')).toBeInTheDocument()
        cleanup()
        renderPage()
        await user.click(screen.getByRole('button', { name: 'Back' }))
        expect(screen.getByText('at /')).toBeInTheDocument()
        // no rematch follows a cut game, so there's none to decline
        expect(rematchMock.useRematch).toHaveBeenLastCalledWith('g1', false)
        expect(rematchMock.state.leave).not.toHaveBeenCalled()
    })

    test('while signup is full the cut sheet offers Waitlist, and it still opens sign-up (Ruling 6)', async () => {
        const user = userEvent.setup()
        auth.isGuest = true
        beta.signupStatus.mockResolvedValue({ open: false })
        vi.mocked(useGameViews).mockReturnValue(views(cut))
        renderPage()
        await user.click(await screen.findByRole('button', { name: 'Waitlist' }))
        expect(screen.getByText('at /signup')).toBeInTheDocument()
    })

    test("a member's game or a guest's played-out game asks nothing about signup", () => {
        vi.mocked(useGameViews).mockReturnValue(views(cut))
        renderPage()
        cleanup()
        auth.isGuest = true
        vi.mocked(useGameViews).mockReturnValue(views(over))
        renderPage()
        expect(beta.signupStatus).not.toHaveBeenCalled()
    })

    test("a guest's refused Play again: the guest line with Waitlist while signup is full (declining the rematch on the way); Play again is the retry", async () => {
        const user = userEvent.setup()
        auth.isGuest = true
        beta.signupStatus.mockResolvedValue({ open: false })
        rematchMock.useRematch.mockReturnValue({ ...rematchMock.state, refused: 'guestsPaused' })
        vi.mocked(useGameViews).mockReturnValue(views(over))
        renderPage()
        const notice = screen.getByRole('region', { name: 'Lots of players right now' })
        expect(within(notice).queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
        await user.click(within(document.querySelector<HTMLElement>('.board-end__rematch')!).getByRole('button', { name: 'Play again' }))
        expect(rematchMock.state.playAgain).toHaveBeenCalledTimes(1)
        await user.click(await within(notice).findByRole('button', { name: 'Waitlist' }))
        expect(rematchMock.state.leave).toHaveBeenCalledWith('/signup')
    })
})
