import { Link } from 'react-router-dom';
import { Button } from '../ui/Button';
import { PixelIcon } from '../ui/PixelIcon';
import { Sheet } from '../ui/Sheet';
import { CapacityNotice } from '../capacity/CapacityNotice';
import type { BoardModel } from './model/boardModel';
import type { RematchState } from '../../hooks/useRematch';
import type { CapacityRefusal } from '../../types/capacity';
import { useT } from '../../i18n/t';

export interface EndSheetProps {
    model: BoardModel;
    open: boolean;
    rematch?: RematchState;
    /** The way out (open beta §6): Doma for a member, Natrag (the landing page) for a guest. */
    onLeave: () => void;
    /** A guest (spec §3.3): no Match details, a member-only page. */
    guest?: boolean;
    /** A guest's "Igraj s ljudima" (open beta §6): sign up. */
    onSignUp?: () => void;
    /** Signup is full: a guest's sign-up button names the waitlist, "Red za stol" (Ruling 6); it goes to sign-up either way. */
    signupFull?: boolean;
    /** Why the server wouldn't start the rematch (useRematch's `refused`, capacity spec §8): its line under Play again. */
    refusal?: CapacityRefusal | null;
}

/**
 * The end of the game (spec §5.4, R-20, R-25, R-45, US-38, US-39): a non-modal sheet docked at the
 * bottom of the board. The winner line or why it ended (`end-reason`), the final score (no test ids),
 * then Play again with the votes after a game a rematch may follow, and the ways out: Doma for a member, Igraj s
 * ljudima and Natrag for a guest; and Match details (not for a guest). A guest's game cut to make room (capacity spec
 * §8) offers Registriraj se (Red za stol while signup is full) first, then Natrag; a refused rematch says why under
 * Play again, which is its retry (a new vote): one button per action, so the line has no Try again of its own, and a
 * guest's line with its own sign-up stands in for Igraj s ljudima.
 */
export function EndSheet({ model, open, rematch, onLeave, guest, onSignUp, signupFull = false, refusal }: EndSheetProps) {
    const t = useT();
    const end = model.end;
    const mine = model.myTeam ?? 'A';
    const score = (team: 'A' | 'B') => (team === 'A' ? model.scores.a : model.scores.b);
    // open beta §6: a member goes Doma, a guest back to the landing page; a guest may also sign up
    const away = guest ? t.common.back : t.titles.home;
    const signUp = guest && onSignUp && <Button variant="secondary" onClick={onSignUp}>{t.board.end.withPeople}</Button>;
    // capacity spec §8: the server cleared the votes; Play again (a new vote) is the retry, so the line shows only while
    // one may go out
    const refused = rematch && refusal && rematch.cancelledBy === null && !rematch.expired ? refusal : null;
    // one main button (spec §8): a guest's line while guests wait leads with Sign up, as the notice decides, and that is
    // the guest's one sign-up (Igraj s ljudima goes); a line of words alone leaves Play again the main one, as Doma's
    // Igraj odmah beside its banner (mockup 3)
    const lineLeads = refused === 'guestsPaused' && guest && onSignUp;
    return (
        <Sheet open={open && end !== null} onClose={() => {}} title={end?.title ?? t.game.end.over} modal={false} dismissible={false} side="bottom" className="board-dock">
            {end && (
                <div className="board-end">
                    {end.winnerLine && <p className="t-headline">{end.winnerLine}</p>}
                    {end.reason && <p data-testid="end-reason" className="t-body text-text-2">{end.reason}</p>}
                    <p className="board-end__score">
                        <span className="t-caption text-text-2">Mi</span>
                        <span className="t-score-xl">{score(mine)}</span>
                        <span className="t-score-xl text-text-3" aria-hidden="true">:</span>
                        <span className="t-score-xl">{score(mine === 'A' ? 'B' : 'A')}</span>
                        <span className="t-caption text-text-2">Vi</span>
                    </p>
                    {rematch && end.rematchOffered ? (
                        // R-45: Play again votes; going away declines it for everyone (GamePageConnected)
                        <div className="board-end__rematch">
                            <p data-testid="rematch-votes" className="t-callout">{t.board.end.votes(rematch.votes)}</p>
                            {rematch.cancelledBy && <p className="t-callout text-danger-text">{t.board.end.left(rematch.cancelledBy)}</p>}
                            {rematch.expired && !rematch.cancelledBy && <p className="t-callout text-danger-text">{t.board.end.expired}</p>}
                            <div className="board-end__actions">
                                {/* one vote: off once mine went out, until the rematch starts, is declined or expires (R29) */}
                                <Button
                                    variant={lineLeads ? 'secondary' : 'primary'}
                                    onClick={rematch.playAgain}
                                    disabled={rematch.voted || rematch.cancelledBy !== null || rematch.expired}
                                >
                                    {t.board.end.playAgain}
                                </Button>
                                {!lineLeads && signUp}
                                <Button variant="secondary" onClick={onLeave}>{away}</Button>
                            </div>
                            {/* its focus leaves the sheet's body where it is: the result line stays in view in a short window */}
                            {refused && <CapacityNotice refusal={refused} guest={guest === true} signupFull={signupFull} onSignUp={onSignUp} keepScroll />}
                        </div>
                    ) : end.madeRoom && guest && onSignUp ? (
                        // capacity spec §8: the guest's way on is an account, the way out Natrag (no rematch follows a cut)
                        <div className="board-end__actions">
                            <Button onClick={onSignUp}>{signupFull ? t.auth.waitlist.title : t.guest.needsAccount.signUp}</Button>
                            <Button variant="secondary" onClick={onLeave}>{t.common.back}</Button>
                        </div>
                    ) : (
                        <div className="board-end__actions">
                            <Button onClick={onLeave}>{away}</Button>
                            {signUp}
                        </div>
                    )}
                    {!guest && (
                        <Link to={`/matches/${model.gameId}`} className="board-end__details t-callout font-semibold text-accent">
                            {t.titles.matchDetails}
                            <PixelIcon name="chevron" />
                        </Link>
                    )}
                </div>
            )}
        </Sheet>
    );
}
