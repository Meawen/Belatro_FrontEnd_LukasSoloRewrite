import { useState } from 'react';
import { m } from 'motion/react';
import { fade } from '../../motion/tokens';
import { useReducedMotion } from '../../motion/useReducedMotion';
import { cardLabel } from '../game/gameView';
import { cx } from '../ui/cx';
import type { CardId } from '../board/model/rules';
import type { Boja } from '../../types/game';
import { DECK_RANKS, DECK_SUITS, SUIT_FILL } from './deck';

/** Under reduced motion a slot that fills after the grid mounted fades in (spec §5.8: no minis fly, a 150-ms fade). */
const FILL_FADE = { ...fade, duration: 0.15 };

export interface DeckGridProps {
    /** The cards in the deck so far: their slots fill (`data-got`). */
    cards: CardId[];
    /** This hand's trump: its row carries `data-trump`. */
    trump: Boja | null;
    size: 'compact' | 'large';
    /** Large only: every slot is a button named by its card, and a press picks it. */
    onPick?: (id: CardId) => void;
    /** The picked slot (large, with onPick): pressed. */
    picked?: CardId | null;
}

/**
 * The 32-slot deck (Škola bele redesign §5.8): rows Herc, Karo, Pik, Tref; columns 7, 8, 9, 10, Dečko, Baba, Kralj, As,
 * so its shape teaches the deck. Each slot has `data-slot` (its card id) and `data-got` once the card is in. Compact
 * (the board's, display-only and hidden from screen readers: the board says the count) or large (the finish's), whose
 * slots are buttons only with `onPick`. With motion, the board's minis bring each card to its slot; under reduced motion
 * a slot that fills after mount fades in.
 */
export function DeckGrid({ cards, trump, size, onPick, picked = null }: DeckGridProps) {
    const reduced = useReducedMotion();
    // what was in at mount fills at once; later cards fade in under reduced motion
    const [born] = useState(() => new Set(cards));
    const got = new Set(cards);
    const buttons = size === 'large' && onPick !== undefined;
    const box = size === 'large' ? 'w-[14px] h-[19px]' : 'w-[9px] h-[12px]';
    const gap = size === 'large' ? 'gap-[3px]' : 'gap-[2px]';
    return (
        <div data-size={size} className={cx('flex flex-col', gap)} role={buttons ? 'group' : undefined} aria-hidden={buttons ? undefined : true}>
            {DECK_SUITS.map((boja) => (
                <div key={boja} data-row={boja} data-trump={boja === trump || undefined} className={cx('flex', gap)}>
                    {DECK_RANKS.map((rank) => {
                        const id = `${boja}-${rank}`;
                        const has = got.has(id);
                        const fill = has && (
                            <m.span
                                data-fill=""
                                className={cx('absolute inset-0 shadow-[inset_0_0_0_1px_var(--ink)]', SUIT_FILL[boja])}
                                initial={reduced && !born.has(id) ? { opacity: 0 } : false}
                                animate={{ opacity: 1 }}
                                transition={FILL_FADE}
                            />
                        );
                        const slot = cx('relative block shrink-0 bg-ink/55 shadow-[inset_0_0_0_1px_var(--ink)]', box);
                        return buttons ? (
                            <button
                                key={id}
                                type="button"
                                data-slot={id}
                                data-got={has || undefined}
                                aria-label={cardLabel({ boja, rank })}
                                aria-pressed={picked === id}
                                className={cx(slot, 'press focus-visible:outline-2 focus-visible:outline-accent')}
                                onClick={() => onPick!(id)}
                            >
                                {fill}
                            </button>
                        ) : (
                            <span key={id} data-slot={id} data-got={has || undefined} className={slot}>{fill}</span>
                        );
                    })}
                </div>
            ))}
        </div>
    );
}
