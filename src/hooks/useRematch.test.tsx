import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import type { RematchFrame } from '../types/game'

const ws = vi.hoisted(() => ({
    options: {} as { onRematchUpdate?: (frame: RematchFrame) => void },
    subscribeToRematch: vi.fn(),
    unsubscribeFromRematch: vi.fn(),
    voteRematch: vi.fn(() => true),
    declineRematch: vi.fn(() => true),
}))
vi.mock('./useGameWebSocket', () => ({
    useGameWebSocket: (options: typeof ws.options) => {
        ws.options = options
        return {
            subscribeToRematch: ws.subscribeToRematch,
            unsubscribeFromRematch: ws.unsubscribeFromRematch,
            voteRematch: ws.voteRematch,
            declineRematch: ws.declineRematch,
        }
    },
}))
const router = vi.hoisted(() => ({ navigate: vi.fn() }))
vi.mock('react-router-dom', () => ({ useNavigate: () => router.navigate }))

import { useRematch } from './useRematch'

beforeEach(() => {
    vi.clearAllMocks()
    ws.options = {}
})
afterEach(() => vi.useRealTimers())

describe('useRematch (R-45)', () => {
    test('while the game runs: no rematch channel and no clock', () => {
        vi.useFakeTimers()
        const { result } = renderHook(() => useRematch('g1', false))
        expect(ws.subscribeToRematch).not.toHaveBeenCalled()
        act(() => { vi.advanceTimersByTime(3 * 60_000) })
        expect(result.current.expired).toBe(false)
    })

    test('game over: it listens on the rematch channel, and Play again sends the vote', () => {
        const { result, unmount } = renderHook(() => useRematch('g1', true))
        expect(ws.subscribeToRematch).toHaveBeenCalledWith('g1')
        act(() => result.current.playAgain())
        expect(ws.voteRematch).toHaveBeenCalledWith('g1')
        unmount()
        expect(ws.unsubscribeFromRematch).toHaveBeenCalledWith('g1')
    })

    // R29: with bots at the table a second vote started a second rematch
    test('one vote per game: a second Play again sends no second vote', () => {
        const { result } = renderHook(() => useRematch('g1', true))
        expect(result.current.voted).toBe(false)
        act(() => result.current.playAgain())
        expect(result.current.voted).toBe(true)
        act(() => result.current.playAgain())
        expect(ws.voteRematch).toHaveBeenCalledTimes(1)
    })

    test('two taps before a render still send one vote (R29)', () => {
        const { result } = renderHook(() => useRematch('g1', true))
        act(() => {
            result.current.playAgain()
            result.current.playAgain()
        })
        expect(ws.voteRematch).toHaveBeenCalledTimes(1)
    })

    test('a vote the socket could not send leaves Play again open for another try (R29)', () => {
        ws.voteRematch.mockReturnValueOnce(false)
        const { result } = renderHook(() => useRematch('g1', true))
        act(() => result.current.playAgain())
        expect(result.current.voted).toBe(false)
        act(() => result.current.playAgain())
        expect(ws.voteRematch).toHaveBeenCalledTimes(2)
        expect(result.current.voted).toBe(true)
    })

    test('VOTE frames give the count', () => {
        const { result } = renderHook(() => useRematch('g1', true))
        expect(result.current.votes).toBe(0)
        act(() => ws.options.onRematchUpdate?.({ type: 'VOTE', accepted: ['alice', 'carol'] }))
        expect(result.current.votes).toBe(2)
    })

    test('START takes the seat to the new game, replacing the old one in history', () => {
        renderHook(() => useRematch('g1', true))
        act(() => ws.options.onRematchUpdate?.({ type: 'START', newGameId: 'g2' }))
        expect(router.navigate).toHaveBeenCalledWith('/game/g2', { replace: true })
    })

    test('CANCEL names who left', () => {
        const { result } = renderHook(() => useRematch('g1', true))
        act(() => ws.options.onRematchUpdate?.({ type: 'CANCEL', by: 'bob' }))
        expect(result.current.cancelledBy).toBe('bob')
    })

    // capacity spec §8: the gate refused the new game and the server cleared the votes, so mine can go out again
    test('REFUSED after my vote: why, my vote is off, the count is cleared; the next Play again sends a vote and clears why', () => {
        const { result } = renderHook(() => useRematch('g1', true))
        expect(result.current.refused).toBeNull()
        act(() => result.current.playAgain())
        act(() => ws.options.onRematchUpdate?.({ type: 'VOTE', accepted: ['carol', 'bot-1', 'bot-2', 'bot-3'] }))
        act(() => ws.options.onRematchUpdate?.({ type: 'REFUSED', code: 'NEW_GAMES_PAUSED' }))
        expect(result.current.refused).toBe('newGamesPaused')
        expect(result.current.voted).toBe(false)
        expect(result.current.votes).toBe(0)
        act(() => result.current.playAgain())
        expect(ws.voteRematch).toHaveBeenCalledTimes(2)
        expect(result.current.refused).toBeNull()
        expect(result.current.voted).toBe(true)
        act(() => ws.options.onRematchUpdate?.({ type: 'REFUSED', code: 'GUESTS_PAUSED' }))
        expect(result.current.refused).toBe('guestsPaused')
    })

    test("REFUSED with a code the SPA doesn't know still says why: the paused line, as for NEW_GAMES_PAUSED", () => {
        const { result } = renderHook(() => useRematch('g1', true))
        act(() => result.current.playAgain())
        act(() => ws.options.onRematchUpdate?.({ type: 'REFUSED', code: 'SOME_LATER_GATE' }))
        expect(result.current.refused).toBe('newGamesPaused')
        expect(result.current.voted).toBe(false)
        expect(result.current.votes).toBe(0)
    })

    test('a vote the socket could not send after a refusal keeps the refusal on show', () => {
        const { result } = renderHook(() => useRematch('g1', true))
        act(() => result.current.playAgain())
        act(() => ws.options.onRematchUpdate?.({ type: 'REFUSED', code: 'GUESTS_PAUSED' }))
        ws.voteRematch.mockReturnValueOnce(false)
        act(() => result.current.playAgain())
        expect(result.current.refused).toBe('guestsPaused')
        expect(result.current.voted).toBe(false)
    })

    test('two minutes without a START: expired', () => {
        vi.useFakeTimers()
        const { result } = renderHook(() => useRematch('g1', true))
        act(() => { vi.advanceTimersByTime(119_999) })
        expect(result.current.expired).toBe(false)
        act(() => { vi.advanceTimersByTime(1) })
        expect(result.current.expired).toBe(true)
    })

    test('the game ends while the page is open: the channel opens and the two minutes start then', () => {
        vi.useFakeTimers()
        const { result, rerender } = renderHook(({ offered }) => useRematch('g1', offered), { initialProps: { offered: false } })
        act(() => { vi.advanceTimersByTime(3 * 60_000) })
        expect(ws.subscribeToRematch).not.toHaveBeenCalled()

        rerender({ offered: true })

        expect(ws.subscribeToRematch).toHaveBeenCalledWith('g1')
        act(() => { vi.advanceTimersByTime(119_999) })
        expect(result.current.expired).toBe(false)
        act(() => { vi.advanceTimersByTime(1) })
        expect(result.current.expired).toBe(true)
    })

    test('Leave sends the decline, then goes where the page says (open beta §6)', () => {
        const { result } = renderHook(() => useRematch('g1', true))
        act(() => result.current.leave('/dashboard'))
        expect(ws.declineRematch).toHaveBeenCalledWith('g1')
        expect(router.navigate).toHaveBeenCalledWith('/dashboard')
        expect(ws.declineRematch.mock.invocationCallOrder[0]).toBeLessThan(router.navigate.mock.invocationCallOrder[0])
    })
})
