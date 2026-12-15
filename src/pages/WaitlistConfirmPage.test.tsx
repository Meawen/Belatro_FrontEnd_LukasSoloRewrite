import { StrictMode } from 'react'
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { WaitlistConfirmPage } from './WaitlistConfirmPage'
import { ApiError } from '../services/api'
import { userService } from '../services/userService'
import { setLang } from '../i18n/lang'

// spec §2.2 (B7): POST /api/auth/waitlist/confirm; its request is betaService.test's
const beta = vi.hoisted(() => ({ confirmWaitlist: vi.fn() }))
vi.mock('../services/betaService', () => ({ betaService: beta }))
// The one-click bot game (spec §6): its request is botGame.test's; here a stub
const bots = vi.hoisted(() => ({ startBotGame: vi.fn() }))
vi.mock('../services/botGame', () => ({ startBotGame: bots.startBotGame }))

/** Where a button led. */
function Where() {
    return <p>at {useLocation().pathname}</p>
}

// StrictMode as in development: it runs mount effects twice, and nothing may confirm on load
function renderAt(path: string) {
    return render(
        <StrictMode>
            <MemoryRouter initialEntries={[path]}>
                <Routes>
                    <Route path="/waitlist/confirm" element={<WaitlistConfirmPage />} />
                    <Route path="/signup" element={<Where />} />
                    <Route path="/game/:gameId" element={<Where />} />
                </Routes>
            </MemoryRouter>
        </StrictMode>,
    )
}

const DEAD = 'This waitlist link is invalid or has expired. If you got more than one mail, only the link in the newest one works. Join the waitlist again to get a new one.'

beforeEach(() => {
    vi.clearAllMocks()
    bots.startBotGame.mockReset()
})
afterEach(() => {
    // signed out first, so resetting the language sends nothing to the account
    localStorage.clear()
    setLang('en')
})

