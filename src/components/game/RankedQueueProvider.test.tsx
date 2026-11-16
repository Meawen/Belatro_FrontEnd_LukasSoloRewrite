import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import type { ReactNode } from 'react'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom'
import { RankedQueueProvider } from './RankedQueueProvider'
import { PlayButton } from './PlayButton'
import { QueueStatus } from './QueueStatus'
import { rankedService } from '../../services/rankedService'
import { ApiError } from '../../services/api'
import { captureConsole } from '../../test/captureConsole'
import { setLang } from '../../i18n/lang'

// The tab's socket, faked: frames are delivered by hand and holders are counted.
const socket = vi.hoisted(() => {
    const handlers = new Map<string, Set<(body: string) => void>>()
    return {
        handlers,
        holders: 0,
        state: { isConnected: true, isConnecting: false, error: null as string | null, isReconnecting: false },
        deliver(destination: string, body: unknown) {
            handlers.get(destination)?.forEach((handler) => handler(JSON.stringify(body)))
        },
    }
})
// Only the singleton is faked; every other export of the module (constants, createGameSocket) stays real.
vi.mock('../../services/gameSocket', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../services/gameSocket')>()),
    gameSocket: {
        acquire: () => {
            socket.holders += 1
            let released = false
            return () => {
                if (released) return
                released = true
                socket.holders -= 1
            }
        },
        subscribe: (destination: string, handler: (body: string) => void) => {
            const set = socket.handlers.get(destination) ?? new Set<(body: string) => void>()
            set.add(handler)
            socket.handlers.set(destination, set)
            return () => {
                set.delete(handler)
            }
        },
        publish: () => true,
        getState: () => socket.state,
        onStateChange: () => () => {},
        tokenRevoked: () => {},
    },
}))
vi.mock('../../services/rankedService', () => ({
    rankedService: { joinQueue: vi.fn(), leaveQueue: vi.fn(), declineMatch: vi.fn() },
}))
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: true, user: { id: 'u1', username: 'ana' } }) }))

const STATUS = '/user/queue/ranked/status'
const MATCH_FOUND = '/user/queue/match-found'
const inQueue = { state: 'IN_QUEUE', estWaitSeconds: -1, queueSize: 1, mmr: 1200 }
function match(id: string) {
    return {
        id,
        teamA: [{ id: 'u1', username: 'ana' }, { id: 'u4', username: 'dan' }],
        teamB: [{ id: 'u2', username: 'bob' }, { id: 'u3', username: 'cy' }],
        originLobby: null, gameMode: 'RANKED', result: null, startTime: null, endTime: null,
    }
}

/** The provider as App mounts it: around the routes, so it outlives every page. */
function renderApp(path: string, playPage: ReactNode = <Link to="/profile">Profile</Link>) {
    return render(
        <MemoryRouter initialEntries={[path]}>
            <RankedQueueProvider>
                <Routes>
                    <Route path="/play" element={playPage} />
                    <Route path="/profile" element={<><h1>Profile page</h1><Link to="/play">Play</Link></>} />
                    <Route path="/game/:gameId" element={<h1>Game page</h1>} />
                </Routes>
            </RankedQueueProvider>
        </MemoryRouter>,
    )
}

beforeEach(() => {
    vi.clearAllMocks()
    socket.handlers.clear()
    socket.holders = 0
})
afterEach(() => vi.useRealTimers())

describe('RankedQueueProvider (R-33, R-38)', () => {
    test('holds the socket on /play, and not on other pages while not queued', () => {
        const { unmount } = renderApp('/play')
        expect(socket.holders).toBe(1)
        unmount()
        renderApp('/profile')
        expect(socket.holders).toBe(0)
    })

    test('queued on /play, then on /profile: a match-found frame opens the dialog there', async () => {
        renderApp('/play')
        act(() => socket.deliver(STATUS, inQueue))
        await userEvent.setup().click(screen.getByRole('link', { name: 'Profile' }))
        expect(screen.getByRole('heading', { name: 'Profile page' })).toBeInTheDocument()
        // still queued: the socket stays held away from /play
        expect(socket.holders).toBe(1)
        act(() => socket.deliver(MATCH_FOUND, match('m1')))
        expect(screen.getByRole('heading', { name: 'Match found' })).toBeInTheDocument()
    })

    test('the first IN_QUEUE after a reload sets the queued state: Leave is offered', () => {
        renderApp('/play', <PlayButton />)
        expect(screen.getByRole('button', { name: 'Play ranked' })).toBeInTheDocument()
        act(() => socket.deliver(STATUS, inQueue))
        expect(screen.getByRole('button', { name: 'Leave Queue' })).toBeInTheDocument()
    })

    test('a 409 "Already queued" on join counts as queued: Leave is offered and no error shows', async () => {
        vi.mocked(rankedService.joinQueue).mockRejectedValue(new ApiError({ status: 409, message: 'Already queued' }))
        renderApp('/play', <PlayButton />)
        await userEvent.setup().click(screen.getByRole('button', { name: 'Play ranked' }))
        expect(await screen.findByRole('button', { name: 'Leave Queue' })).toBeInTheDocument()
        expect(screen.queryByText(/Already queued/)).not.toBeInTheDocument()
    })

    test('every found match starts its own 15-s countdown', () => {
        vi.useFakeTimers()
        renderApp('/profile')
        act(() => socket.deliver(MATCH_FOUND, match('m1')))
        // nobody answers: the dialog accepts by itself after 15 s
        act(() => {
            vi.advanceTimersByTime(15_000)
        })
        expect(screen.getByRole('heading', { name: 'Game page' })).toBeInTheDocument()
        act(() => socket.deliver(MATCH_FOUND, match('m2')))
        expect(screen.getByText('Auto-accepting in 15 seconds...')).toBeInTheDocument()
    })
})

