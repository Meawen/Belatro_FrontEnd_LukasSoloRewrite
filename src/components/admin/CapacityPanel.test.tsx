import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CapacityPanel } from './CapacityPanel'
import { ApiError } from '../../services/api'
import { setLang } from '../../i18n/lang'
import type { CapacityStatus } from '../../types/capacity'

// capacity spec §6 (B7): GET /admin/capacity, PUT /admin/capacity/new-games and /limits; their requests are capacityService.test's
const capacity = vi.hoisted(() => ({ getCapacity: vi.fn(), setNewGames: vi.fn(), setLimits: vi.fn() }))
vi.mock('../../services/capacityService', () => ({ capacityService: capacity }))

const STATUS: CapacityStatus = {
    newGames: 'OPEN', botGames: 4, botGameCeiling: 5, guestGames: 2, guestShare: 3, tables: 1, tableCap: 5,
    load: 'NORMAL', latenessMs: 12, cpuLowerMs: 250, cpuHigherMs: 1000, guestGamesCutToday: 2, autoPausesToday: 0,
}

/** A tile's number: the <dd> beside its <dt> label (StatTile's markup). */
const tile = (label: string) => screen.getByText(label, { selector: 'dt' }).nextElementSibling?.textContent

/** The six tiles as [label, value], in the page's order. */
const tiles = () => [...screen.getByRole('heading', { level: 2, name: 'New games' }).closest('section')!.querySelectorAll('dt')]
    .map((dt) => [dt.textContent, dt.nextElementSibling?.textContent])

/** The switch's three buttons as [label, pressed]. */
const positions = () => within(screen.getByRole('group', { name: 'New games' })).getAllByRole('button')
    .map((button) => [button.textContent, button.getAttribute('aria-pressed')])

const FIELDS = ['Bot games at once', 'Of those, guests', 'Tables playing at once', 'Lower CPU level (ms late)', 'Higher CPU level (ms late)']

/** The limits form's five fields as [label, text]. */
const fields = () => FIELDS.map((label) => [label, (screen.getByLabelText(label) as HTMLInputElement).value])

/** A promise the test settles itself. */
function deferred<T>() {
    let resolve!: (value: T) => void
    const promise = new Promise<T>((done) => { resolve = done })
    return { promise, resolve }
}

beforeEach(() => {
    vi.clearAllMocks()
    capacity.getCapacity.mockResolvedValue(STATUS)
})
afterEach(() => setLang('en'))

