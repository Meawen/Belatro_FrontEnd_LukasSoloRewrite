import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { AnimatePresence, m, useAnimate, useIsPresent } from 'motion/react';
import { fade, spring } from '../../motion/tokens';
import { Faces } from './Cards';
import { boxStyle, cardMotion, useArc, type Anchor } from './cardMotion';
import type { HandCardModel } from './model/boardModel';
import type { Target, Targets } from './model/cardTargets';
import type { CardId } from './model/rules';
import type { Entrance } from './stage';
import { useT } from '../../i18n/t';

/**
 * A refused press's slide-back (Škola bele redesign §5.4): `n` counts this card's refusals; `dx`/`dy` are a third of
 * the way from its place to my trick slot, in board px.
 */
export interface Slide {
    n: number;
    dx: number;
    dy: number;
}

/**
 * Under reduced motion a refused card doesn't move: its art dips to this opacity and back, a `fade` down and a `fade`
 * up (Ruling R10), dimmed or not; `data-flash` marks the dip for its FLASH_MS.
 */
const DIP = 0.4;
const FLASH_MS = 2 * fade.duration * 1000;

/**
 * Plays each new refusal (a new `slide.n`) on the pend layer: out toward my trick slot (spring.quick), then back to
 * `rest` as it is by then (spring.ui), each leg from what is on screen, so a refusal mid-slide re-targets. Under
 * reduced motion it moves nothing and dips the art's opacity instead (DIP). A card mounting with a slide plays nothing.
 */