describe('Join and leave errors belong to the /play visit', () => {
    /** /play with the queue button and a way out; /profile has the way back. */
    const playPage = <><PlayButton /><Link to="/profile">Profile</Link></>

    async function awayAndBack(user: ReturnType<typeof userEvent.setup>) {
        await user.click(screen.getByRole('link', { name: 'Profile' }))
        expect(screen.getByRole('heading', { name: 'Profile page' })).toBeInTheDocument()
        await user.click(screen.getByRole('link', { name: 'Play' }))
    }

    test('a refused join is not shown again after leaving /play and coming back', async () => {
        captureConsole()
        try {
            vi.mocked(rankedService.joinQueue).mockRejectedValue(new ApiError({ status: 429, message: 'You can queue again in 97 s' }))
            renderApp('/play', playPage)
            const user = userEvent.setup()
            await user.click(screen.getByRole('button', { name: 'Play ranked' }))
            expect(await screen.findByText('You can queue again in 97 s')).toBeInTheDocument()
            await awayAndBack(user)
            expect(screen.getByRole('button', { name: 'Play ranked' })).toBeInTheDocument()
            expect(screen.queryByText('You can queue again in 97 s')).not.toBeInTheDocument()
        } finally {
            vi.restoreAllMocks()
        }
    })

    test('a failed leave is not shown again after leaving /play and coming back', async () => {
        captureConsole()
        try {
            vi.mocked(rankedService.leaveQueue).mockRejectedValue(new ApiError({ status: 500, message: 'Leave failed' }))
            renderApp('/play', playPage)
            act(() => socket.deliver(STATUS, inQueue))
            const user = userEvent.setup()
            await user.click(screen.getByRole('button', { name: 'Leave Queue' }))
            expect(await screen.findByText('Error: Leave failed')).toBeInTheDocument()
            await awayAndBack(user)
            expect(screen.getByRole('button', { name: 'Leave Queue' })).toBeInTheDocument()
            expect(screen.queryByText('Error: Leave failed')).not.toBeInTheDocument()
        } finally {
            vi.restoreAllMocks()
        }
    })
})

describe('Match Found Decline (R-25)', () => {
    test('Decline calls the decline endpoint for that game and closes the dialog', async () => {
        vi.mocked(rankedService.declineMatch).mockResolvedValue(undefined)
        renderApp('/profile')
        act(() => socket.deliver(MATCH_FOUND, match('m1')))
        await userEvent.setup().click(screen.getByRole('button', { name: 'Decline' }))
        expect(rankedService.declineMatch).toHaveBeenCalledWith('m1')
        await waitFor(() => expect(screen.queryByRole('heading', { name: 'Match found' })).not.toBeInTheDocument())
        // the decliner stays where they were
        expect(screen.getByRole('heading', { name: 'Profile page' })).toBeInTheDocument()
    })

    // the copy is the SPA's own: the 409 body may say anything
    test('a 409 says the match can no longer be declined and keeps the dialog', async () => {
        vi.mocked(rankedService.declineMatch).mockRejectedValue(new ApiError({ status: 409, message: 'Conflict' }))
        renderApp('/profile')
        act(() => socket.deliver(MATCH_FOUND, match('m1')))
        await userEvent.setup().click(screen.getByRole('button', { name: 'Decline' }))
        expect(await screen.findByRole('alert')).toHaveTextContent('This match can no longer be declined')
        expect(screen.getByRole('heading', { name: 'Match found' })).toBeInTheDocument()
    })
})