describe('WaitlistConfirmPage (/waitlist/confirm, spec §2.2)', () => {
    test('confirms on a click, never on load, then says so, with a game as the next step (spec §2.2, §8)', async () => {
        beta.confirmWaitlist.mockResolvedValue(undefined)
        bots.startBotGame.mockResolvedValue({ gameId: 'g7', lobbyId: 'l7' })
        // a guest's browser plays the bots as itself (a visitor's guest door is WaitlistForm.test's)
        localStorage.setItem('authToken', 'tok-g')
        localStorage.setItem('user', JSON.stringify({ id: 'g1', username: 'gost_4821', guest: true }))
        const { container } = renderAt('/waitlist/confirm?token=tok-w')
        expect(screen.getByRole('heading', { level: 1, name: 'Confirm your place on the waitlist' })).toBeInTheDocument()
        expect(beta.confirmWaitlist).not.toHaveBeenCalled()
        const button = screen.getByRole('button', { name: 'Confirm my place' })
        // both clicks land before React re-renders the button as disabled
        act(() => {
            button.click()
            button.click()
        })
        expect(beta.confirmWaitlist).toHaveBeenCalledTimes(1)
        expect(beta.confirmWaitlist).toHaveBeenCalledWith('tok-w')
        expect(await screen.findByText(
            "Your address is on the waitlist. When a place opens, we'll email you a personal signup link, valid for 7 days.")).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Confirm my place' })).not.toBeInTheDocument()
        const primary = container.querySelectorAll('.ui-btn--primary')
        expect(primary).toHaveLength(1)
        expect(primary[0]).toHaveTextContent('Play against bots as a guest')
        expect(document.title).toBe('Waitlist · Stiglja')
        await userEvent.setup().click(primary[0] as HTMLElement)
        expect(await screen.findByText('at /game/g7')).toBeInTheDocument()
    })

    test("an expired link (the server's WAITLIST_LINK_INVALID) says so, and offers to join again or play now (Ruling 42)", async () => {
        beta.confirmWaitlist.mockRejectedValue(new ApiError({ status: 400, message: 'This waitlist link is invalid or has expired', code: 'WAITLIST_LINK_INVALID' }))
        const { container } = renderAt('/waitlist/confirm?token=tok-old')
        const user = userEvent.setup()
        await user.click(screen.getByRole('button', { name: 'Confirm my place' }))
        expect(await screen.findByRole('alert')).toHaveTextContent(DEAD)
        expect(screen.queryByRole('button', { name: 'Confirm my place' })).not.toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Play against bots as a guest' })).toBeInTheDocument()
        const primary = container.querySelectorAll('.ui-btn--primary')
        expect(primary).toHaveLength(1)
        expect(primary[0]).toHaveTextContent('Join the waitlist again')
        await user.click(screen.getByRole('button', { name: 'Join the waitlist again' }))
        expect(screen.getByText('at /signup')).toBeInTheDocument()
    })

    test('an invalid link (no token) gets the same line, with no request', async () => {
        renderAt('/waitlist/confirm')
        expect(screen.getByRole('alert')).toHaveTextContent(DEAD)
        expect(screen.getByRole('button', { name: 'Join the waitlist again' })).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Play against bots as a guest' })).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Confirm my place' })).not.toBeInTheDocument()
        await act(async () => {})
        expect(beta.confirmWaitlist).not.toHaveBeenCalled()
    })

    test('a 429 or a failed request leaves the link unspent: reload later, or reload', async () => {
        beta.confirmWaitlist.mockRejectedValueOnce(new ApiError({ status: 429, message: 'Too many requests, try again later', code: 'RATE_LIMITED' }))
        const { unmount } = renderAt('/waitlist/confirm?token=tok-w')
        await userEvent.setup().click(screen.getByRole('button', { name: 'Confirm my place' }))
        expect(await screen.findByRole('alert')).toHaveTextContent('Too many tries. Wait a little, then try again.')
        expect(screen.getByText('Reload this page later to try again.')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Confirm my place' })).toBeDisabled()
        expect(screen.queryByRole('button', { name: 'Join the waitlist again' })).not.toBeInTheDocument()
        unmount()

        beta.confirmWaitlist.mockRejectedValueOnce(new ApiError({ status: 0, message: 'Failed to fetch' }))
        renderAt('/waitlist/confirm?token=tok-w')
        await userEvent.setup().click(screen.getByRole('button', { name: 'Confirm my place' }))
        expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't confirm your place.")
        expect(screen.queryByText('Failed to fetch')).not.toBeInTheDocument()
        expect(screen.getByText('Reload this page to try again.')).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Join the waitlist again' })).not.toBeInTheDocument()
    })

    test('after confirming, a guest whose game still runs is offered the way back to it, as the main button (review Minor 9)', async () => {
        beta.confirmWaitlist.mockResolvedValue(undefined)
        localStorage.setItem('authToken', 'tok-g')
        localStorage.setItem('user', JSON.stringify({ id: 'g1', username: 'gost_4821', guest: true }))
        const active = vi.spyOn(userService, 'getActiveGame').mockResolvedValue('g1')
        try {
            bots.startBotGame.mockRejectedValue(new ApiError({ status: 409, message: 'You already have a game in progress', code: 'ALREADY_IN_GAME' }))
            const { container } = renderAt('/waitlist/confirm?token=tok-w')
            const user = userEvent.setup()
            await user.click(screen.getByRole('button', { name: 'Confirm my place' }))
            await user.click(await screen.findByRole('button', { name: 'Play against bots as a guest' }))
            expect(await screen.findByRole('alert')).toHaveTextContent('You already have a game in progress. Go back to it first.')
            const back = await screen.findByRole('button', { name: 'Return to your game' })
            const primary = container.querySelectorAll('.ui-btn--primary')
            expect(primary).toHaveLength(1)
            expect(primary[0]).toBe(back)
            expect(screen.getByRole('button', { name: 'Play against bots as a guest' })).toHaveClass('ui-btn--secondary')
            await user.click(back)
            expect(screen.getByText('at /game/g1')).toBeInTheDocument()
        } finally {
            active.mockRestore()
        }
    })

    test('a bot game refused while guests wait (GUESTS_PAUSED): the guest line with Try again, after confirming or on a dead link (capacity spec §8)', async () => {
        beta.confirmWaitlist.mockResolvedValue(undefined)
        localStorage.setItem('authToken', 'tok-g')
        localStorage.setItem('user', JSON.stringify({ id: 'g1', username: 'gost_4821', guest: true }))
        bots.startBotGame
            .mockRejectedValueOnce(new ApiError({ status: 503, message: 'Lots of players right now', code: 'GUESTS_PAUSED' }))
            .mockResolvedValueOnce({ gameId: 'g7', lobbyId: 'l7' })
        const { container, unmount } = renderAt('/waitlist/confirm?token=tok-w')
        const user = userEvent.setup()
        await user.click(screen.getByRole('button', { name: 'Confirm my place' }))
        await user.click(await screen.findByRole('button', { name: 'Play against bots as a guest' }))
        const notice = await screen.findByRole('region', { name: 'Lots of players right now' })
        expect(notice).toHaveClass('ui-banner--info')
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
        // this page is the waitlist's own: the place is taken, so no button back to it; Try again is the way on
        expect(within(notice).getAllByRole('button').map((b) => b.textContent)).toEqual(['Try again'])
        expect(container.querySelectorAll('.ui-btn--primary')).toHaveLength(1)
        await user.click(within(notice).getByRole('button', { name: 'Try again' }))
        expect(await screen.findByText('at /game/g7')).toBeInTheDocument()
        expect(bots.startBotGame).toHaveBeenCalledTimes(2)
        unmount()

        // a dead link: Join the waitlist again stays the one main button
        bots.startBotGame.mockRejectedValueOnce(new ApiError({ status: 503, message: 'Lots of players right now', code: 'GUESTS_PAUSED' }))
        const dead = renderAt('/waitlist/confirm')
        await user.click(screen.getByRole('button', { name: 'Play against bots as a guest' }))
        const deadNotice = await screen.findByRole('region', { name: 'Lots of players right now' })
        expect(within(deadNotice).getAllByRole('button').map((b) => b.textContent)).toEqual(['Try again'])
        const primary = dead.container.querySelectorAll('.ui-btn--primary')
        expect(primary).toHaveLength(1)
        expect(primary[0]).toHaveTextContent('Join the waitlist again')
    })

    // Ruling 81: joining twice sends a new mail and voids the first one's link
    test('a dead link says only the newest mail\'s link works, in both languages, expired or without a token', async () => {
        beta.confirmWaitlist.mockRejectedValue(new ApiError({ status: 400, message: 'This waitlist link is invalid or has expired', code: 'WAITLIST_LINK_INVALID' }))
        const expired = renderAt('/waitlist/confirm?token=tok-old')
        await userEvent.setup().click(screen.getByRole('button', { name: 'Confirm my place' }))
        expect(await screen.findByRole('alert')).toHaveTextContent('If you got more than one mail, only the link in the newest one works.')
        expired.unmount()
        setLang('hr')
        const none = renderAt('/waitlist/confirm')
        expect(screen.getByRole('alert')).toHaveTextContent('Ako ti je stiglo više poruka, vrijedi samo poveznica iz najnovije.')
        none.unmount()
    })

    test('in Croatian', async () => {
        setLang('hr')
        beta.confirmWaitlist.mockResolvedValueOnce(undefined)
        const { unmount } = renderAt('/waitlist/confirm?token=tok-w')
        expect(screen.getByRole('heading', { level: 1, name: 'Potvrdi adresu za Red za stol' })).toBeInTheDocument()
        expect(document.title).toBe('Red za stol · Stiglja')
        await userEvent.setup().click(screen.getByRole('button', { name: 'Potvrdi svoje mjesto' }))
        expect(await screen.findByText(
            'Tvoja je e-adresa u Redu za stol. Kad se oslobodi mjesto, poslat ćemo ti osobnu poveznicu za registraciju, koja vrijedi 7 dana.')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Igraj protiv botova kao gost' })).toBeInTheDocument()
        unmount()

        const dead = renderAt('/waitlist/confirm')
        expect(screen.getByRole('alert')).toHaveTextContent('Ova poveznica za Red za stol ne vrijedi ili je istekla. Ako ti je stiglo više poruka, vrijedi samo poveznica iz najnovije. Ponovno se upiši u red i dobit ćeš novu.')
        expect(screen.getByRole('button', { name: 'Ponovno se upiši u red' })).toBeInTheDocument()
        // gone before the language is reset after the test
        dead.unmount()
    })
})
