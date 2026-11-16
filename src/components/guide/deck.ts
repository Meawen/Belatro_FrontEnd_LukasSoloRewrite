import type { Boja, Rank } from '../../types/game';
import { ART_H, ART_W } from '../ui/cardWidth';

/** The deck's rows and columns (Škola bele redesign §5.8): a row per suit, a column per rank from 7 to As. */
export const DECK_SUITS: readonly Boja[] = ['HERC', 'KARA', 'PIK', 'TREF'];
export const DECK_RANKS: readonly Rank[] = ['SEDMICA', 'OSMICA', 'DEVETKA', 'DESETKA', 'DECKO', 'BABA', 'KRALJ', 'AS'];

/**
 * A slot's box and the gap between slots, in px: compact on the board and large (spec §5.8), and at the finish (§5.9)
 * a card face 30 wide in the art's shape, so it reads (Task 9): 8 × 30 + 7 × 3 = 261, where the finish's panel at a
 * 360-px window holds 280.
 */
export const SLOT = {
    compact: { w: 9, h: 12, gap: 2 },
    large: { w: 14, h: 19, gap: 3 },
    finish: { w: 30, h: (30 * ART_H) / ART_W, gap: 3 },
} as const;

/** A filled slot's colour: its suit's. */
export const SUIT_FILL: Record<Boja, string> = { HERC: 'bg-suit-herc', KARA: 'bg-suit-karo', PIK: 'bg-suit-pik', TREF: 'bg-suit-tref' };
