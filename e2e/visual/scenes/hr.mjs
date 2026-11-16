// The open beta's Croatian scenes (open beta §1.1; plan R2): the site as a first visit sees it, at 375×812 and
// 1440×900. Every scene says `lang: 'hr'` (the harness seeds stiglja:lang with it; every other scene file is English).
// Most reuse another area's scene, its fixtures and its path, under an `hr-` name; the open beta's own pages (the
// landing page, Škola bele, the waitlist, a guest's locked page, a friend's table link) are new here, and so are the
// capacity brakes' refusals there (capacity spec §8). The scene format is documented at the top of e2e/visual.mjs.
// Selectors are the Croatian catalog's words (src/i18n/catalog/hr.ts).
import { readFileSync } from 'node:fs';
import { FROZEN_TIME, fakeToken } from '../lib.mjs';
import board from './board.mjs';
import bots from './bots.mjs';
import capacity, { END_3X, GUESTS_PAUSED, NEW_GAMES_PAUSED, queuedPaused, refusedOn } from './capacity.mjs';
import home from './home.mjs';
import lobby from './lobby.mjs';
import shell from './shell.mjs';

const BOTH = ['1440x900', '375x812'];
// a guest (POST /api/auth/guest stores user.guest true; the server names it gost_ and four digits)
const GUEST = { id: 'g1', username: 'gost_4821', guest: true };

/** GET /api/auth/signup-status (spec §2.2): open, or full (the waitlist). */
const signup = (open) => ({ 'GET /api/auth/signup-status': { json: { open } } });

/** Another area's scene in Croatian at both viewports, under its own name; `extra` overrides. */
function hr(scenes, from, name, extra = {}) {
    const scene = scenes.find((candidate) => candidate.name === from);
    if (!scene) throw new Error(`hr.mjs: no scene ${from}`);
    return { ...scene, name, viewports: BOTH, lang: 'hr', ...extra };
}

/** A capacity end-sheet scene and its "-3x" copy in Croatian, at their own sizes (board-end's board-fit windows). */
const hrEnd = (from, name) => ['', END_3X.suffix].map((suffix) => {
    const scene = capacity.find((candidate) => candidate.name === `${from}${suffix}`);
    return hr(capacity, `${from}${suffix}`, `${name}${suffix}`, { viewports: scene?.viewports });
});

/** A guest's own questions (GET /user/me, and no game running). */
const guestMe = {
    'GET /user/me': {
        json: {
            id: GUEST.id, username: GUEST.username, email: null, pendingEmail: null, emailVerified: false, roles: ['ROLE_USER'],
            deletionRequested: false, guest: true,
        },
    },
    'GET /user/me/active-game': { status: 204 },
};

/** A visitor made a guest on the way to a bot game (POST /api/auth/guest: a session the SPA accepts), then the guest's questions. */
const madeGuest = { 'POST /api/auth/guest': { json: { token: fakeToken(GUEST), user: GUEST, message: null } }, ...guestMe };

/** The landing page's Botovi door (an article named by its heading). */
const botsDoor = (page) => page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Botovi', exact: true }) });

/** B8's recording of hand 1, as Škola bele replays it: 16 steps, each a lesson and the move it asks for (or none). */
const HAND1 = JSON.parse(readFileSync(new URL('../../../src/guide/hand1.recording.json', import.meta.url), 'utf8')).steps;

/**
 * Škola bele's hand 1 on rails to its end, as e2e/gameplay.mjs's learn flow plays it: at each step its lesson shows and is
 * said, then Nastavi, the step's bid, its card (with "Baci + bela" for bela) or the challenge; then hand 2 is refused
 * (capacity spec §8 row 3: the existing bots-away line; Igraj drugo dijeljenje stays, it is the Try again). The guide
 * reads Date for its pauses (the declarations, when play opens), and the harness holds Date still: while this waits, the
 * page's Date moves on with the waiting.
 */
