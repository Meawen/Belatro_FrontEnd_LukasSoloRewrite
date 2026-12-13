import type { Boja, Rank } from '../../types/game';
import { ART_H, ART_W } from '../ui/cardWidth';

/** The deck's rows and columns (Škola bele redesign §5.8): a row per suit, a column per rank from 7 to As. */
export const DECK_SUITS: readonly Boja[] = ['HERC', 'KARA', 'PIK', 'TREF'];
export const DECK_RANKS: readonly Rank[] = ['SEDMICA', 'OSMICA', 'DEVETKA', 'DESETKA', 'DECKO', 'BABA', 'KRALJ', 'AS'];

/**
 * A slot's box and the gap between slots, in px: compact on the board and large (spec §5.8), and at the finish (§5.9)
 * a card face in the art's shape, so it reads: 30 wide on a phone (Task 9), 8 × 30 + 7 × 3 = 261; off a phone 44
 * (finishLarge, Task 10b S1), 8 × 44 + 7 × 3 = 373. There each row has its suit's icon (17) 6 px before it, so a row
 * takes 284 on a phone (a 360-px window's finish panel holds 296) and 396 off one (its panel holds 400). On a phone
 * under 640 tall a step smaller (finishSmall, 11.7a, editor 10): 26 wide, each row about 5 px shorter, so the finish
 * keeps Exit on screen at 375×553.
 */
export const SLOT = {
    compact: { w: 9, h: 12, gap: 2 },
    large: { w: 14, h: 19, gap: 3 },
    finishSmall: { w: 26, h: (26 * ART_H) / ART_W, gap: 3 },
    finish: { w: 30, h: (30 * ART_H) / ART_W, gap: 3 },
    finishLarge: { w: 44, h: (44 * ART_H) / ART_W, gap: 3 },
} as const;

/** A filled slot's colour: its suit's. */
export const SUIT_FILL: Record<Boja, string> = { HERC: 'bg-suit-herc', KARA: 'bg-suit-karo', PIK: 'bg-suit-pik', TREF: 'bg-suit-tref' };
