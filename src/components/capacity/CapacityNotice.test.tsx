import { describe, test, expect, vi, afterEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CapacityNotice } from './CapacityNotice'
import { Sheet } from '../ui/Sheet'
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

    test('while signup is full the main button is Red za stol (the waitlist), and the line names it, not Registriraj se', () => {
        setLang('hr')
        render(<CapacityNotice refusal="guestsPaused" guest signupFull onRetry={vi.fn()} onSignUp={vi.fn()} />)
        const notice = screen.getByRole('region', { name: 'Puno je igrača' })
        expect(buttons(notice)).toEqual(['Red za stol', 'Pokušaj ponovno'])
        expect(within(notice).getByRole('button', { name: 'Red za stol' })).toHaveClass('ui-btn--primary')
        expect(notice).toHaveTextContent('Dok je gužva, prednost imaju igrači s računom. Upiši se u red za stol ili pokušaj za par minuta.')
        expect(notice).not.toHaveTextContent('Registriraj se i igraj odmah')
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

        // with no sign-up button, the line doesn't promise one: it names the waitlist (the waitlist pages)
        const waitlistLine = "Players with an account go first while it's busy. Join the waitlist for a seat, or try again in a few minutes."
        const account = render(<CapacityNotice refusal="guestsPaused" guest={false} onRetry={vi.fn()} onSignUp={vi.fn()} />)
        const accountNotice = screen.getByRole('region', { name: 'Lots of players right now' })
        expect(buttons(accountNotice)).toEqual(['Try again'])
        expect(accountNotice).toHaveTextContent(waitlistLine)
        account.unmount()

        const page = render(<CapacityNotice refusal="guestsPaused" guest onRetry={vi.fn()} />)
        const pageNotice = screen.getByRole('region', { name: 'Lots of players right now' })
        expect(buttons(pageNotice)).toEqual(['Try again'])
        expect(pageNotice).toHaveTextContent(waitlistLine)
        page.unmount()

        render(<CapacityNotice refusal="guestsPaused" guest signupFull onRetry={vi.fn()} />)
        const fullNotice = screen.getByRole('region', { name: 'Lots of players right now' })
        expect(buttons(fullNotice)).toEqual(['Try again'])
        expect(fullNotice).toHaveTextContent(waitlistLine)
    })

    test('no Try again without onRetry (where the page has its own retry): the guest line keeps Sign up, the paused line its words', () => {
        const { unmount } = render(<CapacityNotice refusal="guestsPaused" guest onSignUp={vi.fn()} />)
        expect(buttons(screen.getByRole('region', { name: 'Lots of players right now' }))).toEqual(['Sign up'])
        unmount()

        render(<CapacityNotice refusal="newGamesPaused" guest={false} />)
        const notice = screen.getByRole('region', { name: 'New games are paused for a moment' })
        expect(within(notice).queryAllByRole('button')).toEqual([])
        // no empty button row under the words: the line ends with its sentence
        expect(notice.lastElementChild?.lastElementChild).toHaveTextContent('The server is busy. Games already running carry on. Try again in a few minutes.')
    })

    test("with keepScroll its focus doesn't scroll (the end sheet's result line stays in view); on a page it scrolls into view", () => {
        const focus = vi.spyOn(HTMLElement.prototype, 'focus')
        try {
            const { unmount } = render(<CapacityNotice refusal="newGamesPaused" guest={false} keepScroll />)
            const notice = screen.getByRole('region', { name: 'New games are paused for a moment' })
            expect(notice.parentElement).toHaveFocus()
            expect(focus).toHaveBeenCalledTimes(1)
            expect(focus).toHaveBeenCalledWith({ preventScroll: true })
            expect(focus.mock.contexts[0]).toBe(notice.parentElement)
            unmount()
            focus.mockClear()

            // a page's notice may show below the fold (the landing's guest panel pushes the Botovi door down): the browser's
            // own focus scroll brings it into view
            render(<CapacityNotice refusal="guestsPaused" guest onRetry={vi.fn()} onSignUp={vi.fn()} />)
            expect(screen.getByRole('region', { name: 'Lots of players right now' }).parentElement).toHaveFocus()
            expect(focus).toHaveBeenCalledTimes(1)
            expect(focus.mock.calls[0][0]?.preventScroll).not.toBe(true)
        } finally {
            focus.mockRestore()
        }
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

    test("doesn't take focus from an open modal it isn't in: the dialog's trap keeps working", async () => {
        const user = userEvent.setup()
        const onClose = vi.fn()
        const page = (notice: boolean) => (
            <>
                <Sheet open title="Menu" onClose={onClose}><button type="button">Bela blok</button></Sheet>
                {notice && <CapacityNotice refusal="newGamesPaused" guest={false} onRetry={vi.fn()} />}
            </>
        )
        const { rerender } = render(page(false))
        const inDialog = screen.getByRole('button', { name: 'Bela blok' })
        expect(inDialog).toHaveFocus()
        rerender(page(true))
        expect(screen.getByRole('region', { name: 'New games are paused for a moment' })).toBeInTheDocument()
        expect(inDialog).toHaveFocus()
        // the trap is a keydown handler on the panel: it hears Escape only while focus is inside
        await user.keyboard('{Escape}')
        expect(onClose).toHaveBeenCalledTimes(1)
    })

    test("doesn't take focus from a text field someone is typing in", () => {
        const page = (notice: boolean) => (
            <>
                <input aria-label="Table name" />
                {notice && <CapacityNotice refusal="guestsPaused" guest onRetry={vi.fn()} onSignUp={vi.fn()} />}
            </>
        )
        const { rerender } = render(page(false))
        const field = screen.getByRole('textbox', { name: 'Table name' })
        field.focus()
        rerender(page(true))
        expect(screen.getByRole('region', { name: 'Lots of players right now' })).toBeInTheDocument()
        expect(field).toHaveFocus()
    })

    test('inside the open modal itself it still takes focus: focus stays in the dialog', () => {
        const page = (notice: boolean) => (
            <Sheet open title="New table" onClose={vi.fn()}>
                <button type="button">Start</button>
                {notice && <CapacityNotice refusal="newGamesPaused" guest={false} onRetry={vi.fn()} />}
            </Sheet>
        )
        const { rerender } = render(page(false))
        expect(screen.getByRole('button', { name: 'Start' })).toHaveFocus()
        rerender(page(true))
        const notice = screen.getByRole('region', { name: 'New games are paused for a moment' })
        expect(notice.parentElement).toHaveFocus()
        expect(screen.getByRole('dialog', { name: 'New table' })).toContainElement(notice)
    })

    test('paused, in English', () => {
        render(<CapacityNotice refusal="newGamesPaused" guest={false} onRetry={vi.fn()} />)
        const notice = screen.getByRole('region', { name: 'New games are paused for a moment' })
        expect(notice).toHaveTextContent('The server is busy. Games already running carry on. Try again in a few minutes.')
        expect(buttons(notice)).toEqual(['Try again'])
    })
})
