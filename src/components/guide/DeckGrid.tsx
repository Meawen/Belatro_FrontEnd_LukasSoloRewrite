import { Fragment, useState, type KeyboardEvent } from 'react';
import { m } from 'motion/react';
import { fade } from '../../motion/tokens';
import { useReducedMotion } from '../../motion/useReducedMotion';
import { cardLabel } from '../game/gameView';
import { Tag } from '../ui/Chip';
import { PlayingCard } from '../ui/PlayingCard';
import { SuitIcon } from '../ui/SuitIcon';
import { cx } from '../ui/cx';
import type { CardId } from '../board/model/rules';
import type { Boja } from '../../types/game';
import { DECK_RANKS, DECK_SUITS, SLOT, SUIT_FILL } from './deck';

/** Under reduced motion a slot that fills after the grid mounted fades in (spec §5.8: no minis fly, a 150-ms fade). */
const FILL_FADE = { ...fade, duration: 0.15 };

/** Each size's slot box and gap (deck.ts SLOT); the finish's slot is a card face in the art's shape. */
const BOX = {
    compact: 'w-[9px] h-[12px]',
    large: 'w-[14px] h-[19px]',
    finishSmall: 'w-[26px] aspect-[71/95]',
    finish: 'w-[30px] aspect-[71/95]',
    finishLarge: 'w-[44px] aspect-[71/95]',
} as const;
const GAP = { compact: 'gap-[2px]', large: 'gap-[3px]', finishSmall: 'gap-[3px]', finish: 'gap-[3px]', finishLarge: 'gap-[3px]' } as const;
/**
 * A filled slot's edge on the board's decks, compact and large (editor review S6, and editor 14 for the large one): its
 * ink, and a 1-px highlight of --text at 40% inside it, so a dark suit reads as filled: Pik (#4b692f) is about 1.4:1
 * against an empty slot.
 */
const FILL_EDGE = 'shadow-[inset_0_0_0_1px_var(--ink),inset_0_0_0_2px_color-mix(in_srgb,var(--text)_40%,transparent)]';
/**
 * An empty slot (R76, editor 3): on the board's decks an opaque well in the tray's ink, so no felt, card back or particle
 * shows through it and 4 / 32 reads apart from 12 / 32. The finish's slots are never empty (its deck is whole) and keep
 * their ink at 55 % under each face.
 */
const EMPTY = { compact: 'bg-surface-3', large: 'bg-surface-3', finishSmall: 'bg-ink/55', finish: 'bg-ink/55', finishLarge: 'bg-ink/55' } as const;

export interface DeckGridProps {
    /** The cards in the deck so far: their slots fill (`data-got`). */
    cards: CardId[];
    /** This hand's trump: its row carries `data-trump`. */
    trump: Boja | null;
    /**
     * compact (the board's) and large: a filled slot in its suit's colour; finish (§5.9): the card's face, 30 wide,
     * finishLarge the same 44 wide (off a phone, Task 10b S1), and finishSmall 26 wide (a phone under 640 tall, 11.7a).
     */
    size: 'compact' | 'large' | 'finishSmall' | 'finish' | 'finishLarge';
    /** Large or a finish size only: every slot is a button named by its card, and a press picks it. */
    onPick?: (id: CardId) => void;
    /** The picked slot (with onPick): pressed. */
    picked?: CardId | null;
    /** With onPick: the name of the group of 32 buttons. */
    label?: string;
    /**
     * The finish's (Task 10b, M3): each row's suit icon before its slots (for the eye: the buttons name their cards), and
     * over the trump row a tag in the accent with this text (read with the deck).
     */
    rowLabels?: { trump: string };
}

/** The slots in reading order: a row per suit, its ranks in order. */
const ORDER: readonly CardId[] = DECK_SUITS.flatMap((boja) => DECK_RANKS.map((rank) => `${boja}-${rank}` as CardId));
const ACROSS = DECK_RANKS.length;
/**
 * Where an arrow key goes from slot `i` (final review M4): left and right through the slots in reading order (a row's
 * end on into the next row), up and down a suit's row in the same rank, Home and End to the row's ends; at the grid's
 * own ends it stays where it is. Null for any other key.
 */
function stepFrom(i: number, key: string): number | null {
    const row = Math.floor(i / ACROSS);
    const to = key === 'ArrowRight' ? i + 1
        : key === 'ArrowLeft' ? i - 1
            : key === 'ArrowDown' ? i + ACROSS
                : key === 'ArrowUp' ? i - ACROSS
                    : key === 'Home' ? row * ACROSS
                        : key === 'End' ? row * ACROSS + ACROSS - 1
                            : null;
    return to === null ? null : to >= 0 && to < ORDER.length ? to : i;
}

