import { describe, test, expect } from 'vitest'
import { capacityRefusal } from './capacity'
import { ApiError } from '../services/api'

const refused = (code?: string) => new ApiError({ status: 503, message: 'Service Unavailable', code })

describe('capacityRefusal (capacity spec §8: the server says which brake refused a new game)', () => {
    test('a 503 GUESTS_PAUSED is guestsPaused, and NEW_GAMES_PAUSED is newGamesPaused', () => {
        expect(capacityRefusal(refused('GUESTS_PAUSED'))).toBe('guestsPaused')
        expect(capacityRefusal(refused('NEW_GAMES_PAUSED'))).toBe('newGamesPaused')
    })

    test('an uncoded 503, or another code, is no capacity refusal: the bots are just away', () => {
        expect(capacityRefusal(refused())).toBeNull()
        expect(capacityRefusal(refused('SERVICE_UNAVAILABLE'))).toBeNull()
        expect(capacityRefusal(new ApiError({ status: 409, message: 'x', code: 'ALREADY_IN_GAME' }))).toBeNull()
        expect(capacityRefusal(new ApiError({ status: 0, message: 'Failed to fetch' }))).toBeNull()
    })

    test('a refused rematch frame carries the code as a plain string', () => {
        expect(capacityRefusal('GUESTS_PAUSED')).toBe('guestsPaused')
        expect(capacityRefusal('NEW_GAMES_PAUSED')).toBe('newGamesPaused')
        expect(capacityRefusal('SOMETHING_NEW')).toBeNull()
    })

    test("anything else is null, and a name inherited from Object.prototype isn't a code", () => {
        for (const other of [undefined, null, 503, {}, new Error('GUESTS_PAUSED'), { code: 'GUESTS_PAUSED' }]) {
            expect(capacityRefusal(other), String(other)).toBeNull()
        }
        expect(capacityRefusal('constructor')).toBeNull()
        expect(capacityRefusal(refused('toString'))).toBeNull()
    })
})