describe('Time in queue (spec §4.5)', () => {
    test('counts from the first IN_QUEUE, and starts again for the next queue', () => {
        vi.useFakeTimers()
        renderApp('/play', <QueueStatus />)
        act(() => socket.deliver(STATUS, inQueue))
        act(() => {
            vi.advanceTimersByTime(3000)
        })
        expect(screen.getByText('Time in queue').nextElementSibling).toHaveTextContent(/^0:03$/)
        act(() => socket.deliver(STATUS, { ...inQueue, state: 'CANCELLED' }))
        expect(screen.queryByText('Time in queue')).not.toBeInTheDocument()
        act(() => socket.deliver(STATUS, inQueue))
        expect(screen.getByText('Time in queue').nextElementSibling).toHaveTextContent(/^0:00$/)
    })
})

describe('Matchmaking paused (capacity spec §8)', () => {
    test("each status frame's paused flag shows or hides the line under the queue status", () => {
        renderApp('/play', <QueueStatus />)
        const line = /Your place in the queue is kept for up to 10 minutes/
        act(() => socket.deliver(STATUS, inQueue))
        expect(screen.queryByText(line)).not.toBeInTheDocument()
        act(() => socket.deliver(STATUS, { ...inQueue, paused: true }))
        expect(screen.getByText(line)).toBeInTheDocument()
        // a frame without the flag: matchmaking goes on
        act(() => socket.deliver(STATUS, inQueue))
        expect(screen.queryByText(line)).not.toBeInTheDocument()
    })
})

describe('Match found sheet (spec §4.5; X-4; US-21)', () => {
    test('a full-screen dialog over any page: both teams, you marked, focus on Accept Match, no close button', () => {
        renderApp('/profile')
        act(() => socket.deliver(MATCH_FOUND, match('m1')))
        const dialog = screen.getByRole('dialog', { name: 'Match found' })
        expect(dialog).toHaveAttribute('aria-modal', 'true')
        expect(dialog).toHaveClass('ui-sheet--full')
        const teamA = within(dialog).getByRole('region', { name: 'Team A' })
        const teamB = within(dialog).getByRole('region', { name: 'Team B' })
        expect(within(teamA).getByText('ana').closest('li')).toHaveTextContent('YOU')
        expect(within(teamA).getByText('dan').closest('li')).not.toHaveTextContent('YOU')
        expect(within(teamB).getByText('bob')).toBeInTheDocument()
        expect(within(teamB).getByText('cy')).toBeInTheDocument()
        expect(within(dialog).getAllByText('YOU')).toHaveLength(1)
        expect(screen.getByRole('button', { name: 'Accept Match' })).toHaveFocus()
        expect(within(dialog).queryByRole('button', { name: 'Close' })).not.toBeInTheDocument()
    })

    test('Escape and a tap outside leave it open', async () => {
        renderApp('/profile')
        act(() => socket.deliver(MATCH_FOUND, match('m1')))
        const user = userEvent.setup()
        await user.keyboard('{Escape}')
        await user.click(document.querySelector('.ui-scrim') as HTMLElement)
        expect(screen.getByRole('dialog', { name: 'Match found' })).toBeInTheDocument()
    })

    test('Accept Match opens the game at once', async () => {
        renderApp('/profile')
        act(() => socket.deliver(MATCH_FOUND, match('m1')))
        await userEvent.setup().click(screen.getByRole('button', { name: 'Accept Match' }))
        expect(screen.getByRole('heading', { name: 'Game page' })).toBeInTheDocument()
        await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Match found' })).not.toBeInTheDocument())
    })

    test('the countdown bar shrinks linearly with the seconds left', () => {
        vi.useFakeTimers()
        renderApp('/profile')
        act(() => socket.deliver(MATCH_FOUND, match('m1')))
        const bar = screen.getByTestId('accept-countdown')
        expect(bar).toHaveStyle({ transform: 'scaleX(1)' })
        expect(bar).toHaveClass('origin-left', 'ease-linear')
        act(() => {
            vi.advanceTimersByTime(5000)
        })
        expect(screen.getByText('Auto-accepting in 10 seconds...')).toBeInTheDocument()
        expect(bar).toHaveStyle({ transform: `scaleX(${10 / 15})` })
    })
})

describe('Match found in Croatian (open beta §1.1)', () => {
    afterEach(() => setLang('en'))

    test('the sheet in Croatian: both teams, you marked, the countdown, Accept and Decline', () => {
        setLang('hr')
        renderApp('/profile')
        act(() => socket.deliver(MATCH_FOUND, match('m1')))
        const dialog = screen.getByRole('dialog', { name: 'Našli smo ti partiju!' })
        expect(within(dialog).getByRole('region', { name: 'Ekipa A' })).toBeInTheDocument()
        expect(within(dialog).getByRole('region', { name: 'Ekipa B' })).toBeInTheDocument()
        expect(within(dialog).getAllByText('TI')).toHaveLength(1)
        expect(within(dialog).getByText('Automatski prihvaćamo za 15 sekundi…')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Prihvati partiju' })).toHaveFocus()
        expect(within(dialog).getByRole('button', { name: 'Odbij' })).toBeInTheDocument()
    })
})
