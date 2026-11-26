// The capacity brakes (capacity spec §6, §8), in English; the Croatian copies are in hr.mjs. A new game the server won't
// start now, where it was to start: the landing page's Bots door, Škola bele's hand 2, Doma's Play now, a host's Start,
// the ranked queue's line; a guest's game ended to make room (the cut sheet) and a refused rematch, on the dev board's end
// sheet at every board-fit size of board-end; and /admin's New games at a busy moment. The guest's and Škola bele's
// helpers below serve hr.mjs too, with its words.
// The refusals are the backend's 503s with their codes (CapacityRefusedException: GUESTS_PAUSED, NEW_GAMES_PAUSED), the
// queue's `paused` flag (QueueStatusDTO) and the dev board's endReason= and refusal=. The scene format is documented at
// the top of e2e/visual.mjs.
import { readFileSync } from 'node:fs';
import { FROZEN_TIME, fakeToken } from '../lib.mjs';
import admin from './admin.mjs';
import bots from './bots.mjs';
import home from './home.mjs';
import { IN_QUEUE, STATUS, fakeServer } from './ranked.mjs';

const BOTH = ['1440x900', '375x812'];
/**
 * The end sheet at board-end's sizes in board.mjs, its board-fit windows among them (capacity spec §8: every surface keeps
 * working on every board-fit size): both phone orientations and the desktop, then an iPhone SE upright in Safari (2×) and
 * a laptop (1×).
 */
export const END_SIZES = ['375x812', '812x375', '1440x900', '375x553', '1366x641'];
/** An iPhone 14 sideways in Safari, at its 3×: a scene of its own (one dpr per scene), named "-3x" as board.mjs's. */
export const END_3X = { suffix: '-3x', dpr: 3, viewports: ['844x340'] };
/** An end-sheet scene at END_SIZES, and its "-3x" copy at END_3X. */
const atEndSizes = (scene) => [
    { ...scene, viewports: END_SIZES },
    { ...scene, name: `${scene.name}${END_3X.suffix}`, viewports: END_3X.viewports, dpr: END_3X.dpr },
];

/** The capacity gate's answer to a start (B4's CapacityRefusedException through ErrorCodes): 503, its sentence and code. */
export const GUESTS_PAUSED = { status: 503, json: { error: "Guests can't start a game right now", code: 'GUESTS_PAUSED' } };
export const NEW_GAMES_PAUSED = { status: 503, json: { error: 'New games are paused', code: 'NEW_GAMES_PAUSED' } };

/**
 * Presses the button named `button` (in `within`, a locator's maker, or the page) and waits for the capacity notice named
 * `title` (CapacityNotice: the banner's region, named by its title; it takes focus as it shows).
 */
export const refusedOn = (button, title, within = (page) => page) => async (page) => {
    await within(page).getByRole('button', { name: button, exact: true }).click();
    await page.getByRole('region', { name: title, exact: true }).waitFor();
};

/** The ranked queue with `paused: true` (capacity spec §8): queued, and the line under the queue status. */
export const queuedPaused = (leave, line, retry) => async (page) => {
    await fakeServer(page, { [STATUS]: { ...IN_QUEUE, paused: true } }, retry);
    await page.getByRole('button', { name: leave, exact: true }).waitFor();
    await page.getByText(line, { exact: true }).waitFor();
};

// a guest (POST /api/auth/guest stores user.guest true; the server names it gost_ and four digits)
export const GUEST = { id: 'g1', username: 'gost_4821', guest: true };

/** GET /api/auth/signup-status (spec §2.2): open, or full (the waitlist). */
export const signup = (open) => ({ 'GET /api/auth/signup-status': { json: { open } } });

/** A guest's own questions (GET /user/me, and no game running). */
export const guestMe = {
    'GET /user/me': {
        json: {
            id: GUEST.id, username: GUEST.username, email: null, pendingEmail: null, emailVerified: false, roles: ['ROLE_USER'],
            deletionRequested: false, guest: true,
        },
    },
    'GET /user/me/active-game': { status: 204 },
};

/** A visitor made a guest on the way to a bot game (POST /api/auth/guest: a session the SPA accepts), then the guest's questions. */
export const madeGuest = { 'POST /api/auth/guest': { json: { token: fakeToken(GUEST), user: GUEST, message: null } }, ...guestMe };

/** The landing page's door headed `name` (an article named by its heading): Bots, Botovi. */
export const door = (name) => (page) => page.getByRole('article').filter({ has: page.getByRole('heading', { name, exact: true }) });

