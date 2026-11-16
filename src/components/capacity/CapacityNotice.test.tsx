import { describe, test, expect, vi, afterEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CapacityNotice } from './CapacityNotice'
import { setLang } from '../../i18n/lang'

afterEach(() => setLang('en'))

/** The notice's buttons, in order, by their words. */
const buttons = (notice: HTMLElement) => within(notice).getAllByRole('button').map((b) => b.textContent)

describe('CapacityNotice (capacity spec §8)', () => {
    test('a guest refused while guests wait: Puno je igrača, with Registriraj se first and Pokušaj ponovno (hr)', async () => {
        setLang('hr')
        const onRetry = vi.fn()
        const onSignUp = vi.fn()
        render(<CapacityNotice refusal="guestsPaused" guest onRetry={onRetry} onSignUp={onSignUp} />)
        const notice = screen.getByRole('region', { name: 'Puno je igrača' })
        // the site's banner with the yellow bar: information, never an error (no alert, no --danger)
        expect(notice).toHaveClass('ui-banner', 'ui-banner--info')
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
        expect(within(notice).getByText('Puno je igrača')).toBeInTheDocument()
        expect(notice).toHaveTextContent('Dok je gužva, prednost imaju igrači s računom. Registriraj se i igraj odmah, ili pokušaj za par minuta.')
        expect(buttons(notice)).toEqual(['Registriraj se', 'Pokušaj ponovno'])
        expect(within(notice).getByRole('button', { name: 'Registriraj se' })).toHaveClass('ui-btn--primary')
        expect(within(notice).getByRole('button', { name: 'Pokušaj ponovno' })).toHaveClass('ui-btn--secondary')
        const user = userEvent.setup()
        await user.click(within(notice).getByRole('button', { name: 'Registriraj se' }))
        expect(onSignUp).toHaveBeenCalledTimes(1)
        expect(onRetry).not.toHaveBeenCalled()
        await user.click(within(notice).getByRole('button', { name: 'Pokušaj ponovno' }))
        expect(onRetry).toHaveBeenCalledTimes(1)
    })

    test('while signup is full the main button is Red za stol (the waitlist)', () => {
        setLang('hr')
        render(<CapacityNotice refusal="guestsPaused" guest signupFull onRetry={vi.fn()} onSignUp={vi.fn()} />)
        const notice = screen.getByRole('region', { name: 'Puno je igrača' })
        expect(buttons(notice)).toEqual(['Red za stol', 'Pokušaj ponovno'])
        expect(within(notice).getByRole('button', { name: 'Red za stol' })).toHaveClass('ui-btn--primary')
    })

    test('new games paused: Nove partije su na kratkoj pauzi for everyone, a guest too, with Pokušaj ponovno alone', () => {
        setLang('hr')
        const { unmount } = render(<CapacityNotice refusal="newGamesPaused" guest signupFull onRetry={vi.fn()} onSignUp={vi.fn()} />)
        const notice = screen.getByRole('region', { name: 'Nove partije su na kratkoj pauzi' })
        expect(notice).toHaveClass('ui-banner--info')
        expect(notice).toHaveTextContent('Server je zauzet. Partije koje traju igraju se do kraja. Pokušaj za par minuta.')
        expect(buttons(notice)).toEqual(['Pokušaj ponovno'])
        unmount()

        render(<CapacityNotice refusal="newGamesPaused" guest={false} onRetry={vi.fn()} />)
        expect(buttons(screen.getByRole('region', { name: 'Nove partije su na kratkoj pauzi' }))).toEqual(['Pokušaj ponovno'])
    })

    test('in English; no sign-up button for an account, nor where the page gives none', () => {
        const { unmount } = render(<CapacityNotice refusal="guestsPaused" guest onRetry={vi.fn()} onSignUp={vi.fn()} />)
        const notice = screen.getByRole('region', { name: 'Lots of players right now' })
        expect(notice).toHaveTextContent("Players with an account go first while it's busy. Sign up and you can play right away, or try again in a few minutes.")
        expect(buttons(notice)).toEqual(['Sign up', 'Try again'])
        unmount()

        const account = render(<CapacityNotice refusal="guestsPaused" guest={false} onRetry={vi.fn()} onSignUp={vi.fn()} />)
        expect(buttons(screen.getByRole('region', { name: 'Lots of players right now' }))).toEqual(['Try again'])
        account.unmount()

        render(<CapacityNotice refusal="guestsPaused" guest signupFull onRetry={vi.fn()} />)
        expect(buttons(screen.getByRole('region', { name: 'Lots of players right now' }))).toEqual(['Try again'])
    })

    test('takes focus when it appears, so a screen reader reads it and focus has a place (not an alert)', () => {
        render(<><button type="button">Play now</button><CapacityNotice refusal="newGamesPaused" guest={false} onRetry={vi.fn()} /></>)
        const notice = screen.getByRole('region', { name: 'New games are paused for a moment' })
        const focused = document.activeElement as HTMLElement
        // the notice's own box: focusable from script only, its ring drawn inside the notched banner
        expect(focused).not.toBe(document.body)
        expect(focused).toContainElement(notice)
        expect(focused).toHaveAttribute('tabindex', '-1')
        expect(focused).toHaveClass('focus-inside')
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })

    test('paused, in English', () => {
        render(<CapacityNotice refusal="newGamesPaused" guest={false} onRetry={vi.fn()} />)
        const notice = screen.getByRole('region', { name: 'New games are paused for a moment' })
        expect(notice).toHaveTextContent('The server is busy. Games already running carry on. Try again in a few minutes.')
        expect(buttons(notice)).toEqual(['Try again'])
    })
})
