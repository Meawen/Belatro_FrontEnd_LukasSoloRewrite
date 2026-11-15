import type { Boja, Rank } from '../../types/game';

/** The deck's rows and columns (Škola bele redesign §5.8): a row per suit, a column per rank from 7 to As. */
export const DECK_SUITS: readonly Boja[] = ['HERC', 'KARA', 'PIK', 'TREF'];
export const DECK_RANKS: readonly Rank[] = ['SEDMICA', 'OSMICA', 'DEVETKA', 'DESETKA', 'DECKO', 'BABA', 'KRALJ', 'AS'];

/** A slot's box and the gap between slots, in px (spec §5.8): compact on the board, large at the finish. */
export const SLOT = { compact: { w: 9, h: 12, gap: 2 }, large: { w: 14, h: 19, gap: 3 } } as const;

/** A filled slot's colour: its suit's. */
export const SUIT_FILL: Record<Boja, string> = { HERC: 'bg-suit-herc', KARA: 'bg-suit-karo', PIK: 'bg-suit-pik', TREF: 'bg-suit-tref' };