function useSlideBack(slide: Slide | null, rest: number, rotate: number, reduced: boolean) {
    const [scope, animate] = useAnimate<HTMLSpanElement>();
    const [flash, setFlash] = useState(false);
    const seen = useRef(slide?.n);
    const runs = useRef(0);
    // the newest rest: a card that turns lifted or pending mid-slide comes back to its new place
    const restNow = useRef(rest);
    restNow.current = rest;
    const flashTimer = useRef<number | undefined>(undefined);
    useEffect(() => () => window.clearTimeout(flashTimer.current), []);
    const n = slide?.n;
    useEffect(() => {
        if (n === seen.current) return;
        seen.current = n;
        if (!slide) return;
        const run = ++runs.current;
        if (reduced) {
            setFlash(true);
            window.clearTimeout(flashTimer.current);
            flashTimer.current = window.setTimeout(() => setFlash(false), FLASH_MS);
            // on the face's art, where the dim's filter is, not on a layer of the card's 3-D flip; a newer refusal
            // dips again from what is on screen
            const art = scope.current?.querySelector<HTMLElement>('.board-card__face .ui-card');
            if (art) {
                animate(art, { opacity: DIP }, fade).then(() => {
                    if (runs.current === run && scope.current) animate(art, { opacity: 1 }, fade);
                });
            }
            return;
        }
        // the pend layer turns with the card: its own axes are the board's turned back by the card's tilt
        const a = (rotate * Math.PI) / 180;
        const x = slide.dx * Math.cos(a) + slide.dy * Math.sin(a);
        const y = -slide.dx * Math.sin(a) + slide.dy * Math.cos(a);
        // each axis on its own: the lift's spring may take y over mid-slide (a new rest), and x still comes back; a
        // leg taken over never settles, so neither waits on the other
        const leg = (key: 'x' | 'y', out: number, back: () => number) =>
            animate(scope.current, { [key]: out }, spring.quick).then(() => {
                // not after a newer refusal, nor once the card is gone
                if (runs.current === run && scope.current) animate(scope.current, { [key]: back() }, spring.ui);
            });
        leg('x', x, () => 0);
        leg('y', rest + y, () => restNow.current);
        // once per refusal: the newest slide, rest and tilt are this render's
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [n]);
    return { scope, flash };
}

interface HandCardProps {
    card: HandCardModel;
    target: Target;
    layoutId: string | undefined;
    entrance: Entrance | null;
    from: Anchor | null;
    instant: boolean;
    reduced: boolean;
    tabIndex: number;
    /** This card's slide-back after a refused press (`data-slide`: its count); null for every other card. */
    slide: Slide | null;
    onPress?: (id: string) => void;
    register: (id: string, element: HTMLButtonElement | null) => void;
}

/**
 * One of my cards (spec §5.10): a `hand-card` button, `data-card`, named by the card, natively
 * disabled with `aria-disabled` in step. The pending card lifts −20 px and 1.04 with a gold ring
 * (spring.quick); the hover lift and the bidding suit ring are CSS on inner layers (board.css, D-35).
 * A coach's lifted card rests −12 px up on the same layer; a dimmed one dims its art (board.css).
 */
function HandCard({ card, target, layoutId, entrance, from, instant, reduced, tabIndex, slide, onPress, register }: HandCardProps) {
    const t = useT();
    const arc = useArc();
    const present = useIsPresent();
    const off = !card.enabled || !present;
    const rest = card.pending ? -20 : card.lifted ? -12 : 0;
    const { scope, flash } = useSlideBack(slide, rest, target.rotate, reduced);
    return (
        <m.button
            ref={(element: HTMLButtonElement | null) => register(card.id, element)}
            type="button"
            layoutId={layoutId}
            data-testid={present ? 'hand-card' : undefined}
            data-card={card.id}
            data-suit={card.card.boja}
            data-marked={card.marked || undefined}
            data-lifted={card.lifted || undefined}
            data-dimmed={card.dimmed || undefined}
            data-slide={slide?.n}
            data-flash={flash ? 'dim' : undefined}
            aria-label={card.marked ? t.board.hand.marked(card.label) : card.label}
            disabled={off}
            aria-disabled={off}
            tabIndex={tabIndex}
            className="board-card board-hand-card"
            style={boxStyle(target)}
            exit={{ opacity: 0, transition: fade }}
            onClick={() => onPress?.(card.id)}
            {...cardMotion({ target, entrance, from, instant, reduced, arc })}
        >
            <m.span
                ref={scope}
                className="board-card__pend"
                data-pending={card.pending || undefined}
                animate={{ y: rest, scale: card.pending ? 1.04 : 1 }}
                transition={reduced ? { duration: 0 } : spring.quick}
            >
                <span className="board-card__lift">
                    <Faces card={card.card} width={target.width} exact={target.exact} />
                    <span className="board-card__ring" aria-hidden="true" />
                </span>
            </m.span>
        </m.button>
    );
}

export interface HandProps {
    cards: HandCardModel[];
    targets: Targets;
    /** The deal: card elements are `${deal}:${cardId}`, shared with the trick region (layoutId). */
    deal: number;
    entrances: Readonly<Record<string, Entrance>>;
    instant: boolean;
    reduced: boolean;
    /** The card a coach last refused with `slideBack`, and its slide (Škola bele redesign §5.4). */
    slide?: (Slide & { id: CardId }) | null;
    /** A click on a card (it acts only on what the newest model shows as mine and enabled). */
    onPress?: (id: string) => void;
}

const MOVES: Record<string, (i: number, n: number) => number> = {
    ArrowRight: (i, n) => (i + 1) % n,
    ArrowLeft: (i, n) => (i - 1 + n) % n,
    Home: () => 0,
    End: (_, n) => n - 1,
};

/**
 * My hand (spec §5.3.5 #7, §5.10): a toolbar named "Your hand" that holds only the hand-card buttons.
 * ←/→, Home and End move between the playable cards (one tab stop); Enter and Space play.
 */
export function Hand({ cards, targets, deal, entrances, instant, reduced, slide = null, onPress }: HandProps) {
    const t = useT();
    const elements = useRef(new Map<string, HTMLButtonElement>());
    const [active, setActive] = useState<string | null>(null);
    const playable = cards.filter((card) => card.enabled);
    const stop = playable.find((card) => card.id === active) ?? playable[0] ?? null;
    const register = (id: string, element: HTMLButtonElement | null) => {
        if (element) elements.current.set(id, element);
        else elements.current.delete(id);
    };
    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        const move = MOVES[event.key];
        if (!move || playable.length === 0) return;
        const focused = playable.findIndex((card) => elements.current.get(card.id) === document.activeElement);
        const next = playable[move(Math.max(0, focused), playable.length)];
        event.preventDefault();
        setActive(next.id);
        elements.current.get(next.id)?.focus();
    };

    const buttons: ReactNode[] = cards.map((card) => {
        const target = targets.cards[card.id];
        if (!target) return null;
        const entrance = entrances[card.id] ?? null;
        const key = reduced ? `${deal}:${card.id}@${Math.round(target.left)},${Math.round(target.top)}` : `${deal}:${card.id}`;
        return (
            <HandCard
                key={key}
                card={card}
                target={target}
                layoutId={reduced ? undefined : `${deal}:${card.id}`}
                entrance={entrance}
                from={entrance ? targets.anchors[entrance.from] ?? null : null}
                instant={instant}
                reduced={reduced}
                tabIndex={card.id === stop?.id ? 0 : -1}
                slide={slide?.id === card.id ? slide : null}
                onPress={onPress}
                register={register}
            />
        );
    });

    return (
        <div role="toolbar" aria-label={t.board.hand.label} data-testid="hand" className="board-region board-hand" onKeyDown={onKeyDown}>
            {reduced ? <AnimatePresence>{buttons}</AnimatePresence> : buttons}
        </div>
    );
}
