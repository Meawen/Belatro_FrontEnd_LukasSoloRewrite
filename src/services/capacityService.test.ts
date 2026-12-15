import { describe, test, expect, vi, afterEach } from 'vitest'
import { apiClient } from './api'
import { capacityService } from './capacityService'
import type { CapacityLimits } from '../types/capacity'

afterEach(() => vi.restoreAllMocks())

describe('capacityService (capacity spec §6, B7)', () => {
    test('each capacity route: its method, path and body; the limits go as exactly the five (B7)', async () => {
        const get = vi.spyOn(apiClient, 'get').mockResolvedValue({})
        const put = vi.spyOn(apiClient, 'put').mockResolvedValue({})

        await capacityService.getCapacity()
        expect(get).toHaveBeenLastCalledWith('/admin/capacity')

        await capacityService.setNewGames('PAUSED')
        expect(put).toHaveBeenLastCalledWith('/admin/capacity/new-games', { newGames: 'PAUSED' })

        // a whole status passed as the limits sends only the five
        const status = { botGameCeiling: 5, guestShare: 0, tableCap: 4, cpuLowerMs: 250, cpuHigherMs: 1000, botGames: 3, newGames: 'OPEN' }
        await capacityService.setLimits(status as CapacityLimits)
        expect(put).toHaveBeenLastCalledWith('/admin/capacity/limits', { botGameCeiling: 5, guestShare: 0, tableCap: 4, cpuLowerMs: 250, cpuHigherMs: 1000 })

        expect(get).toHaveBeenCalledTimes(1)
        expect(put).toHaveBeenCalledTimes(2)
    })
})