describe('CapacityPanel: New games on /admin (capacity spec §6)', () => {
    test("showsTheSwitchAndTiles: the switch at the server's position, the six tiles and the five limits", async () => {
        render(<CapacityPanel />)
        expect(await screen.findByRole('heading', { level: 2, name: 'New games' })).toBeInTheDocument()
        expect(screen.getByText('Running games always finish. "Accounts only" stops new guest games; "Paused" stops every new game.')).toBeInTheDocument()
        expect(positions()).toEqual([['Open', 'true'], ['Accounts only', 'false'], ['Paused', 'false']])
        expect(tiles()).toEqual([
            ['Bot games now', '4 / 5'],
            ['Held by guests', '2 / 3'],
            ['Tables playing', '1 / 5'],
            ['CPU: 12 ms late', 'Normal'],
            ['Guest games cut today', '2'],
            ['Automatic pauses today', '0'],
        ])
        expect(fields()).toEqual([
            ['Bot games at once', '5'],
            ['Of those, guests', '3'],
            ['Tables playing at once', '5'],
            ['Lower CPU level (ms late)', '250'],
            ['Higher CPU level (ms late)', '1000'],
        ])
        expect(screen.getByLabelText('Bot games at once')).toHaveAttribute('inputmode', 'numeric')
        expect(screen.getByRole('button', { name: 'Save limits' })).toBeInTheDocument()
        expect(capacity.getCapacity).toHaveBeenCalledTimes(1)
    })

    test('choosingPausedCallsSetNewGamesAndShowsTheResult: the switch moves on the answer; typed limits stay', async () => {
        const answer = deferred<CapacityStatus>()
        capacity.setNewGames.mockReturnValue(answer.promise)
        const user = userEvent.setup()
        render(<CapacityPanel />)
        const ceiling = await screen.findByLabelText('Bot games at once')
        await user.clear(ceiling)
        await user.type(ceiling, '7')
        await user.click(screen.getByRole('button', { name: 'Paused' }))
        expect(capacity.setNewGames).toHaveBeenCalledWith('PAUSED')
        // the switch shows the server's position, not a guess
        expect(positions()).toEqual([['Open', 'true'], ['Accounts only', 'false'], ['Paused', 'false']])
        answer.resolve({ ...STATUS, newGames: 'PAUSED', botGames: 3 })
        expect(await screen.findByRole('button', { name: 'Paused', pressed: true })).toBeInTheDocument()
        expect(positions()).toEqual([['Open', 'false'], ['Accounts only', 'false'], ['Paused', 'true']])
        expect(tile('Bot games now')).toBe('3 / 5')
        // the switch's answer doesn't overwrite limits being typed
        expect(ceiling).toHaveValue('7')
        expect(capacity.setNewGames).toHaveBeenCalledTimes(1)
        expect(capacity.setLimits).not.toHaveBeenCalled()
    })

    test('while a press is being saved: "Saving…" under the switch and the group busy; both go with the answer', async () => {
        const answer = deferred<CapacityStatus>()
        capacity.setNewGames.mockReturnValue(answer.promise)
        const user = userEvent.setup()
        render(<CapacityPanel />)
        const group = await screen.findByRole('group', { name: 'New games' })
        // there before the press (the form's "Limits saved." isn't), so a screen reader says it
        const saving = screen.getByRole('status')
        expect(saving).toBeEmptyDOMElement()
        expect(group).not.toHaveAttribute('aria-busy')
        await user.click(screen.getByRole('button', { name: 'Paused' }))
        expect(saving).toHaveTextContent(/^Saving…$/)
        expect(group).toHaveAttribute('aria-busy', 'true')
        // a second press meanwhile goes nowhere, and the line says why
        await user.click(screen.getByRole('button', { name: 'Accounts only' }))
        expect(capacity.setNewGames).toHaveBeenCalledTimes(1)
        answer.resolve({ ...STATUS, newGames: 'PAUSED' })
        expect(await screen.findByRole('button', { name: 'Paused', pressed: true })).toBeInTheDocument()
        expect(saving).toBeEmptyDOMElement()
        expect(group).not.toHaveAttribute('aria-busy')
    })

    test("a failed switch says so, and the switch stays where the server has it", async () => {
        capacity.setNewGames
            .mockRejectedValueOnce(new ApiError({ status: 0, message: 'Failed to fetch' }))
            .mockResolvedValueOnce({ ...STATUS, newGames: 'ACCOUNTS_ONLY' })
        const user = userEvent.setup()
        render(<CapacityPanel />)
        await user.click(await screen.findByRole('button', { name: 'Accounts only' }))
        expect(await screen.findByRole('alert')).toHaveTextContent("That change wasn't saved. Try again.")
        expect(screen.queryByText('Failed to fetch')).not.toBeInTheDocument()
        expect(positions()).toEqual([['Open', 'true'], ['Accounts only', 'false'], ['Paused', 'false']])
        // a second press goes out and clears the line
        await user.click(screen.getByRole('button', { name: 'Accounts only' }))
        expect(await screen.findByRole('button', { name: 'Accounts only', pressed: true })).toBeInTheDocument()
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })

    test('savingLimitsSendsAllFive: the five numbers go out together, and the answer fills the tiles and fields', async () => {
        capacity.setLimits.mockResolvedValue({ ...STATUS, botGameCeiling: 6, guestShare: 4, tableCap: 8, cpuLowerMs: 300, cpuHigherMs: 1200 })
        const user = userEvent.setup()
        render(<CapacityPanel />)
        await screen.findByLabelText('Bot games at once')
        for (const [label, typed] of [['Bot games at once', '6'], ['Of those, guests', '4'], ['Tables playing at once', '8'], ['Lower CPU level (ms late)', '300'], ['Higher CPU level (ms late)', '1200']]) {
            await user.clear(screen.getByLabelText(label))
            await user.type(screen.getByLabelText(label), typed)
        }
        await user.click(screen.getByRole('button', { name: 'Save limits' }))
        expect(capacity.setLimits).toHaveBeenCalledTimes(1)
        expect(capacity.setLimits).toHaveBeenCalledWith({ botGameCeiling: 6, guestShare: 4, tableCap: 8, cpuLowerMs: 300, cpuHigherMs: 1200 })
        expect(await screen.findByText('Limits saved.')).toHaveAttribute('role', 'status')
        expect(tile('Bot games now')).toBe('4 / 6')
        expect(tile('Held by guests')).toBe('2 / 4')
        expect(tile('Tables playing')).toBe('1 / 8')
        expect(fields()).toEqual([
            ['Bot games at once', '6'],
            ['Of those, guests', '4'],
            ['Tables playing at once', '8'],
            ['Lower CPU level (ms late)', '300'],
            ['Higher CPU level (ms late)', '1200'],
        ])
        // typing again clears the saved line
        await user.type(screen.getByLabelText('Tables playing at once'), '1')
        expect(screen.queryByText('Limits saved.')).not.toBeInTheDocument()
    })

    test("a400ShowsBadLimitsAndKeepsTheForm: the server's CAPACITY_LIMITS_INVALID line, the typed limits kept, nothing changed; a failed save says try again", async () => {
        capacity.setLimits
            .mockRejectedValueOnce(new ApiError({ status: 400, message: 'The guest share cannot be more than the bot-game ceiling', code: 'CAPACITY_LIMITS_INVALID' }))
            .mockRejectedValueOnce(new ApiError({ status: 503, message: 'Service Unavailable' }))
        const user = userEvent.setup()
        render(<CapacityPanel />)
        const share = await screen.findByLabelText('Of those, guests')
        await user.clear(share)
        await user.type(share, '9')
        await user.click(screen.getByRole('button', { name: 'Save limits' }))
        expect(capacity.setLimits).toHaveBeenCalledWith({ botGameCeiling: 5, guestShare: 9, tableCap: 5, cpuLowerMs: 250, cpuHigherMs: 1000 })
        expect(await screen.findByRole('alert')).toHaveTextContent("Those limits don't fit together. Check them and save again.")
        expect(share).toHaveValue('9')
        expect(tile('Held by guests')).toBe('2 / 3')
        expect(screen.queryByText('Limits saved.')).not.toBeInTheDocument()
        await user.click(screen.getByRole('button', { name: 'Save limits' }))
        expect(await screen.findByText("The limits weren't saved. Try again.")).toBeInTheDocument()
        expect(screen.queryByText('Service Unavailable')).not.toBeInTheDocument()
        expect(share).toHaveValue('9')
    })

    test("a field that isn't a whole number is marked and nothing is sent; a guest share of 0 goes out", async () => {
        capacity.setLimits.mockResolvedValue({ ...STATUS, guestShare: 0 })
        const user = userEvent.setup()
        render(<CapacityPanel />)
        const share = await screen.findByLabelText('Of those, guests')
        for (const typed of ['', '-1', '2.5', 'abc', '1234567890']) {
            await user.clear(share)
            if (typed) await user.type(share, typed)
            await user.click(screen.getByRole('button', { name: 'Save limits' }))
            expect(share, typed).toHaveAccessibleDescription('Type a whole number.')
            expect(screen.getByLabelText('Bot games at once'), typed).not.toHaveAttribute('aria-invalid')
        }
        expect(capacity.setLimits).not.toHaveBeenCalled()
        await user.clear(share)
        await user.type(share, '0')
        expect(share).not.toHaveAttribute('aria-invalid')
        await user.click(screen.getByRole('button', { name: 'Save limits' }))
        expect(capacity.setLimits).toHaveBeenCalledWith({ botGameCeiling: 5, guestShare: 0, tableCap: 5, cpuLowerMs: 250, cpuHigherMs: 1000 })
        expect(await screen.findByText('Limits saved.')).toHaveAttribute('role', 'status')
    })

    test('0 is refused on the client for the ceiling, the table cap and both CPU levels (the server wants 1 or more); the helper says so', async () => {
        const user = userEvent.setup()
        render(<CapacityPanel />)
        await screen.findByLabelText('Bot games at once')
        expect(screen.getByText(/Each is at least 1, except the guests' share, which can be 0\./)).toBeInTheDocument()
        for (const label of ['Bot games at once', 'Tables playing at once', 'Lower CPU level (ms late)', 'Higher CPU level (ms late)']) {
            const field = screen.getByLabelText(label)
            await user.clear(field)
            await user.type(field, '0')
            await user.click(screen.getByRole('button', { name: 'Save limits' }))
            expect(field, label).toHaveAccessibleDescription('Type a whole number, 1 or more.')
            expect(screen.getByLabelText('Of those, guests'), label).not.toHaveAttribute('aria-invalid')
            await user.clear(field)
            await user.type(field, '1')
        }
        expect(capacity.setLimits).not.toHaveBeenCalled()
    })

    test('refreshReloads: Refresh reads the numbers again and keeps the section up meanwhile', async () => {
        const again = deferred<CapacityStatus>()
        capacity.getCapacity.mockResolvedValueOnce(STATUS).mockReturnValueOnce(again.promise)
        const user = userEvent.setup()
        render(<CapacityPanel />)
        await screen.findByRole('heading', { level: 2, name: 'New games' })
        await user.click(screen.getByRole('button', { name: 'Refresh' }))
        expect(capacity.getCapacity).toHaveBeenCalledTimes(2)
        // no loader in place of the section while it reads
        expect(screen.getByRole('heading', { level: 2, name: 'New games' })).toBeInTheDocument()
        again.resolve({ ...STATUS, botGames: 5, load: 'LOWER', latenessMs: 300, autoPausesToday: 1, cpuLowerMs: 260 })
        expect(await screen.findByText('CPU: 300 ms late', { selector: 'dt' })).toBeInTheDocument()
        expect(tiles()).toEqual([
            ['Bot games now', '5 / 5'],
            ['Held by guests', '2 / 3'],
            ['Tables playing', '1 / 5'],
            ['CPU: 300 ms late', 'Lower level'],
            ['Guest games cut today', '2'],
            ['Automatic pauses today', '1'],
        ])
        expect(screen.getByLabelText('Lower CPU level (ms late)')).toHaveValue('260')
    })

    test('a failed Refresh keeps the last numbers, the switch and the limits, with a line under Refresh; the next one clears it', async () => {
        capacity.getCapacity
            .mockResolvedValueOnce(STATUS)
            .mockRejectedValueOnce(new ApiError({ status: 503, message: 'Service Unavailable' }))
            .mockResolvedValueOnce({ ...STATUS, botGames: 5 })
        capacity.setNewGames.mockResolvedValue({ ...STATUS, newGames: 'PAUSED' })
        const user = userEvent.setup()
        render(<CapacityPanel />)
        await screen.findByRole('heading', { level: 2, name: 'New games' })
        const refresh = screen.getByRole('button', { name: 'Refresh' })
        await user.click(refresh)
        const line = await screen.findByRole('alert')
        expect(line).toHaveTextContent("Couldn't refresh the running games. The numbers below may be out of date.")
        expect(screen.queryByText('Service Unavailable')).not.toBeInTheDocument()
        // under Refresh, above the switch
        expect(refresh.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        expect(line.compareDocumentPosition(screen.getByRole('group', { name: 'New games' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        // the first load's error page isn't shown: the last snapshot stays, and works
        expect(screen.queryByText("Couldn't load the running games")).not.toBeInTheDocument()
        expect(tile('Bot games now')).toBe('4 / 5')
        expect(fields()[0]).toEqual(['Bot games at once', '5'])
        await user.click(screen.getByRole('button', { name: 'Paused' }))
        expect(await screen.findByRole('button', { name: 'Paused', pressed: true })).toBeInTheDocument()
        expect(capacity.setNewGames).toHaveBeenCalledWith('PAUSED')
        await user.click(refresh)
        expect(await screen.findByText('5 / 5')).toBeInTheDocument()
        expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })

    test('aLoadFailureShowsRetry: a failed load offers Try again, which loads', async () => {
        capacity.getCapacity.mockRejectedValueOnce(new ApiError({ status: 503, message: 'Service Unavailable' }))
        const user = userEvent.setup()
        render(<CapacityPanel />)
        expect(await screen.findByText("Couldn't load the running games")).toBeInTheDocument()
        expect(screen.queryByText('Service Unavailable')).not.toBeInTheDocument()
        await user.click(screen.getByRole('button', { name: 'Try again' }))
        expect(await screen.findByRole('heading', { level: 2, name: 'New games' })).toBeInTheDocument()
        expect(tile('Bot games now')).toBe('4 / 5')
        expect(capacity.getCapacity).toHaveBeenCalledTimes(2)
    })

    test('in Croatian: the heading, the switch, the tiles and the form', async () => {
        setLang('hr')
        capacity.getCapacity.mockResolvedValue({ ...STATUS, newGames: 'ACCOUNTS_ONLY', load: 'HIGHER', latenessMs: 1250, guestGamesCutToday: 1234 })
        const { unmount } = render(<CapacityPanel />)
        expect(await screen.findByRole('heading', { level: 2, name: 'Nove partije' })).toBeInTheDocument()
        expect(screen.getByText('Partije koje traju uvijek se igraju do kraja. „Samo računi” zaustavlja nove partije gostiju; „Pauza” zaustavlja svaku novu partiju.')).toBeInTheDocument()
        expect(within(screen.getByRole('group', { name: 'Nove partije' })).getAllByRole('button').map((button) => [button.textContent, button.getAttribute('aria-pressed')]))
            .toEqual([['Otvoreno', 'false'], ['Samo računi', 'true'], ['Pauza', 'false']])
        expect(screen.getByText('CPU: kasni 1.250 ms', { selector: 'dt' }).nextElementSibling?.textContent).toBe('Viša razina')
        expect(screen.getByText('Prekinute partije gostiju danas', { selector: 'dt' }).nextElementSibling?.textContent).toBe('1.234')
        expect(screen.getByLabelText('Od toga za goste')).toHaveValue('3')
        expect(screen.getByText(/Svako je najmanje 1, osim udjela gostiju, koji smije biti i 0\./)).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Spremi ograničenja' })).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'Osvježi' })).toBeInTheDocument()
        // gone before the language is reset after the test
        unmount()
    })
})
