import { useState } from 'react';
import { m } from 'motion/react';
import { fade } from '../../motion/tokens';
import { useReducedMotion } from '../../motion/useReducedMotion';
import { cardLabel } from '../game/gameView';
import { PlayingCard } from '../ui/PlayingCard';
import { cx } from '../ui/cx';
import type { CardId } from '../board/model/rules';
import type { Boja } from '../../types/game';
import { DECK_RANKS, DECK_SUITS, SLOT, SUIT_FILL } from './deck';

/** Under reduced motion a slot that fills after the grid mounted fades in (spec §5.8: no minis fly, a 150-ms fade). */
const FILL_FADE = { ...fade, duration: 0.15 };

/** Each size's slot box and gap (deck.ts SLOT); the finish's slot is a card face in the art's shape. */
const BOX = { compact: 'w-[9px] h-[12px]', large: 'w-[14px] h-[19px]', finish: 'w-[30px] aspect-[71/95]' } as const;
const GAP = { compact: 'gap-[2px]', large: 'gap-[3px]', finish: 'gap-[3px]' } as const;

export interface DeckGridProps {
    /** The cards in the deck so far: their slots fill (`data-got`). */
    cards: CardId[];
    /** This hand's trump: its row carries `data-trump`. */
    trump: Boja | null;
    /** compact (the board's) and large: a filled slot in its suit's colour; finish (§5.9): the card's face. */
    size: 'compact' | 'large' | 'finish';
    /** Large or finish only: every slot is a button named by its card, and a press picks it. */
    onPick?: (id: CardId) => void;
    /** The picked slot (with onPick): pressed. */
    picked?: CardId | null;
    /** With onPick: the name of the group of 32 buttons. */
    label?: string;
}

/**
 * The 32-slot deck (Škola bele redesign §5.8): rows Herc, Karo, Pik, Tref; columns 7, 8, 9, 10, Dečko, Baba, Kralj, As,
 * so its shape teaches the deck. Each slot has `data-slot` (its card id) and `data-got` once the card is in. Compact
 * (the board's, display-only and hidden from screen readers: the board says the count), large, or finish (the
 * finish's, §5.9: each card's face); large and finish slots are buttons only with `onPick`, in a group named `label`.
 * With motion, the board's minis bring each card to its slot; under reduced motion a slot that fills after mount fades
 * in.
 */
export function DeckGrid({ cards, trump, size, onPick, picked = null, label }: DeckGridProps) {
    const reduced = useReducedMotion();
    // what was in at mount fills at once; later cards fade in under reduced motion
    const [born] = useState(() => new Set(cards));
    const got = new Set(cards);
    const buttons = size !== 'compact' && onPick !== undefined;
    const gap = GAP[size];
    return (
        <div data-size={size} className={cx('flex flex-col', gap)} role={buttons ? 'group' : undefined} aria-label={buttons ? label : undefined}
            aria-hidden={buttons ? undefined : true}>
            {DECK_SUITS.map((boja) => (
                <div key={boja} data-row={boja} data-trump={boja === trump || undefined} className={cx('flex', gap)}>
                    {DECK_RANKS.map((rank) => {
                        const id = `${boja}-${rank}`;
                        const has = got.has(id);
                        const face = size === 'finish';
                        const fill = has && (
                            <m.span
                                data-fill=""
                                className={cx('absolute inset-0', !face && cx('shadow-[inset_0_0_0_1px_var(--ink)]', SUIT_FILL[boja]))}
                                initial={reduced && !born.has(id) ? { opacity: 0 } : false}
                                animate={{ opacity: 1 }}
                                transition={FILL_FADE}
                            >
                                {/* the face at exactly the slot's width: at 30 px no density gives a whole number of device
                                    pixels per art pixel, and the crisp step would leave the slot */}
                                {face && <PlayingCard card={{ boja, rank }} width={SLOT.finish.w} exact alt="" />}
                            </m.span>
                        );
                        const slot = cx('relative block shrink-0 bg-ink/55 shadow-[inset_0_0_0_1px_var(--ink)]', BOX[size]);
                        return buttons ? (
                            <button
                                key={id}
                                type="button"
                                data-slot={id}
                                data-got={has || undefined}
                                aria-label={cardLabel({ boja, rank })}
                                aria-pressed={picked === id}
                                className={cx(slot, 'press focus-visible:outline-2 focus-visible:outline-accent', 'aria-pressed:shadow-[0_0_0_2px_var(--accent)]')}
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