/**
 * The 32-slot deck (Škola bele redesign §5.8): rows Herc, Karo, Pik, Tref; columns 7, 8, 9, 10, Dečko, Baba, Kralj, As,
 * so its shape teaches the deck. Each slot has `data-slot` (its card id) and `data-got` once the card is in. Compact
 * (the board's, display-only and hidden from screen readers: the board says the count), large, or finishSmall, finish
 * and finishLarge (the finish's, §5.9: each card's face, its rows labelled with `rowLabels`); large and finish slots are
 * buttons only with `onPick`, in a group named `label`: one tab stop for the group, the slot last focused (else the
 * picked one, else the first), and the arrow keys move between the slots (final review M4: the finish's 32 slots no longer
 * stand between the keyboard and its actions); Enter and Space press a slot as any button.
 * With motion, the board's minis bring each card to its slot; under reduced motion a slot that fills after mount fades
 * in.
 */
export function DeckGrid({ cards, trump, size, onPick, picked = null, label, rowLabels }: DeckGridProps) {
    const reduced = useReducedMotion();
    // what was in at mount fills at once; later cards fade in under reduced motion
    const [born] = useState(() => new Set(cards));
    const got = new Set(cards);
    const buttons = size !== 'compact' && onPick !== undefined;
    const face = size === 'finishSmall' || size === 'finish' || size === 'finishLarge';
    const gap = GAP[size];
    // the group's one tab stop: the slot last focused, else the picked one, else the first
    const [focused, setFocused] = useState<CardId | null>(null);
    const stop = focused ?? picked ?? ORDER[0];
    const arrow = (event: KeyboardEvent<HTMLButtonElement>, id: CardId) => {
        const to = stepFrom(ORDER.indexOf(id), event.key);
        if (to === null) return;
        event.preventDefault();
        const next = event.currentTarget.closest('[role="group"]')?.querySelector<HTMLElement>(`[data-slot="${ORDER[to]}"]`);
        next?.focus();
    };
    return (
        <div data-size={size} className={cx('flex flex-col', gap)} role={buttons ? 'group' : undefined} aria-label={buttons ? label : undefined}
            aria-hidden={buttons ? undefined : true}>
            {DECK_SUITS.map((boja) => (
                <Fragment key={boja}>
                    {/* the trump row's tag, on a line of its own over the row: beside it, it wouldn't fit a phone's panel */}
                    {rowLabels && boja === trump && (
                        <div data-trump-tag="" className="flex">
                            {/* the accent tag (the Tag's "you" tone is the accent fill) */}
                            <Tag tone="you">{rowLabels.trump}</Tag>
                        </div>
                    )}
                    <div data-row={boja} data-trump={boja === trump || undefined} className={cx('flex', gap)}>
                        {rowLabels && (
                            <span data-label={boja} aria-hidden="true" className="mr-[3px] flex w-[17px] shrink-0 items-center">
                                <SuitIcon boja={boja} />
                            </span>
                        )}
                        {DECK_RANKS.map((rank) => {
                            const id = `${boja}-${rank}`;
                            const has = got.has(id);
                            const fill = has && (
                                <m.span
                                    data-fill=""
                                    className={cx('absolute inset-0', !face && cx(FILL_EDGE, SUIT_FILL[boja]))}
                                    initial={reduced && !born.has(id) ? { opacity: 0 } : false}
                                    animate={{ opacity: 1 }}
                                    transition={FILL_FADE}
                                >
                                    {/* the face at exactly the slot's width: at 30 px no density gives a whole number of device
                                        pixels per art pixel, and the crisp step would leave the slot */}
                                    {face && <PlayingCard card={{ boja, rank }} width={SLOT[size].w} exact alt="" />}
                                </m.span>
                            );
                            const slot = cx('relative block shrink-0 shadow-[inset_0_0_0_1px_var(--ink)]', EMPTY[size], BOX[size]);
                            return buttons ? (
                                <button
                                    key={id}
                                    type="button"
                                    data-slot={id}
                                    data-got={has || undefined}
                                    aria-label={cardLabel({ boja, rank })}
                                    aria-pressed={picked === id}
                                    tabIndex={stop === id ? 0 : -1}
                                    className={cx(slot, 'press focus-visible:outline-2 focus-visible:outline-accent', 'aria-pressed:shadow-[0_0_0_2px_var(--accent)]')}
                                    onClick={() => onPick!(id)}
                                    onFocus={() => setFocused(id)}
                                    onKeyDown={(event) => arrow(event, id)}
                                >
                                    {fill}
                                </button>
                            ) : (
                                <span key={id} data-slot={id} data-got={has || undefined} className={slot}>{fill}</span>
                            );
                        })}
                    </div>
                </Fragment>
            ))}
        </div>
    );
}