/** B8's recording of hand 1, as Škola bele replays it: 16 steps, each a lesson and the move it asks for (or none). */
const HAND1 = JSON.parse(readFileSync(new URL('../../../src/guide/hand1.recording.json', import.meta.url), 'utf8')).steps;

/**
 * Škola bele's hand 1 on rails to its end, as e2e/gameplay.mjs's learn flow plays it: at each step its lesson shows and is
 * said, then Next, the step's bid, its card (with "Play + Bela" for bela) or the challenge; then hand 2 is refused
 * (capacity spec §8 row 3: the existing bots-away line; Play hand 2 stays, it is the Try again). `words` are the
 * catalog's, in the scene's language (`deal`, `next`, `call`, `playBela`, `challenge`, `done`, `play`, `botsAway`). The
 * guide reads Date for its pauses (the declarations, when play opens), and the harness holds Date still: while this
 * waits, the page's Date moves on with the waiting.
 */
export const hand2Refused = (words) => async (page) => {
    let now = FROZEN_TIME;
    const until = async (ready, what) => {
        for (let waited = 0; waited < 60000; waited += 250) {
            if (await ready()) return;
            now += 250;
            await page.clock.setFixedTime(now);
            await page.waitForTimeout(250);
        }
        throw new Error(`Škola bele never got to ${what}`);
    };
    const said = () => page.evaluate(() => (document.querySelector('[data-testid="guide-said"]')?.textContent ?? '').trim() !== '');
    await page.getByRole('button', { name: words.deal, exact: true }).click();
    for (const { lesson, move } of HAND1) {
        const panel = page.locator(`[data-testid="lesson-panel"][data-lesson="${lesson}"]`);
        // the learner is at it: the lesson is said only then
        await until(async () => (await panel.count()) > 0 && (await said()), `the step ${lesson}`);
        if (!move) {
            await panel.getByRole('button', { name: words.next, exact: true }).click();
        } else if (move.kind === 'bid') {
            await page.getByRole('button', { name: words.call, exact: true }).click();
        } else if (move.kind === 'play') {
            // the fan's cards overlap, so the click goes to the card itself
            const card = page.locator(`[data-testid="hand-card"][data-card="${move.card.boja}-${move.card.rank}"]`);
            await until(() => card.isEnabled(), `${lesson}'s card`);
            await card.dispatchEvent('click');
            if (move.declareBela) await page.getByRole('button', { name: words.playBela, exact: true }).click();
            await until(async () => (await card.count()) === 0, `${lesson}'s card leaving the hand`);
        } else {
            await page.getByTestId('hand-result').getByRole('button', { name: words.challenge, exact: true }).click();
        }
    }
    const done = page.getByRole('heading', { level: 1, name: words.done, exact: true });
    await until(() => done.isVisible(), 'the end of hand 1');
    await page.getByRole('button', { name: words.play, exact: true }).click();
    await page.getByRole('alert').filter({ hasText: words.botsAway }).waitFor();
};

/** carol (team A) on the dev board, as board.mjs's board(), with the rest of the query. */
const board = (query) => `/dev/board?controls=0&skip=1&effects=off&seat=carol&${query}`;
/** At the end, as board.mjs's board-end: the deciding hand played out at 990:900. */
const end = (extra) => board(`at=game-over&scores=990,900${extra}`);
/** Mid-hand, as board-mid-trick (two cards down), from 412:538: where a cut lands, both scores short of 1001. */
const midHand = (extra) => board(`at=play:bob:PIK-BABA&scores=412,538${extra}`);

/**
 * GET /admin/capacity at a busy moment: guests stopped by the switch (Accounts only), bot games at the ceiling and guests
 * at their share, the load over the lower level, two guest games cut and one automatic pause today. The limits are the
 * spec's defaults (§4.3).
 */
const BUSY = {
    newGames: 'ACCOUNTS_ONLY', botGames: 5, guestGames: 3, tables: 2, load: 'LOWER', latenessMs: 412, guestGamesCutToday: 2,
    autoPausesToday: 1, botGameCeiling: 5, guestShare: 3, tableCap: 5, cpuLowerMs: 250, cpuHigherMs: 1000,
};

