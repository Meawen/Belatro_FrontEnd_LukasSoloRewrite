import { describe, test, expect, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { en } from '../../i18n/catalog/en'
import { StartCard, type StartCardProps } from './StartCard'

// The start card (redesign §5.2, Task 10b S8): it sits at a table, the cast in their seats around it, and the seat
// "Sjedni za stol" offers is the empty one nearest the learner

const CAST: StartCardProps['cast'] = {
    left: { name: 'Ana', team: 'B' },
    partner: { name: 'Mara', team: 'A' },
    right: { name: 'Ivo', team: 'B' },
}

function renderStart(onStart = vi.fn(), compact?: boolean) {
    return render(<StartCard onStart={onStart} exit={{ line: 'Back to the start page', onExit: vi.fn() }} cast={CAST} compact={compact} />)
}

const table = () => screen.getByTestId('guide-table')
const plate = (name: string) => [...table().querySelectorAll<HTMLElement>('.board-seat__name')].find((one) => one.textContent === name)!

describe('the start card sits at the table (S8)', () => {
    test('the three cast plates in their team colours, by their seats: Mara across, Ana left, Ivo right', () => {
        renderStart()
        expect([...table().querySelectorAll<HTMLElement>('.board-seat__name')].map((one) => [one.dataset.position, one.textContent])).toEqual([
            ['partner', 'Mara'], ['left', 'Ana'], ['right', 'Ivo'],
        ])
        // the board's plate: ink, notched, its team's square before the name
        expect(plate('Mara').querySelector('.board-seat__team')).toHaveClass('bg-team-a')
        expect(plate('Ana').querySelector('.board-seat__team')).toHaveClass('bg-team-b')
        expect(plate('Ivo').querySelector('.board-seat__team')).toHaveClass('bg-team-b')
        expect(plate('Mara')).toHaveClass('notch', 't-footnote', 'font-semibold')
        // around a patch of felt: a table
        expect(table().querySelector('.felt')).not.toBeNull()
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
        expect(screen.getByTestId('guide-start')).toHaveClass('gap-3', 'py-4')
        // the table and the ways on are all still there
        expect(table()).toBeInTheDocument()
        expect(screen.getAllByRole('button').map((one) => one.textContent)).toEqual(['Take a seat', 'Exit'])
    })
})
