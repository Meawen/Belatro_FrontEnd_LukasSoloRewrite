import { describe, test, expect, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MotionProvider } from '../../motion/MotionProvider'
import { DeckGrid } from './DeckGrid'

// Škola bele's deck (redesign §5.8): 32 slots, a row per suit and a column per rank, so its shape teaches the deck. The
// board shows it compact and display-only; the finish shows each card's face, every slot a button

const SUITS = ['HERC', 'KARA', 'PIK', 'TREF']
const RANKS = ['SEDMICA', 'OSMICA', 'DEVETKA', 'DESETKA', 'DECKO', 'BABA', 'KRALJ', 'AS']
const slots = () => [...document.querySelectorAll<HTMLElement>('[data-slot]')]
const ids = (elements: HTMLElement[]) => elements.map((one) => one.dataset.slot)

describe('DeckGrid (Škola bele redesign §5.8)', () => {
    test('32 slots in suit rows (Herc, Karo, Pik, Tref) and rank columns (7 to As)', () => {
        render(<MotionProvider><DeckGrid cards={[]} trump={null} size="compact" /></MotionProvider>)
        expect(slots()).toHaveLength(32)
        expect(ids(slots())).toEqual(SUITS.flatMap((suit) => RANKS.map((rank) => `${suit}-${rank}`)))
        // a row per suit, its eight slots in rank order
        const rows = [...document.querySelectorAll<HTMLElement>('[data-row]')]
        expect(rows.map((row) => row.dataset.row)).toEqual(SUITS)
        rows.forEach((row, i) => expect(ids([...row.querySelectorAll<HTMLElement>('[data-slot]')])).toEqual(RANKS.map((rank) => `${SUITS[i]}-${rank}`)))
    })

    test('data-got on exactly the given cards; the trump row is marked', () => {
        const cards = ['HERC-AS', 'KARA-SEDMICA', 'TREF-DECKO', 'PIK-DESETKA']
        render(<MotionProvider><DeckGrid cards={cards} trump="HERC" size="compact" /></MotionProvider>)
        expect(ids(slots().filter((one) => one.hasAttribute('data-got'))).sort()).toEqual([...cards].sort())
        expect([...document.querySelectorAll<HTMLElement>('[data-row][data-trump]')].map((row) => row.dataset.row)).toEqual(['HERC'])
    })

    test('compact: display-only, no buttons, hidden from screen readers (the board says the count)', () => {
        const { container } = render(<MotionProvider><DeckGrid cards={['HERC-AS']} trump={null} size="compact" onPick={vi.fn()} /></MotionProvider>)
        expect(screen.queryAllByRole('button')).toHaveLength(0)
        expect(container.querySelector('[data-size="compact"]')).toHaveAttribute('aria-hidden', 'true')
        // 9 × 12 slots, 2 apart (spec §5.8)
        expect(slots()[0]).toHaveClass('w-[9px]', 'h-[12px]')
        expect(container.querySelector('[data-size="compact"]')).toHaveClass('gap-[2px]')
    })

    test('compact (editor review S6): a filled slot has a 1-px highlight of --text at 40% inside its ink edge, so a dark suit (Pik) reads as filled', () => {
        render(<MotionProvider><DeckGrid cards={['PIK-AS', 'HERC-AS']} trump="HERC" size="compact" /></MotionProvider>)
        const fills = [...document.querySelectorAll<HTMLElement>('[data-fill]')]
        expect(fills.map((fill) => fill.parentElement!.dataset.slot).sort()).toEqual(['HERC-AS', 'PIK-AS'])
        fills.forEach((fill) => expect(fill, fill.parentElement!.dataset.slot).toHaveClass(
            'shadow-[inset_0_0_0_1px_var(--ink),inset_0_0_0_2px_color-mix(in_srgb,var(--text)_40%,transparent)]',
        ))
        expect(document.querySelector('[data-slot="PIK-AS"] [data-fill]')).toHaveClass('bg-suit-pik')
        // an empty slot keeps its ink edge alone
        expect(document.querySelector('[data-slot="PIK-SEDMICA"]')).toHaveClass('shadow-[inset_0_0_0_1px_var(--ink)]')
        expect(document.querySelector('[data-slot="PIK-SEDMICA"] [data-fill]')).toBeNull()
    })

    test('large (editor 14): a filled slot has S6\'s light inner edge too, so filled Pik reads apart from an empty slot on desktop', () => {
        render(<MotionProvider><DeckGrid cards={['PIK-AS']} trump="HERC" size="large" /></MotionProvider>)
        const fill = document.querySelector('[data-slot="PIK-AS"] [data-fill]')
        expect(fill).toHaveClass('shadow-[inset_0_0_0_1px_var(--ink),inset_0_0_0_2px_color-mix(in_srgb,var(--text)_40%,transparent)]', 'bg-suit-pik')
    })

    test.each(['compact', 'large'] as const)('R76: on the board\'s deck (%s) an empty slot is opaque, a well of --surface-3 in its ink edge: no felt, card back or particle shows through it', (size) => {
        render(<MotionProvider><DeckGrid cards={['HERC-AS']} trump="HERC" size={size} /></MotionProvider>)
        const empty = document.querySelector<HTMLElement>('[data-slot="PIK-SEDMICA"]')!
        expect(empty).toHaveClass('bg-surface-3', 'shadow-[inset_0_0_0_1px_var(--ink)]')
        // no translucent fill: no colour class with an alpha (bg-…/NN)
        expect(empty.className).not.toMatch(/\bbg-[\w-]+\/\d+/)
    })

    test('the finish\'s slots keep their ink at 55 % under each face (its deck is whole: no slot of it is ever empty)', () => {
        const all = SUITS.flatMap((suit) => RANKS.map((rank) => `${suit}-${rank}`))
        render(<MotionProvider><DeckGrid cards={all} trump="HERC" size="finish" onPick={vi.fn()} label="Deck 32 / 32" /></MotionProvider>)
        expect(slots()[0]).toHaveClass('bg-ink/55')
    })

    test('large with onPick: 32 buttons named by card; a press picks it; the picked one is pressed', () => {
        const onPick = vi.fn()
        const all = SUITS.flatMap((suit) => RANKS.map((rank) => `${suit}-${rank}`))
        const { rerender } = render(<MotionProvider><DeckGrid cards={all} trump="HERC" size="large" onPick={onPick} /></MotionProvider>)
        const buttons = screen.getAllByRole('button')
        expect(buttons).toHaveLength(32)
        expect(buttons[0]).toHaveAccessibleName('7 Herc')
        expect(buttons[7]).toHaveAccessibleName('As Herc')
        expect(buttons[31]).toHaveAccessibleName('As Tref')
        // 14 × 19 slots
        expect(slots()[0]).toHaveClass('w-[14px]', 'h-[19px]')
        fireEvent.click(screen.getByRole('button', { name: 'Decko Herc' }))
        expect(onPick).toHaveBeenCalledWith('HERC-DECKO')
        buttons.forEach((one) => expect(one).toHaveAttribute('aria-pressed', 'false'))
        rerender(<MotionProvider><DeckGrid cards={all} trump="HERC" size="large" onPick={onPick} picked="HERC-DECKO" /></MotionProvider>)
        expect(screen.getByRole('button', { name: 'Decko Herc' })).toHaveAttribute('aria-pressed', 'true')
        expect(screen.getAllByRole('button', { pressed: true })).toHaveLength(1)
    })

    test('finish (spec §5.9): each slot shows its card\'s face, 30 wide, in a group of 32 buttons named by its label', () => {
        const onPick = vi.fn()
        const all = SUITS.flatMap((suit) => RANKS.map((rank) => `${suit}-${rank}`))
        render(<MotionProvider><DeckGrid cards={all} trump="HERC" size="finish" onPick={onPick} picked="KARA-AS" label="Deck 32 / 32" /></MotionProvider>)
        const group = screen.getByRole('group', { name: 'Deck 32 / 32' })
        const buttons = within(group).getAllByRole('button')
        expect(buttons).toHaveLength(32)
        expect(buttons[4]).toHaveAccessibleName('Decko Herc')
        // a face, not a suit block: the card art at exactly the slot's width (its name is the button's)
        buttons.forEach((one) => {
            const face = one.querySelector<HTMLElement>('[data-fill] .ui-card')
            expect(face, one.dataset.slot).not.toBeNull()
            expect(face!.style.width).toBe('30px')
            expect(one.querySelector('[data-fill]')).not.toHaveClass('bg-suit-herc', 'bg-suit-karo', 'bg-suit-pik', 'bg-suit-tref')
        })
        expect(slots()[0]).toHaveClass('w-[30px]', 'aspect-[71/95]')
        expect(screen.getByRole('button', { name: 'As Karo' })).toHaveAttribute('aria-pressed', 'true')
        fireEvent.click(screen.getByRole('button', { name: '9 Pik' }))
        expect(onPick).toHaveBeenCalledWith('PIK-DEVETKA')
        // the trump row is marked, as on the board
        expect([...document.querySelectorAll<HTMLElement>('[data-row][data-trump]')].map((row) => row.dataset.row)).toEqual(['HERC'])
    })

    test('large without onPick has no buttons', () => {
        render(<MotionProvider><DeckGrid cards={['HERC-AS']} trump={null} size="large" /></MotionProvider>)
        expect(screen.queryAllByRole('button')).toHaveLength(0)
        expect(slots()).toHaveLength(32)
    })

    test('finishLarge (Task 10b, S1): the finish\'s faces 44 wide off a phone, 3 apart, still buttons', () => {
        const all = SUITS.flatMap((suit) => RANKS.map((rank) => `${suit}-${rank}`))
        render(<MotionProvider><DeckGrid cards={all} trump="HERC" size="finishLarge" onPick={vi.fn()} label="Deck 32 / 32" /></MotionProvider>)
        const buttons = within(screen.getByRole('group', { name: 'Deck 32 / 32' })).getAllByRole('button')
        expect(buttons).toHaveLength(32)
        buttons.forEach((one) => expect(one.querySelector<HTMLElement>('[data-fill] .ui-card')!.style.width, one.dataset.slot).toBe('44px'))
        expect(slots()[0]).toHaveClass('w-[44px]', 'aspect-[71/95]')
        expect(document.querySelector('[data-size="finishLarge"]')).toHaveClass('gap-[3px]')
    })

    test('row labels (Task 10b, M3): each suit row starts with its suit\'s icon, and the trump row has its tag over it', () => {
        const all = SUITS.flatMap((suit) => RANKS.map((rank) => `${suit}-${rank}`))
        render(<MotionProvider><DeckGrid cards={all} trump="KARA" size="finish" onPick={vi.fn()} label="Deck 32 / 32" rowLabels={{ trump: 'trump' }} /></MotionProvider>)
        const rows = [...document.querySelectorAll<HTMLElement>('[data-row]')]
        rows.forEach((row) => {
            // the icon first, before the eight slots; decorative (the buttons name their cards)
            const label = row.firstElementChild as HTMLElement
            expect(label, row.dataset.row).toHaveAttribute('data-label', row.dataset.row)
            expect(label.querySelector('img'), row.dataset.row).toHaveAttribute('src', expect.stringContaining(`${row.dataset.row!.toLowerCase()}Icon.png`))
            expect(label).toHaveAttribute('aria-hidden', 'true')
            expect(row.querySelectorAll('[data-slot]')).toHaveLength(8)
        })
        // one tag, in the accent, right over the trump row; it is read with the deck (the group's first words)
        const tags = [...document.querySelectorAll<HTMLElement>('[data-trump-tag]')]
        expect(tags).toHaveLength(1)
        expect(tags[0].nextElementSibling).toBe(rows[1])
        expect(tags[0]).toHaveTextContent(/^trump$/)
        expect(tags[0].querySelector('.ui-tag')).toHaveClass('bg-accent', 'text-ink')
        expect(within(screen.getByRole('group', { name: 'Deck 32 / 32' })).getByText('trump')).toBeInTheDocument()
        // the 32 buttons stay what they were
        expect(screen.getAllByRole('button')).toHaveLength(32)
    })

    test('no row labels without rowLabels: the board\'s decks look as before (G6)', () => {
        render(<MotionProvider><DeckGrid cards={[]} trump="HERC" size="compact" /></MotionProvider>)
        expect(document.querySelectorAll('[data-label], [data-trump-tag], img')).toHaveLength(0)
        document.querySelectorAll<HTMLElement>('[data-row]').forEach((row) => expect(row.firstElementChild).toHaveAttribute('data-slot'))
    })

    describe('final review M4: the finish\'s grid is one tab stop, the arrows move in it', () => {
        const ALL = SUITS.flatMap((suit) => RANKS.map((rank) => `${suit}-${rank}`))
        const stops = () => screen.getAllByRole('button').filter((one) => one.tabIndex === 0)
        const slot = (name: string) => screen.getByRole('button', { name })

        test('one slot takes Tab: the picked one, else the first; the others are reached by the arrows, not by Tab', () => {
            const { rerender } = render(<MotionProvider><DeckGrid cards={ALL} trump="HERC" size="finish" onPick={vi.fn()} label="Deck 32 / 32" /></MotionProvider>)
            expect(stops()).toEqual([slot('7 Herc')])
            screen.getAllByRole('button').filter((one) => one !== slot('7 Herc')).forEach((one) => expect(one).toHaveAttribute('tabindex', '-1'))
            rerender(<MotionProvider><DeckGrid cards={ALL} trump="HERC" size="finish" onPick={vi.fn()} picked="HERC-DECKO" label="Deck 32 / 32" /></MotionProvider>)
            expect(stops()).toEqual([slot('Decko Herc')])
        })

        test('the arrows move focus along a row and between the suits\' rows, Home and End to a row\'s ends; the tab stop follows; Enter and Space pick as before', async () => {
            const user = userEvent.setup()
            const onPick = vi.fn()
            render(<MotionProvider><DeckGrid cards={ALL} trump="HERC" size="finish" onPick={onPick} picked="HERC-DECKO" label="Deck 32 / 32" /></MotionProvider>)
            slot('Decko Herc').focus()
            await user.keyboard('{ArrowRight}')
            expect(slot('Baba Herc')).toHaveFocus()
            await user.keyboard('{ArrowDown}')
            expect(slot('Baba Karo')).toHaveFocus()
            await user.keyboard('{ArrowLeft}{ArrowLeft}')
            expect(slot('10 Karo')).toHaveFocus()
            await user.keyboard('{ArrowUp}')
            expect(slot('10 Herc')).toHaveFocus()
            expect(stops()).toEqual([slot('10 Herc')])
            await user.keyboard('{End}')
            expect(slot('As Herc')).toHaveFocus()
            // a row's end goes on into the next row, and the grid's ends stop there
            await user.keyboard('{ArrowRight}')
            expect(slot('7 Karo')).toHaveFocus()
            await user.keyboard('{Home}{ArrowLeft}')
            expect(slot('As Herc')).toHaveFocus()
            await user.keyboard('{ArrowUp}')
            expect(slot('As Herc')).toHaveFocus()
            expect(onPick).not.toHaveBeenCalled()
            await user.keyboard('{Enter}')
            expect(onPick).toHaveBeenLastCalledWith('HERC-AS')
            await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown} ')
            expect(slot('As Tref')).toHaveFocus()
            expect(onPick).toHaveBeenLastCalledWith('TREF-AS')
            await user.keyboard('{ArrowDown}{ArrowRight}')
            expect(slot('As Tref')).toHaveFocus()
        })

        test.each(['compact', 'large'] as const)('the board\'s deck (%s, no onPick) has no tab stop at all, as before', (size) => {
            const { container } = render(<MotionProvider><DeckGrid cards={ALL} trump="HERC" size={size} /></MotionProvider>)
            expect(container.querySelectorAll('button, [tabindex]')).toHaveLength(0)
        })
    })
})
