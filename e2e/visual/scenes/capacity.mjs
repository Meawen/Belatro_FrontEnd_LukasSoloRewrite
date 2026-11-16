// The capacity brakes (capacity spec §6, §8), in English; the Croatian copies are in hr.mjs. A new game the server won't
// start now, where it was to start: Doma's Play now, a host's Start, the ranked queue's line; a guest's game ended to
// make room (the cut sheet) and a refused rematch, on the dev board's end sheet; and /admin's New games at a busy moment.
// The refusals are the backend's 503s with their codes (CapacityRefusedException: GUESTS_PAUSED, NEW_GAMES_PAUSED), the
// queue's `paused` flag (QueueStatusDTO) and the dev board's endReason= and refusal=. The scene format is documented at
// the top of e2e/visual.mjs.
import admin from './admin.mjs';
import bots from './bots.mjs';
import home from './home.mjs';
import { IN_QUEUE, STATUS, fakeServer } from './ranked.mjs';

const BOTH = ['1440x900', '375x812'];
/** The end sheet at board-end's sizes in board.mjs: both phone orientations and the desktop. */
const SIZES = ['375x812', '812x375', '1440x900'];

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

/** carol (team A) at the dev board's end, as board.mjs's board-end: the deciding hand played out at 990:900. */
const end = (extra) => `/dev/board?controls=0&skip=1&effects=off&seat=carol&at=game-over&scores=990,900${extra}`;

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
    // a guest's game cut to make room (endReason MADE_ROOM): "We needed your seat.", why, Sign up and Back; the score row
    { name: 'capacity-cut', path: end('&endReason=MADE_ROOM&guest=1'), viewports: SIZES },
    // a guest's Play again refused while guests wait: the notice under it with Sign up (now the main button) and Try again
    { name: 'capacity-rematch-refused', path: end('&refusal=guestsPaused&guest=1'), viewports: SIZES },
    // a member's Play again refused while new games are paused: the paused notice, Play again stays the main button
    { name: 'capacity-rematch-paused', path: end('&refusal=newGamesPaused'), viewports: SIZES },
    // /admin's New games at a busy moment: Accounts only, 5 / 5 bot games, 3 / 3 guests, the lower CPU level at 412 ms (the
    // desktop's first screen holds the whole section; a phone's, the switch and the tiles)
    { ...adminPage, name: 'capacity-admin', api: [...adminPage.api, { 'GET /admin/capacity': { json: BUSY } }] },
    // the same on a phone, scrolled to the limits: the five fields, their footnote and Save limits
    {
        ...adminPage, name: 'capacity-admin-limits', viewports: ['375x812'], api: [...adminPage.api, { 'GET /admin/capacity': { json: BUSY } }],
        setup: toLimits,
    },
];
