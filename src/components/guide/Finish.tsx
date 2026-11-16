import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ErrorAlert } from '../common/ErrorAlert';
import { cardLabel } from '../game/gameView';
import { cardPoints } from '../info/rulesData';
import { Button } from '../ui/Button';
import { DeckGrid } from './DeckGrid';
import { GuideExit, type GuideExitProps } from './GuideExit';
import { useActiveGame } from '../../hooks/useActiveGame';
import { useBotGame } from '../../hooks/useBotGame';
import { authService } from '../../services/authService';
import { getLang } from '../../i18n/lang';
import { useT } from '../../i18n/t';
import type { CardId } from '../board/model/rules';
import type { Boja, Rank } from '../../types/game';

export interface FinishProps {
    /** Hand 1's deck: the cards of its eight tricks, 32 by now. */
    deck: CardId[];
    /** Hand 1's trump: its row is marked. */
    trump: Boja | null;
    /** A visitor with no session: hand 2 makes them a guest, and a line says so. */
    signedOut: boolean;
    /** "Ponovi Školu bele": back to the start card. */
    onAgain: () => void;
    exit: GuideExitProps;
}

/**
 * The finish (redesign §5.9), on the felt: "Špil je tvoj." (its heading takes focus, §6) over the full deck, each card's
 * face a button that says its points in trump and out of it in one line under the grid; then hand 2 against bots in
 * guide mode, Replay, or Exit. A refused start says why and keeps the button; a game already running is offered first,
 * as a plain game.
 */
export function Finish({ deck, trump, signedOut, onAgain, exit }: FinishProps) {
    const t = useT();
    const navigate = useNavigate();
    const heading = useRef<HTMLHeadingElement>(null);
    const [picked, setPicked] = useState<CardId | null>(null);
    // nothing is asked before "Igraj drugo dijeljenje": the running game is looked up only after ALREADY_IN_GAME
    const [lookUp, setLookUp] = useState(false);
    const { gameId: running } = useActiveGame(lookUp);
    const bots = useBotGame({ guide: true, onAlreadyInGame: () => setLookUp(true) });
    // a visitor with no session becomes a guest first, as the landing page's Botovi (decided at click time, from storage)
    const play = () => void bots.play(authService.isAuthenticated() ? undefined : () => authService.startGuest(getLang()));
    useEffect(() => {
        heading.current?.focus();
    }, []);
    let points = '';
    if (picked) {
        const [boja, rank] = picked.split('-') as [Boja, Rank];
        points = t.guide.finish.points(cardLabel({ boja, rank }), cardPoints(rank, true), cardPoints(rank, false));
    }
    return (
        <div data-testid="guide-finish" className="flex flex-col gap-4">
            <h1 ref={heading} tabIndex={-1} className="t-display text-center">{t.guide.finish.title}</h1>
            <div className="flex flex-col items-center gap-2">
                <DeckGrid cards={deck} trump={trump} size="finish" onPick={setPicked} picked={picked} label={t.guide.deck.label(deck.length)} />
                {/* one line under the grid, its height kept while empty, so nothing moves when a card is tapped */}
                <p data-testid="guide-points" aria-live="polite" className="t-callout min-h-[1.45em] text-center font-semibold">{points}</p>
            </div>
            <p className="t-callout">{t.guide.finish.line}</p>
            {signedOut && <p className="t-callout text-text-2">{t.guide.finish.guest}</p>}
            <ErrorAlert message={bots.error} />
            {/* with a game running, hand 2 can't start until it ends: going back to it is the main button (spec §8) */}
            {running && <Button block onClick={() => navigate(`/game/${running}`)}>{t.shell.activeGame.action}</Button>}
            <Button block variant={running ? 'secondary' : 'primary'} loading={bots.starting} onClick={play}>{t.guide.finish.play}</Button>
            <Button block variant="secondary" onClick={onAgain}>{t.guide.finish.again}</Button>
            <GuideExit {...exit} />
        </div>
    );
}
