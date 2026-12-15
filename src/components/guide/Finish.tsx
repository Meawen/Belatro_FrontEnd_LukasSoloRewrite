import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { m } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import { ErrorAlert } from '../common/ErrorAlert';
import { cardLabel } from '../game/gameView';
import { cardPoints } from '../info/rulesData';
import { useMediaQuery } from '../layout/useMediaQuery';
import { Button } from '../ui/Button';
import { Panel } from '../ui/Panel';
import { cx } from '../ui/cx';
import { CastPlate } from './CastPlate';
import { DeckGrid } from './DeckGrid';
import { GuideExit, type GuideExitProps } from './GuideExit';
import { useActiveGame } from '../../hooks/useActiveGame';
import { useBotGame } from '../../hooks/useBotGame';
import { fade, spring } from '../../motion/tokens';
import { useReducedMotion } from '../../motion/useReducedMotion';
import { authService } from '../../services/authService';
import { getLang } from '../../i18n/lang';
import { useT } from '../../i18n/t';
import type { CardId } from '../board/model/rules';
import type { Boja, Rank } from '../../types/game';
// the lesson's bubble form (Task 10c), which Stipe's bubble wears here too
import '../board/board.css';

/** A phone on its side (and any window as short and wide): the finish in two columns (Task 10b, M1). */
export const SHORT_LANDSCAPE = '(orientation: landscape) and (max-height: 500px)';
/** Windows whose finish panel (max-w-md, 448 less 2 × 24) holds a row of 44-px faces with its icon, 396 (S1). */
const ROOMY = '(min-width: 480px)';
/**
 * A desktop window too short for the one column with the 44-px faces (R61): with Stipe's plate under his bubble (11.7a)
 * that column measured 824 px with the felt's padding in Chromium (hr and en, signed out), so under 852 (28 px for other
 * systems' fonts) it would scroll and hide Exit. From 800 wide the two columns hold the 44-px row (396) beside a right
 * column of at least 292, which keeps the longest line there, the English guest line (287), on one row.
 */
const SHORT_DESK = '(min-width: 800px) and (max-height: 851px)';
/**
 * A phone too short for the roomier one column (fix round 1, I1): with Stipe and his plate (11.7a), the score and the
 * tag that column measured 727 px (hr) and 746 (en, Stipe's line in two rows) with the felt's padding, at 360 and 375
 * wide, so under 770 (24 px for other systems' fonts) it goes tighter: the heading a size down, Stipe beside it, closer
 * rows, and 8 px of felt (LearnPage), so 360×640 holds it. A short landscape window is `split` first (LearnPage asks
 * that first too).
 */
export const SHORT_NARROW = '(max-width: 479px) and (max-height: 769px)';
/**
 * A phone under 640 tall (375×553: an iPhone SE under Safari's bars; editor 10, Ruling 69): the tighter column with
 * the deck's slots a step smaller (26 wide), its rows a little closer, and no felt above and under it (LearnPage), so
 * Exit and where it goes stay whole on screen.
 */
export const LOW_NARROW = '(max-width: 479px) and (max-height: 639px)';

/**
 * How the finish lays out, so every action is on screen (M1):
 * - `split`: a short landscape window, two columns about 760 wide with the 30-px faces;
 * - `splitWide`: a desktop window too short for one column, two columns with the 44-px faces (R61);
 * - one column elsewhere: `wide` with the 44-px faces where the panel has room for them, `narrow` with the 30-px ones,
 *   `narrowShort`, the same tighter with Stipe beside the heading, on a phone too short for `narrow` (fix round 1;
 *   11.7a), and `narrowLow`, that with the 26-px faces, on a phone under 640 tall (11.7a).
 */
type FinishLayout = 'split' | 'splitWide' | 'wide' | 'narrow' | 'narrowShort' | 'narrowLow';

function useFinishLayout(): FinishLayout {
    const split = useMediaQuery(SHORT_LANDSCAPE);
    const shortDesk = useMediaQuery(SHORT_DESK);
    const roomy = useMediaQuery(ROOMY);
    const shortNarrow = useMediaQuery(SHORT_NARROW);
    const lowNarrow = useMediaQuery(LOW_NARROW);
    if (split) return 'split';
    if (shortDesk) return 'splitWide';
    if (roomy) return 'wide';
    if (lowNarrow) return 'narrowLow';
    return shortNarrow ? 'narrowShort' : 'narrow';
}