async function hand2Refused(page) {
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
    await page.getByRole('button', { name: 'Podijeli karte', exact: true }).click();
    for (const { lesson, move } of HAND1) {
        const panel = page.locator(`[data-testid="lesson-panel"][data-lesson="${lesson}"]`);
        // the learner is at it: the lesson is said only then
        await until(async () => (await panel.count()) > 0 && (await said()), `the step ${lesson}`);
        if (!move) {
            await panel.getByRole('button', { name: 'Nastavi', exact: true }).click();
        } else if (move.kind === 'bid') {
            await page.getByRole('button', { name: 'Zovi Herc', exact: true }).click();
        } else if (move.kind === 'play') {
            // the fan's cards overlap, so the click goes to the card itself
            const card = page.locator(`[data-testid="hand-card"][data-card="${move.card.boja}-${move.card.rank}"]`);
            await until(() => card.isEnabled(), `${lesson}'s card`);
            await card.dispatchEvent('click');
            if (move.declareBela) await page.getByRole('button', { name: 'Baci + bela', exact: true }).click();
            await until(async () => (await card.count()) === 0, `${lesson}'s card leaving the hand`);
        } else {
            await page.getByTestId('hand-result').getByRole('button', { name: 'Prijavi prekršaj', exact: true }).click();
        }
    }
    const done = page.getByRole('heading', { level: 1, name: 'Prvo dijeljenje je gotovo', exact: true });
    await until(() => done.isVisible(), 'the end of hand 1');
    await page.getByRole('button', { name: 'Igraj drugo dijeljenje', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'Botovi trenutno nisu dostupni.' }).waitFor();
}

/** Škola bele: deals hand 1 and waits for its first lesson ("Licitacija") with Nastavi. */
async function firstLesson(page) {
    await page.getByRole('button', { name: 'Podijeli karte', exact: true }).click();
    await page.locator('[data-testid="lesson-panel"][data-lesson="dalje"]').waitFor();
    await page.getByRole('button', { name: 'Nastavi', exact: true }).waitFor();
}

const doma = home.find((scene) => scene.name === 'home');
// bots.mjs's host with two bots (her own answers, GET /user/me …, and the room's), reseated below
const twoBots = bots.find((scene) => scene.name === 'bots-host-two-bots');
const hostAnswers = twoBots.api.find((source) => source['GET /user/me']);
const room = twoBots.api.find((source) => source['GET /lobbies/b1'])['GET /lobbies/b1'].json;
const [mira] = room.teamAPlayers;
const [botTin] = room.teamBPlayers;