/** Scrolls New games' limits (the panel around the form with the ceiling's field) to the top of the window. */
async function toLimits(page) {
    const form = page.locator('form').filter({ has: page.locator('input[name="botGameCeiling"]') });
    await form.evaluate((element) => element.parentElement.scrollIntoView({ block: 'start', behavior: 'instant' }));
}

const doma = home.find((scene) => scene.name === 'home');
const ready = bots.find((scene) => scene.name === 'bots-host-ready');
const adminPage = admin.find((scene) => scene.name === 'admin');

export default [
    // A visitor's Bots refused while guests wait: made a guest, the door says "Lots of players right now" with Sign up and
    // Try again; the guest's name above the doors
    {
        name: 'capacity-landing-guests-paused', path: '/', viewports: BOTH, user: null,
        api: [signup(true), madeGuest, { 'POST /lobbies/bot-game': GUESTS_PAUSED }],
        setup: refusedOn('Play now', 'Lots of players right now', door('Bots')),
    },
    // the same while signup is full: the main button is the waitlist's, "Waitlist"
    {
        name: 'capacity-landing-guests-paused-full', path: '/', viewports: BOTH, user: null,
        api: [signup(false), madeGuest, { 'POST /lobbies/bot-game': GUESTS_PAUSED }],
        setup: refusedOn('Play now', 'Lots of players right now', door('Bots')),
    },
    // Škola bele's hand 2 refused (new games paused): the bots-away line, Play hand 2 still there to try again
    {
        name: 'capacity-guide-hand2-refused', path: '/learn', viewports: BOTH, user: null, fullPage: true,
        api: [{ 'POST /api/public/guide-events': { status: 204 } }, madeGuest, { 'POST /lobbies/bot-game': NEW_GAMES_PAUSED }],
        setup: hand2Refused({
            deal: 'Deal the cards', next: 'Next', call: 'Call Herc', playBela: 'Play + Bela', challenge: 'Challenge',
            done: 'Hand 1 done', play: 'Play hand 2', botsAway: "Bots aren't available right now.",
        }),
    },
    // Doma's Play now refused while new games are paused: the banner in the Against bots panel, with Try again
    {
        ...doma, name: 'capacity-doma-paused', api: [...doma.api, { 'POST /lobbies/bot-game': NEW_GAMES_PAUSED }],
        setup: refusedOn('Play now', 'New games are paused for a moment'),
    },
    // the host's Start at a full table (three bots) refused: the same banner above the table, host only
    {
        ...ready, name: 'capacity-table-paused', api: [...ready.api, { 'POST /lobbies/b1/start-match': NEW_GAMES_PAUSED }],
        setup: refusedOn('Start match', 'New games are paused for a moment'),
    },
    // queued while matchmaking is paused: the line under the queue status, the place kept for up to 10 minutes
    {
        name: 'capacity-ranked-paused', path: '/play', viewports: BOTH, user: { id: 'u1', username: 'ana_k' }, api: ['player.json'],
        setup: queuedPaused('Leave Queue', 'New games are paused for a moment. Your place in the queue is kept for up to 10 minutes.'),
    },
    // a guest's game cut to make room mid-hand (endReason MADE_ROOM): "We needed your seat.", why, the score row at 412:538,
    // Sign up and Back
    ...atEndSizes({ name: 'capacity-cut', path: midHand('&endReason=MADE_ROOM&guest=1') }),
    // a guest's Play again refused while guests wait: Play again (the retry) and Back, then the notice with Sign up, now the
    // main button and the guest's one sign-up (no Try again, no Play with people)
    ...atEndSizes({ name: 'capacity-rematch-refused', path: end('&refusal=guestsPaused&guest=1') }),
    // a member's Play again refused while new games are paused: Play again stays the main button (the retry), then Home,
    // the paused notice's words and Match details
    ...atEndSizes({ name: 'capacity-rematch-paused', path: end('&refusal=newGamesPaused') }),
    // /admin's New games at a busy moment: Accounts only, 5 / 5 bot games, 3 / 3 guests, the lower CPU level at 412 ms (the
    // desktop's first screen holds the whole section; a phone's, the switch and the tiles)
    { ...adminPage, name: 'capacity-admin', api: [...adminPage.api, { 'GET /admin/capacity': { json: BUSY } }] },
    // the same on a phone, scrolled to the limits: the five fields, their footnote and Save limits
    {
        ...adminPage, name: 'capacity-admin-limits', viewports: ['375x812'], api: [...adminPage.api, { 'GET /admin/capacity': { json: BUSY } }],
        setup: toLimits,
    },
];