/**
 * The panel's width and padding per layout: 16 px on a phone (the labelled rows need 284 of a 360-px window's 296); on
 * a short landscape window 12 above and under, so either column (at most 291 tall with Stipe's plate, 11.7a) fits
 * 667×323; with the 44-px faces in two columns, 860 wide at most (the 396-px deck, 32 apart, and a right column up to
 * 384); on a phone under 640 tall 10 above and under (11.7a).
 */
const PANEL: Record<FinishLayout, string> = {
    split: 'max-w-[760px] px-4 py-3',
    splitWide: 'max-w-[860px] p-6',
    wide: 'max-w-md p-6',
    narrow: 'max-w-md p-4',
    narrowShort: 'max-w-md px-4 py-3',
    narrowLow: 'max-w-md px-4 py-2.5',
};
/**
 * The gap between the lines and the ways on: 4 px in a phone's two columns (with Stipe's plate there the right column
 * fills 667×323; 11.7a), 8 on a short phone and 6 on one under 640 tall (11.7a), else 16.
 */
const ACTIONS_GAP: Record<FinishLayout, string> = {
    split: 'gap-1',
    splitWide: 'gap-4',
    wide: 'gap-4',
    narrow: 'gap-4',
    narrowShort: 'gap-2',
    narrowLow: 'gap-1.5',
};

export interface FinishProps {
    /** Hand 1's deck: the cards of its eight tricks, 32 by now. */
    deck: CardId[];
    /** Hand 1's trump: its row is marked, and its Decko is picked as the finish shows. */
    trump: Boja | null;
    /** The hand's score as the recording ends it, my team's first (C3). */
    score: { us: number; them: number };
    /** Who comes back with the coffee (C8): Stipe, the name over his bubble. */
    speaker: string;
    /** A visitor with no session: hand 2 makes them a guest, and a line says so. */
    signedOut: boolean;
    /** "Ponovi Školu bele": back to the start card. */
    onAgain: () => void;
    exit: GuideExitProps;
}

/**
 * The finish (redesign §5.9, Task 10b), on the felt: Stipe back with the coffee, speaking from his seat (his plate under
 * his bubble; 11.7a), "Špil je tvoj." (its heading takes focus, §6) and the hand's score over the full deck, its rows
 * labelled by suit and the trump row tagged. Each card's face is a button that says its points in trump and out of it
 * in one line under the grid, the numbers in pixel numerals that land with weight (R77); the trump Decko is picked as
 * it shows. Then a line that invites a tap, and the ways on: hand 2 against bots in guide mode, Replay, or Exit. A
 * refused start says why and keeps the button; a game already running is offered first, as a plain game. On a short
 * landscape window, and on a desktop window too short for one column (R61), the deck is the left column and the lines
 * and the ways on the right one, Stipe at its top (over the heading the left column has no room for him at 667×323);
 * elsewhere one column, Stipe over the heading, or on a short phone beside it.
 */