export default [
    // the landing page (spec §4): headline, the pixel table, the doors Škola bele / Botovi / Ljudi
    { name: 'hr-landing', path: '/', viewports: BOTH, lang: 'hr', user: null, api: [signup(true)] },
    // Doma (spec §5): the two halves, "Birtija (4)" from GET /lobbies/open, the stats and the recent matches
    hr(home, 'home', 'hr-doma', { api: [...doma.api, 'lobbies.json'] }),
    // Birtija: four tables (private, one with a member standing, a full one, ana_k's own)
    hr(lobby, 'lobby-list', 'hr-birtija'),
    // a table (the lobby room), seen by its host: both 104-px side seats are team B's bots ("Bot · Ekipa B"), her partner's
    // seat is open ("Slobodno mjesto", with "+ Bot"), Počni partiju disabled beside "Čekamo još 1 igrača."
    hr(bots, 'bots-host-two-bots', 'hr-table', {
        api: [hostAnswers, {
            'GET /lobbies/b1': { json: { ...room, teamAPlayers: [mira], teamBPlayers: [botTin, { id: 'b3', username: 'Bot-Nika', bot: true }] } },
        }],
    }),
    // the board mid-hand: two cards down, carol's turn
    hr(board, 'board-mid-trick', 'hr-board-mid-trick'),
    // a hand result with padanje, seen from dave's seat: with seed 1 dave (the dealer, who must call) and bob declare 70
    // and still fall, so alice and carol write 232 ("Pad! Pali ste.")
    {
        name: 'hr-hand-result-padanje',
        path: '/dev/board?controls=0&skip=1&effects=off&seat=dave&at=window-open&seed=1',
        viewports: BOTH,
        lang: 'hr',
    },
    // the end sheet: the deciding hand played out, Play again with the votes, Match details
    hr(board, 'board-end', 'hr-board-end'),
    // Škola bele (spec §7), hand 1's first lesson in the board's coach slot, signed out
    // (the deal reports its count; the page ignores every answer)
    {
        name: 'hr-guide-step', path: '/learn', viewports: BOTH, lang: 'hr', user: null,
        api: [{ 'POST /api/public/guide-events': { status: 204 } }], setup: firstLesson,
    },
    // the waitlist (spec §2.2): /signup while signup is full
    { name: 'hr-waitlist', path: '/signup', viewports: BOTH, lang: 'hr', user: null, api: [signup(false)], fullPage: true },
    // signup while open: no invite field
    { name: 'hr-signup', path: '/signup', viewports: BOTH, lang: 'hr', user: null, api: [signup(true)], fullPage: true },
    // a guest on a member's page (spec §3.3): Birtija's name, what it is, Registriraj se and the bot game
    {
        name: 'hr-needs-account',
        path: '/lobbies',
        viewports: BOTH,
        lang: 'hr',
        user: GUEST,
        api: [signup(true), guestMe],
    },
    // a friend's table link with no session (spec §3.2): ProtectedRoute sends /lobby/x to /login, the guest door first
    {
        name: 'hr-login-table-door',
        path: '/lobby/x',
        viewports: BOTH,
        lang: 'hr',
        user: null,
        setup: async (page) => {
            await page.getByRole('button', { name: 'Sjedni kao gost', exact: true }).waitFor();
        },
    },
    // Not found, signed out: the public frame with the language switch, the way to the landing page
    hr(shell, 'shell-404-signed-out', 'hr-404-signed-out'),

    // The capacity brakes (capacity spec §8; capacity.mjs has the English). A visitor's Botovi refused while guests wait:
    // made a guest, the door says "Puno je igrača" with Registriraj se and Pokušaj ponovno; the guest's name above the doors
    {
        name: 'hr-landing-guests-paused', path: '/', viewports: BOTH, lang: 'hr', user: null,
        api: [signup(true), madeGuest, { 'POST /lobbies/bot-game': GUESTS_PAUSED }],
        setup: refusedOn('Igraj odmah', 'Puno je igrača', botsDoor),
    },
    // the same while signup is full: the main button is the waitlist's, "Red za stol"
    {
        name: 'hr-landing-guests-paused-full', path: '/', viewports: BOTH, lang: 'hr', user: null,
        api: [signup(false), madeGuest, { 'POST /lobbies/bot-game': GUESTS_PAUSED }],
        setup: refusedOn('Igraj odmah', 'Puno je igrača', botsDoor),
    },
    // the waitlist (/signup while full): its bot game refused; the guest line with Pokušaj ponovno only (the page is the
    // waitlist, so no Red za stol)
    {
        name: 'hr-waitlist-guests-paused', path: '/signup', viewports: BOTH, lang: 'hr', user: null, fullPage: true,
        api: [signup(false), madeGuest, { 'POST /lobbies/bot-game': GUESTS_PAUSED }],
        setup: refusedOn('Igraj protiv botova kao gost', 'Puno je igrača'),
    },
    // Škola bele's hand 2 refused (new games paused): the bots-away line, Igraj drugo dijeljenje still there to try again
    {
        name: 'hr-guide-hand2-refused', path: '/learn', viewports: BOTH, lang: 'hr', user: null, fullPage: true,
        api: [{ 'POST /api/public/guide-events': { status: 204 } }, madeGuest, { 'POST /lobbies/bot-game': NEW_GAMES_PAUSED }],
        setup: hand2Refused,
    },
    // Doma's Igraj odmah refused while new games are paused: the banner in Protiv botova, with Pokušaj ponovno
    hr(capacity, 'capacity-doma-paused', 'hr-doma-paused', { setup: refusedOn('Igraj odmah', 'Nove partije su na kratkoj pauzi') }),
    // queued while matchmaking is paused: the line under the queue status
    hr(capacity, 'capacity-ranked-paused', 'hr-ranked-paused', {
        setup: queuedPaused('Prekini potragu', 'Nove partije su na kratkoj pauzi. Tvoje mjesto u redu čuva se do 10 minuta.', 'Pokušaj odmah'),
    }),
    // a guest's game cut to make room mid-hand: "Trebalo nam je tvoje mjesto.", why, Registriraj se and Natrag
    ...hrEnd('capacity-cut', 'hr-cut'),
    // a guest's Ajmo još jednu! refused while guests wait: Ajmo još jednu! (the retry) and Natrag, then Puno je igrača with
    // Registriraj se, the main button (no Pokušaj ponovno, no Igraj s ljudima)
    ...hrEnd('capacity-rematch-refused', 'hr-rematch-refused'),
    // /admin's Nove partije at a busy moment: Samo računi, the tiles, the limits and their footnote (a phone: the tiles)
    hr(capacity, 'capacity-admin', 'hr-admin-capacity'),
    // the same on a phone, scrolled to the limits and their footnote
    hr(capacity, 'capacity-admin-limits', 'hr-admin-capacity-limits', { viewports: ['375x812'] }),
];
