import { apiClient } from './api';
import type { CapacityLimits, CapacityStatus, NewGames } from '../types/capacity';

/**
 * /admin's New games (capacity spec §6; B7's admin-only routes). Every answer is the fresh status. Only the admin page
 * imports this, so it stays in the admin chunk.
 */
export const capacityService = {
    getCapacity(): Promise<CapacityStatus> {
        return apiClient.get<CapacityStatus>('/admin/capacity');
    },
    // takes effect at once; games already running finish
    setNewGames(newGames: NewGames): Promise<CapacityStatus> {
        return apiClient.put<CapacityStatus>('/admin/capacity/new-games', { newGames });
    },
    // all five, and only those: a field left out reads as 0 on the server; a bad set is a 400 CAPACITY_LIMITS_INVALID
    setLimits(l: CapacityLimits): Promise<CapacityStatus> {
        const { botGameCeiling, guestShare, tableCap, cpuLowerMs, cpuHigherMs } = l;
        return apiClient.put<CapacityStatus>('/admin/capacity/limits', { botGameCeiling, guestShare, tableCap, cpuLowerMs, cpuHigherMs });
    },
};