export function Finish({ deck, trump, score, speaker, signedOut, onAgain, exit }: FinishProps) {
    const t = useT();
    const navigate = useNavigate();
    const layout = useFinishLayout();
    // two columns: the deck on the left, the lines and the ways on the right
    const split = layout === 'split' || layout === 'splitWide';
    // the 44-px faces and the desktop's type
    const large = layout === 'wide' || layout === 'splitWide';
    // the phones' short layouts: the heading a size down, the deck's rows closer
    const tight = layout === 'split' || layout === 'narrowShort' || layout === 'narrowLow';
    // a short upright phone: Stipe beside the heading and the score, not over them (11.7a, editor 10)
    const beside = layout === 'narrowShort' || layout === 'narrowLow';
    const heading = useRef<HTMLHeadingElement>(null);
    // the trump Decko first (M3): bela's most surprising number, before any tap
    const [picked, setPicked] = useState<CardId | null>(() => (trump ? `${trump}-DECKO` : null));
    // nothing is asked before "Igraj drugo dijeljenje": the running game is looked up only after ALREADY_IN_GAME
    const [lookUp, setLookUp] = useState(false);
    const { gameId: running } = useActiveGame(lookUp);
    const bots = useBotGame({ guide: true, onAlreadyInGame: () => setLookUp(true) });
    // a visitor with no session becomes a guest first, as the landing page's Botovi (decided at click time, from storage)
    const play = () => void bots.play(authService.isAuthenticated() ? undefined : () => authService.startGuest(getLang()));
    useEffect(() => {
        heading.current?.focus();
    }, []);
    // a phone turned between Stipe beside the heading and the column without him (final review A1) draws the heading anew
    // elsewhere: where focus was on it, it fell to <body> with the old one, and it comes back to the heading (§6)
    const besideWas = useRef(beside);
    useLayoutEffect(() => {
        if (besideWas.current === beside) return;
        besideWas.current = beside;
        if (document.activeElement === null || document.activeElement === document.body) heading.current?.focus();
    }, [beside]);
    // Stipe's seat, his bubble over his plate, at the start of its place: over the heading at the panel's padding, beside
    // it on a short phone (half the row at most, so the heading keeps the other half), at the right column's top like
    // the lines under it. His line keeps one row where the column holds it: 280 off a phone and in a phone's two
    // columns (in its footnote type there), else 220
    const stipe = (
        <StipeSeat name={speaker} line={t.guide.finish.coffee} large={large} width={large || split ? 280 : 220}
            className={beside ? 'max-w-[50%] shrink-0' : undefined} />
    );
    const title = <h1 ref={heading} tabIndex={-1} className={cx('text-center', tight ? 't-title' : 't-display', beside && 'text-balance')}>{t.guide.finish.title}</h1>;
    return (
        <Panel padding="none" data-testid="guide-finish" data-layout={layout} className={cx('w-full', PANEL[layout])}>
            <div data-columns="" className={split ? cx('grid grid-cols-[auto_minmax(0,1fr)]', large ? 'gap-x-8' : 'gap-x-6') : cx('flex flex-col', tight ? 'gap-2' : 'gap-4')}>
                <div data-column="deck" className={cx('flex flex-col items-center', tight ? 'gap-1.5' : 'gap-2')}>
                    {beside ? (
                        // one row: Stipe, then the heading over the score in the rest, centred on him
                        <div data-header="" className="flex w-full items-center gap-3">
                            {stipe}
                            <div className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
                                {title}
                                <Score {...score} />
                            </div>
                        </div>
                    ) : (
                        <>
                            {!split && stipe}
                            {title}
                            <Score {...score} />
                        </>
                    )}
                    <DeckGrid cards={deck} trump={trump} size={large ? 'finishLarge' : layout === 'narrowLow' ? 'finishSmall' : 'finish'} onPick={setPicked}
                        picked={picked} label={t.guide.deck.label(deck.length)} rowLabels={{ trump: t.guide.finish.trump }} />
                    {/* one line under the grid, its height kept while empty, so nothing moves when a card is tapped */}
                    <p data-testid="guide-points" aria-live="polite" className="t-callout min-h-[1.45em] text-center font-semibold">
                        {picked && <Points card={picked} large={large} />}
                    </p>
                </div>
                <div data-column="actions" className={cx('flex flex-col', ACTIONS_GAP[layout], split && 'self-center')}>
                    {split && stipe}
                    <p className="t-callout">{t.guide.finish.tap}</p>
                    {signedOut && <p className="t-callout text-text-2">{t.guide.finish.guest}</p>}
                    {/* capacity spec §8: a refused hand 2 keeps the bots-away line; Play hand 2 is its Try again */}
                    <ErrorAlert message={bots.refusal ? t.table.botsUnavailable : bots.error} />
                    {/* with a game running, hand 2 can't start until it ends: going back to it is the main button (spec §8) */}
                    {running && <Button block onClick={() => navigate(`/game/${running}`)}>{t.shell.activeGame.action}</Button>}
                    <Button block variant={running ? 'secondary' : 'primary'} loading={bots.starting} onClick={play}>{t.guide.finish.play}</Button>
                    <Button block variant="secondary" onClick={onAgain}>{t.guide.finish.again}</Button>
                    <GuideExit {...exit} />
                </div>
            </div>
        </Panel>
    );
}

