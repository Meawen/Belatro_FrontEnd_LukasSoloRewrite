import { describe, test, expect, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { en } from '../../i18n/catalog/en'
import { StartCard, type StartCardProps } from './StartCard'

// The start card (redesign §5.2, Task 10b S8): it sits at a table, the cast in their seats around it, and Stipe, who
// deals, in mine (11.7a, editor 17): "Sjedni za stol" takes his seat

const CAST: StartCardProps['cast'] = {
    left: { name: 'Ana', team: 'B' },
    partner: { name: 'Mara', team: 'A' },
    right: { name: 'Ivo', team: 'B' },
    me: { name: 'Stipe', team: 'A' },
}

function renderStart(onStart = vi.fn(), compact?: boolean) {
    return render(<StartCard onStart={onStart} exit={{ line: 'Back to the start page', onExit: vi.fn() }} cast={CAST} compact={compact} />)
}

const table = () => screen.getByTestId('guide-table')
const plates = () => [...table().querySelectorAll<HTMLElement>('.board-seat__name')]
const plate = (name: string) => plates().find((one) => one.querySelector('.board-seat__label')!.textContent === name)!

describe('the start card sits at the table (S8)', () => {
    test('the cast plates in their team colours, by their seats: Mara across, Ana left, Ivo right, Stipe in mine', () => {
        renderStart()
        expect(plates().map((one) => [one.dataset.position, one.querySelector('.board-seat__label')!.textContent])).toEqual([
            ['partner', 'Mara'], ['left', 'Ana'], ['right', 'Ivo'], ['me', 'Stipe'],
        ])
        // the board's plate: ink, notched, its team's square before the name
        expect(plate('Mara').querySelector('.board-seat__team')).toHaveClass('bg-team-a')
        expect(plate('Ana').querySelector('.board-seat__team')).toHaveClass('bg-team-b')
        expect(plate('Ivo').querySelector('.board-seat__team')).toHaveClass('bg-team-b')
        expect(plate('Mara')).toHaveClass('notch', 't-footnote', 'font-semibold')
        // around a patch of felt: a table
        expect(table().querySelector('.felt')).not.toBeNull()
    })

    test('the table has no empty side (editor 17): the bottom side holds Stipe\'s plate and the D chip', () => {
        renderStart()
        const felt = table().querySelector<HTMLElement>('.felt')!
        const stipe = plate('Stipe')
        // under the felt, in its column: the table's bottom side, nearest the button that takes his seat
        expect(felt).toHaveClass('col-start-2', 'row-start-2')
        expect(stipe).toHaveClass('col-start-2', 'row-start-3', 'justify-self-center')
        // my team's square (A) before his name, and after it the dealer's D as the board draws it: he deals hand 1
        expect(stipe.querySelector('.board-seat__team')).toHaveClass('bg-team-a')
        const dealer = stipe.querySelector('[data-dealer]')!
        expect(dealer).toHaveClass('board-seat__dealer', 'font-pix')
        expect(dealer).toHaveTextContent(/^D$/)
        expect(stipe.lastElementChild).toBe(dealer)
        // the D is his alone
        expect(table().querySelectorAll('[data-dealer]')).toHaveLength(1)
        expect(plate('Mara').querySelector('[data-dealer]')).toBeNull()
    })

    test('the mini felt wears the board felt\'s texture (editor 17): the dither and the arena\'s wash, inside the wooden rim', () => {
        renderStart()
        const felt = table().querySelector<HTMLElement>('.felt')!
        expect(felt).toHaveClass('notch', 'relative')
        // over the dither, the arena's wash in its own values (board.css .board-arena__wash: top light, bottom dark), its
        // vignette scaled to the patch; the wooden rim drawn on it, so the wash doesn't darken the wood
        const wash = felt.querySelector<HTMLElement>('[data-wash]')!
        expect(wash).toHaveClass('absolute', 'inset-0', 'bg-[linear-gradient(180deg,rgb(255_255_255/0.06),rgb(0_0_0/0.28))]')
        expect(wash.className).toContain('shadow-[inset_0_0_0_3px_var(--rim),inset_0_0_8px_3px_rgb(0_0_0/0.4)]')
    })

    test('the table is a picture: inert and hidden from screen readers; the card reads as before', () => {
        renderStart()
        expect(table()).toHaveAttribute('aria-hidden', 'true')
        expect(table()).toHaveAttribute('inert')
        const card = screen.getByTestId('guide-start')
        expect(within(card).getByRole('heading', { level: 1, name: en.guide.start.title })).toBeInTheDocument()
        // nothing of the table is a control
        expect(within(card).getAllByRole('button').map((one) => one.textContent)).toEqual(['Take a seat', 'Exit'])
    })

    test('the table sits above the button; Sjedni za stol keeps the focus and starts the hand', () => {
        const onStart = vi.fn()
        renderStart(onStart)
        const take = screen.getByRole('button', { name: 'Take a seat' })
        expect(table().compareDocumentPosition(take) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        expect(screen.getByText(en.guide.start.lead).compareDocumentPosition(table()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        expect(take).toHaveFocus()
        fireEvent.click(take)
        expect(onStart).toHaveBeenCalledTimes(1)
    })

    test('compact (a short landscape window): the title a size down and everything closer, so Exit stays on screen at 667×323', () => {
        const { unmount } = renderStart()
        expect(screen.getByTestId('guide-start')).not.toHaveAttribute('data-compact')
        expect(screen.getByRole('heading', { level: 1 })).toHaveClass('t-display')
        expect(screen.getByTestId('guide-start')).toHaveClass('gap-4', 'p-6')
        unmount()
        renderStart(vi.fn(), true)
        expect(screen.getByTestId('guide-start')).toHaveAttribute('data-compact', 'true')
        expect(screen.getByRole('heading', { level: 1 })).toHaveClass('t-title')
        expect(screen.getByTestId('guide-start')).toHaveClass('gap-2', 'py-3')
        // the table and the ways on are all still there, Stipe's seat too
        expect(table()).toBeInTheDocument()
        expect(plate('Stipe')).toBeInTheDocument()
        expect(screen.getAllByRole('button').map((one) => one.textContent)).toEqual(['Take a seat', 'Exit'])
    })
})
