import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { act, render, screen } from '@testing-library/react'
import { QueueStatus } from './QueueStatus'
import { useEnhancedRanked } from '../../hooks/useEnhancedRanked'
import type { QueueStatusDTO } from '../../types'
import { setLang } from '../../i18n/lang'

vi.mock('../../hooks/useEnhancedRanked', () => ({ useEnhancedRanked: vi.fn() }))

// Not new URL(…, import.meta.url): Vite rewrites that form into an import (src/test/css.ts)
const queueCss = () => readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'QueueStatus.css'), 'utf8')

const NOW = new Date(2026, 9, 9, 20, 0).getTime()

function queue(isInQueue: boolean, queueStatus: Partial<QueueStatusDTO> | null, queuedSince: number | null = NOW) {
    vi.mocked(useEnhancedRanked).mockReturnValue({
        isInQueue,
        queueStatus: queueStatus && { state: 'IN_QUEUE', estWaitSeconds: 45, queueSize: 3, mmr: 1450, ...queueStatus },
        queuedSince,
    } as never)
}

/** The value shown under a tile's label. */
const tile = (label: string) => screen.getByText(label).nextElementSibling

beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
})
afterEach(() => vi.useRealTimers())

describe('QueueStatus (spec §4.5; US-20)', () => {
    test('while queued: "Searching for a match", the four squares, players in queue, the wait and the time', () => {
        queue(true, { queueSize: 3, estWaitSeconds: 125 })
        render(<QueueStatus />)
        expect(screen.getByText('Finding players…')).toBeInTheDocument()
        expect(document.querySelectorAll('.queue-turn > span')).toHaveLength(4)
        expect(document.querySelector('.queue-turn')).toHaveAttribute('aria-hidden', 'true')
        expect(tile('Players in queue')).toHaveTextContent(/^3$/)
        expect(tile('Estimated wait')).toHaveTextContent(/^2m 5s$/)
        expect(tile('Time in queue')).toHaveTextContent(/^0:00$/)
    })

    test.each([-1, 0])('an estimate of %i reads "Calculating..." (R-47)', (estWaitSeconds) => {
        queue(true, { estWaitSeconds })
        render(<QueueStatus />)
        expect(tile('Estimated wait')).toHaveTextContent(/^Calculating\.\.\.$/)
    })

    test('the time in queue counts up every second from when the tab learned it is queued', () => {
        queue(true, null, NOW - 65_000)
        render(<QueueStatus />)
        expect(tile('Time in queue')).toHaveTextContent(/^1:05$/)
        // before the first status frame the server's numbers are unknown
        expect(tile('Players in queue')).toHaveTextContent(/^—$/)
        expect(tile('Estimated wait')).toHaveTextContent(/^Calculating\.\.\.$/)
        act(() => {
            vi.advanceTimersByTime(1000)
        })
        expect(tile('Time in queue')).toHaveTextContent(/^1:06$/)
    })

    test('while matchmaking is paused, a line under the numbers says the place is kept (capacity spec §8)', () => {
        queue(true, { paused: true })
        const { unmount } = render(<QueueStatus />)
        const line = screen.getByText('New games are paused for a moment. Your place in the queue is kept for up to 10 minutes.')
        expect(line).toHaveClass('t-footnote')
        // under the queue's numbers
        const numbers = screen.getByText('Players in queue').closest('dl') as HTMLElement
        expect(numbers.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
        unmount()

        // an older backend sends no flag, and a frame without it means matchmaking goes on
        for (const status of [{}, { paused: false }]) {
            queue(true, status)
            const view = render(<QueueStatus />)
            expect(screen.queryByText(/New games are paused/)).not.toBeInTheDocument()
            view.unmount()
        }
    })

    test('the paused line is said: its status region is there, empty, before the flag turns on (WCAG 4.1.3; US-12)', () => {
        queue(true, { paused: false })
        const { rerender } = render(<QueueStatus />)
        const region = screen.getByRole('status')
        expect(region).toBeEmptyDOMElement()
        queue(true, { paused: true })
        rerender(<QueueStatus />)
        // the same region, still mounted: only its text came
        expect(screen.getByRole('status')).toBe(region)
        expect(region).toHaveTextContent(/^New games are paused for a moment\. Your place in the queue is kept for up to 10 minutes\.$/)
        queue(true, { paused: false })
        rerender(<QueueStatus />)
        expect(screen.getByRole('status')).toBe(region)
        expect(region).toBeEmptyDOMElement()
    })

    // today's idle and connecting lines ("Ready to queue when you are!", "Establishing connection...") go
    test('nothing while not queued', () => {
        queue(false, null, null)
        const { container } = render(<QueueStatus />)
        expect(container).toBeEmptyDOMElement()
    })

    test('the squares light in turn by opacity alone and stand still under reduced motion (spec §3.1 rule 5)', () => {
        const css = queueCss()
        expect(css).toMatch(/\.queue-turn > span \{[^}]*animation: queue-turn 1s step-end infinite;/)
        expect(css).toMatch(/@keyframes queue-turn \{\s*0% \{\s*opacity: 1;\s*\}\s*25%,\s*100% \{\s*opacity: 0\.25;\s*\}\s*\}/)
        expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.queue-turn > span \{\s*animation: none;/)
    })

    test("the squares take the four suits' colours in the order they light: Herc, Karo, Pik, Tref (owner, 2026-10-10)", () => {
        const css = queueCss()
        expect(css).toMatch(/\.queue-turn > span \{[^}]*background: var\(--suit-herc\);/)
        expect(css).toMatch(/\.queue-turn > span:nth-child\(2\) \{[^}]*background: var\(--suit-karo\);/)
        expect(css).toMatch(/\.queue-turn > span:nth-child\(3\) \{[^}]*background: var\(--suit-pik\);/)
        expect(css).toMatch(/\.queue-turn > span:nth-child\(4\) \{[^}]*background: var\(--suit-tref\);/)
    })
})

describe('QueueStatus in Croatian (open beta §1.1, §1.4)', () => {
    afterEach(() => setLang('en'))

    test('in Croatian: the search line, the tiles and the wait', () => {
        setLang('hr')
        queue(true, { queueSize: 3, estWaitSeconds: 125 })
        const first = render(<QueueStatus />)
        expect(screen.getByText('Tražimo ti pajdaše…')).toBeInTheDocument()
        expect(tile('Igrača traži partiju')).toHaveTextContent(/^3$/)
        expect(tile('Procijenjeno čekanje')).toHaveTextContent(/^2 min 5 s$/)
        expect(tile('Čekaš već')).toHaveTextContent(/^0:00$/)
        first.unmount()
        queue(true, { paused: true })
        const paused = render(<QueueStatus />)
        expect(screen.getByText('Nove partije su na kratkoj pauzi. Tvoje mjesto u redu čuva se do 10 minuta.')).toBeInTheDocument()
        paused.unmount()
        for (const [estWaitSeconds, shown] of [[45, /^45 s$/], [120, /^2 min$/], [-1, /^Računamo…$/]] as const) {
            queue(true, { estWaitSeconds })
            const view = render(<QueueStatus />)
            expect(tile('Procijenjeno čekanje')).toHaveTextContent(shown)
            view.unmount()
        }
    })
})