/** The hand's score under the heading (C3), as the HUD names the teams: Mi and Vi in caption, the points in pixels. */
function Score({ us, them }: FinishProps['score']) {
    return (
        <p data-testid="guide-score" className="flex items-baseline justify-center gap-3">
            <span className="inline-flex items-baseline gap-1.5"><span className="t-caption text-text-2">Mi</span><span className="t-score">{us}</span></span>
            <span aria-hidden="true" className="text-text-3">·</span>
            <span className="inline-flex items-baseline gap-1.5"><span className="t-caption text-text-2">Vi</span><span className="t-score">{them}</span></span>
        </p>
    );
}

/** Stands in for the card's name while its line is split at the numbers: a name's own digit ("9 Karo") isn't a point. */
const CARD = '\u0000';

/**
 * A card's points (C4): the catalog's line in the system font, its two numbers in the pixel face, landing with weight
 * (R77, editor 12): 20 px on a phone (t-score-sm), and off one 24 (t-score, as the score's above), each at the face's
 * own weight (Jersey 10 has only a 400 face, so the line's semibold would be faked; fix round 1, I2) and line-height 1,
 * so the line keeps its height, on the words' baseline.
 */
function Points({ card, large }: { card: CardId; large: boolean }) {
    const t = useT();
    const [boja, rank] = card.split('-') as [Boja, Rank];
    const parts = t.guide.finish.points(CARD, cardPoints(rank, true), cardPoints(rank, false)).split(/(\d+)/);
    const name = cardLabel({ boja, rank });
    return parts.map((part, i) => (i % 2 === 1
        ? <span key={i} data-numeral="" className={cx(large ? 't-score' : 't-score-sm', 'align-baseline')}>{part}</span>
        : <Fragment key={i}>{part.replace(CARD, name)}</Fragment>));
}

/**
 * Stipe's seat at the finish (C8, R45; 11.7a, editor 13): he speaks from a seat, his bubble over his plate, the plate
 * the start card's cast wears (a `--team-a` square and his name; not the board's Seats plate, G6), at the seat's start,
 * the bubble's tail pointing down at it, as at his seat on the board. For the eye only: the page's live region says the
 * line once (LearnPage).
 */
function StipeSeat({ name, line, large, width, className }: { name: string; line: string; large: boolean; width: number; className?: string }) {
    return (
        <div data-testid="guide-stipe" aria-hidden="true" className={cx('flex flex-col items-start gap-1.5 self-start', className)}>
            <Coffee name={name} line={line} large={large} width={width} />
            <CastPlate data-testid="guide-stipe-plate" seat={{ name, team: 'A' }} />
        </div>
    );
}

/**
 * Stipe back with the coffee: one bubble in the lesson's form (Task 10c, board.css), his name in his team's colour
 * (mine, A) over the line, on ink, the pixel tail at its bottom left, over his plate; at most `width` wide, in the
 * footnote type, or off a phone in the callout type, as the board's on desktop. A static copy of CoachLayer's Bubble:
 * that one is private to the board's layer and bound to its placement (a seat's anchor, the strip's tails and line
 * clamps, the board's `coach-bubble`). It fades in with the finish (spring.quick, or under reduced motion the fade) and
 * stays.
 */
function Coffee({ name, line, large, width }: { name: string; line: string; large: boolean; width: number }) {
    const reduced = useReducedMotion();
    return (
        <m.div data-testid="guide-coffee" className="board-lesson__bubble" style={{ maxWidth: width }}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={reduced ? fade : spring.quick}>
            <span className="board-lesson__tail" data-side="bottom-left" />
            <span className="board-lesson__body">
                <span className="board-lesson__name t-caption text-team-a">{name}</span>
                <span className={cx('board-lesson__line', large ? 't-callout' : 't-footnote')}>{line}</span>
            </span>
        </m.div>
    );
}
