import { Fragment, useEffect, useRef, useState } from 'react';
import { m } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import { ErrorAlert } from '../common/ErrorAlert';
import { cardLabel } from '../game/gameView';
import { cardPoints } from '../info/rulesData';
import { useMediaQuery } from '../layout/useMediaQuery';
import { Button } from '../ui/Button';
import { Panel } from '../ui/Panel';
import { cx } from '../ui/cx';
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
 * A desktop window too short for the one column with the 44-px faces (R61): that column measured 792 px with the
 * felt's padding in Chromium (hr and en, signed out), so under 820 (28 px for other systems' fonts) it scrolled and hid
 * Exit. From 800 wide the two columns hold the 44-px row (396) beside a right column of at least 292, which keeps the
 * longest line there, the English guest line (287), on one row.
 */
const SHORT_DESK = '(min-width: 800px) and (max-height: 819px)';
/**
 * A phone too short for the roomier one column (fix round 1, I1): with Stipe, the score and the tag that column measured
 * 697 px (hr) and 716 (en, Stipe's line in two rows) with the felt's padding, at 360 and 375 wide, so under 740 (24 px
 * for other systems' fonts) it goes tighter: the heading a size down, closer rows, and 8 px of felt (LearnPage), about
 * 84 px less, so 360×640 holds it. A short landscape window is `split` first (LearnPage asks that first too).
 */
export const SHORT_NARROW = '(max-width: 479px) and (max-height: 739px)';

/**
 * How the finish lays out, so every action is on screen (M1):
 * - `split`: a short landscape window, two columns about 760 wide with the 30-px faces;
 * - `splitWide`: a desktop window too short for one column, two columns with the 44-px faces (R61);
 * - one column elsewhere: `wide` with the 44-px faces where the panel has room for them, `narrow` with the 30-px ones,
 *   and `narrowShort`, the same tighter, on a phone too short for `narrow` (fix round 1).
 */
type FinishLayout = 'split' | 'splitWide' | 'wide' | 'narrow' | 'narrowShort';

function useFinishLayout(): FinishLayout {
    const split = useMediaQuery(SHORT_LANDSCAPE);
    const shortDesk = useMediaQuery(SHORT_DESK);
    const roomy = useMediaQuery(ROOMY);
    const shortNarrow = useMediaQuery(SHORT_NARROW);
    if (split) return 'split';
    if (shortDesk) return 'splitWide';
    if (roomy) return 'wide';
    return shortNarrow ? 'narrowShort' : 'narrow';
}

/**
 * The panel's width and padding per layout: 16 px on a phone (the labelled rows need 284 of a 360-px window's 296); on
 * a short landscape window 12 above and under, so either column (about 288 tall, 6 px apart inside) fits 667×323; with
 * the 44-px faces in two columns, 860 wide at most (the 396-px deck, 32 apart, and a right column up to 384).
 */
