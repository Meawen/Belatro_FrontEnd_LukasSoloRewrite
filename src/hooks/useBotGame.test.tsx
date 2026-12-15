import { describe, test, expect, vi, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { ApiError } from '../services/api'

const bots = vi.hoisted(() => ({ startBotGame: vi.fn() }))
vi.mock('../services/botGame', () => ({ startBotGame: bots.startBotGame }))
const router = vi.hoisted(() => ({ navigate: vi.fn() }))
vi.mock('react-router-dom', () => ({ useNavigate: () => router.navigate }))

import { useBotGame } from './useBotGame'

const BOTS_UNAVAILABLE = "Bots aren't available right now. Try again later."

beforeEach(() => vi.clearAllMocks())

async function play(hook: { current: ReturnType<typeof useBotGame> }) {
    let started = false
    await act(async () => { started = await hook.current.play() })
    return started
}

describe('useBotGame (spec §6; capacity spec §8)', () => {
    test("asks for a plain bot game, or Škola bele's hand 2 with the guide mark (capacity spec §4.4)", async () => {
        bots.startBotGame.mockResolvedValue({ gameId: 'g7', lobbyId: 'l7' })
        const plain = renderHook(() => useBotGame()).result
        expect(await play(plain)).toBe(true)
        expect(bots.startBotGame).toHaveBeenLastCalledWith({ guide: false })
        expect(router.navigate).toHaveBeenLastCalledWith('/game/g7')

        const guided = renderHook(() => useBotGame({ guide: true })).result
        expect(await play(guided)).toBe(true)
        expect(bots.startBotGame).toHaveBeenLastCalledWith({ guide: true })
        expect(router.navigate).toHaveBeenLastCalledWith('/game/g7?guide=1')
    })

    test('a 503 with a capacity code is a refusal, read before the 5xx that means the bots are away', async () => {
        bots.startBotGame.mockRejectedValue(new ApiError({ status: 503, message: "Guests can't start a game right now", code: 'GUESTS_PAUSED' }))
        const { result } = renderHook(() => useBotGame())
        expect(await play(result)).toBe(false)
        expect(result.current.refusal).toBe('guestsPaused')
        expect(result.current.error).toBeNull()
        expect(result.current.starting).toBe(false)

        bots.startBotGame.mockRejectedValue(new ApiError({ status: 503, message: 'New games are paused', code: 'NEW_GAMES_PAUSED' }))
        expect(await play(result)).toBe(false)
        expect(result.current.refusal).toBe('newGamesPaused')
        expect(result.current.error).toBeNull()
    })

    test('an uncoded 503 still says the bots are away, and clears an earlier refusal', async () => {
        const { result } = renderHook(() => useBotGame())
        bots.startBotGame.mockRejectedValue(new ApiError({ status: 503, message: 'New games are paused', code: 'NEW_GAMES_PAUSED' }))
        await play(result)
        expect(result.current.refusal).toBe('newGamesPaused')

        bots.startBotGame.mockRejectedValue(new ApiError({ status: 503, message: 'Service Unavailable' }))
        await play(result)
        expect(result.current.refusal).toBeNull()
        expect(result.current.error).toBe(BOTS_UNAVAILABLE)
    })

    test('a start after a refusal clears it', async () => {
        const { result } = renderHook(() => useBotGame())
        bots.startBotGame.mockRejectedValue(new ApiError({ status: 503, message: 'x', code: 'GUESTS_PAUSED' }))
        await play(result)
        expect(result.current.refusal).toBe('guestsPaused')

        bots.startBotGame.mockResolvedValue({ gameId: 'g8', lobbyId: 'l8' })
        expect(await play(result)).toBe(true)
        expect(result.current.refusal).toBeNull()
        expect(result.current.error).toBeNull()
    })
})