const PANEL: Record<FinishLayout, string> = {
    split: 'max-w-[760px] px-4 py-3',
    splitWide: 'max-w-[860px] p-6',
    wide: 'max-w-md p-6',
    narrow: 'max-w-md p-4',
    narrowShort: 'max-w-md px-4 py-3',
};
/** The gap between the lines and the ways on: 6 px in a phone's two columns, 8 on a short phone, else 16. */
const ACTIONS_GAP: Record<FinishLayout, string> = { split: 'gap-1.5', splitWide: 'gap-4', wide: 'gap-4', narrow: 'gap-4', narrowShort: 'gap-2' };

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
 * The finish (redesign §5.9, Task 10b), on the felt: Stipe back with the coffee, "Špil je tvoj." (its heading takes
 * focus, §6) and the hand's score over the full deck, its rows labelled by suit and the trump row tagged. Each card's
 * face is a button that says its points in trump and out of it in one line under the grid; the trump Decko is picked as
 * it shows. Then a line that invites a tap, and the ways on: hand 2 against bots in guide mode, Replay, or Exit. A
 * refused start says why and keeps the button; a game already running is offered first, as a plain game. On a short
 * landscape window, and on a desktop window too short for one column (R61), the deck is the left column and the lines
 * and the ways on the right one, Stipe at its top (over the heading the left column has no room for him at 667×323);
 * elsewhere one column.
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
    const tight = layout === 'split' || layout === 'narrowShort';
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
    // over the heading, centred; at the right column's top, at its start like the lines under it
    const coffee = <Coffee name={speaker} line={t.guide.finish.coffee} large={large} className={split ? 'self-start' : 'self-center'} />;
    return (
        <Panel padding="none" data-testid="guide-finish" data-layout={layout} className={cx('w-full', PANEL[layout])}>
            <div data-columns="" className={split ? cx('grid grid-cols-[auto_minmax(0,1fr)]', large ? 'gap-x-8' : 'gap-x-6') : cx('flex flex-col', tight ? 'gap-2' : 'gap-4')}>
                <div data-column="deck" className={cx('flex flex-col items-center', tight ? 'gap-1.5' : 'gap-2')}>
                    {!split && coffee}
                    <h1 ref={heading} tabIndex={-1} className={cx('text-center', tight ? 't-title' : 't-display')}>{t.guide.finish.title}</h1>
                    <Score {...score} />
                    <DeckGrid cards={deck} trump={trump} size={large ? 'finishLarge' : 'finish'} onPick={setPicked} picked={picked}
                        label={t.guide.deck.label(deck.length)} rowLabels={{ trump: t.guide.finish.trump }} />
                    {/* one line under the grid, its height kept while empty, so nothing moves when a card is tapped */}
                    <p data-testid="guide-points" aria-live="polite" className="t-callout min-h-[1.45em] text-center font-semibold">
                        {picked && <Points card={picked} />}
                    </p>
                </div>
                <div data-column="actions" className={cx('flex flex-col', ACTIONS_GAP[layout], split && 'self-center')}>
                    {split && coffee}
                    <p className="t-callout">{t.guide.finish.tap}</p>
                    {signedOut && <p className="t-callout text-text-2">{t.guide.finish.guest}</p>}
                    <ErrorAlert message={bots.error} />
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

/** A card's points (C4): the catalog's line in the system font, its two numbers in the pixel face at the line's size. */
function Points({ card }: { card: CardId }) {
    const t = useT();
    const [boja, rank] = card.split('-') as [Boja, Rank];
    const parts = t.guide.finish.points(CARD, cardPoints(rank, true), cardPoints(rank, false)).split(/(\d+)/);
    const name = cardLabel({ boja, rank });
    return parts.map((part, i) => (i % 2 === 1
        // the face's own weight: Jersey 10 has only a 400 face, and the line's semibold would be faked (fix round 1, I2)
        ? <span key={i} className="font-pix font-normal">{part}</span>
        : <Fragment key={i}>{part.replace(CARD, name)}</Fragment>));
}

/**
 * Stipe back with the coffee (C8, R45): one bubble in the lesson's form (Task 10c, board.css), his name in his team's
 * colour (mine, A) over the line, on ink, the pixel tail at its bottom left as at his seat; at most 220 wide in the
 * footnote type, or off a phone 280 in the callout type, as the board's on desktop. A static copy of CoachLayer's
 * Bubble: that one is private to the board's layer and bound to its placement (a seat's anchor, the strip's tails and
 * line clamps, the board's `coach-bubble`). It fades in with the finish (spring.quick, or under reduced motion the fade)
 * and stays; it is for the eye, and the page's live region says the line once (LearnPage).
 */
function Coffee({ name, line, large, className }: { name: string; line: string; large: boolean; className: string }) {
    const reduced = useReducedMotion();
    return (
        <m.div data-testid="guide-coffee" aria-hidden="true" className={cx('board-lesson__bubble', className)} style={{ maxWidth: large ? 280 : 220 }}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={reduced ? fade : spring.quick}>
            <span className="board-lesson__tail" data-side="bottom-left" />
            <span className="board-lesson__body">
                <span className="board-lesson__name t-caption text-team-a">{name}</span>
                <span className={cx('board-lesson__line', large ? 't-callout' : 't-footnote')}>{line}</span>
            </span>
        </m.div>
    );
}
