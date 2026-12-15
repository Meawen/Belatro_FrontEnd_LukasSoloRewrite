// Škola bele (/learn, redesign spec §5, §8): hand 1 on the real board, signed out, at both phone orientations and the
// desktop, in Croatian, with an English set for the start card, a goal and the finish; the goal, the challenge and the
// finish also on the small sideways phone (667×323, editor review S7). It replaces hr.mjs's hr-guide-step. The scene
// format is documented at the top of e2e/visual.mjs.
//
// Each setup plays hand 1 from the start card to its moment as a learner does: the moves of
// src/guide/hand1.recording.json in order, each once its goal line shows and its target takes a press (the step's suit,
// card, bela or Challenge, picked by their data attributes, the same in either language; the bela prompt's and "Zašto?"'s
// buttons by their names, in the scene's language). Every press is a pointer's, at a point of the button that takes it
// (a fanned card is mostly under its neighbour), and the pointer then leaves for the page's corner, so no hover lifts a
// card in the shot; the page's own focus moves then follow a pointer, as for a learner who taps.
// The harness fixes the page's Date (lib.mjs, FROZEN_TIME), and play opens only once Date passes the declaration pause
// (the board's playOpensAt). So a setup lets the page's Date run (Playwright's clock, setSystemTime) and runs the clock
// on in steps (runFor): the table's timers fire in order and the page renders between them, so a hand takes seconds,
// not a minute. At its moment the setup lets the frame draw, then stops the clock (pauseAt), so a beat's hold, a
// bubble's 6 s and the table's pace stand still for the shot.
// At 667×323 the hand result has no goal room (R37): the challenge's goal line never shows there, so neither the
// challenge nor the finish can be played to at that size. Those two scenes play at 812×375 and turn the window to
// 667×323 at their moment, where the page follows it (`playAt`); the goal is played at 667×323 itself.
import { readFileSync } from 'node:fs';
import { FROZEN_TIME, parseViewport } from '../lib.mjs';

const SIZES = ['375x812', '812x375', '1440x900'];
// the small sideways phone (S7)
const SMALL = '667x323';
// where a moment that 667×323 can't reach is played (R37), the window then turned to 667×323
const SMALL_VIA = { [SMALL]: '812x375' };
// the guide's counts (spec §9), answered as the server does
const API = [{ 'POST /api/public/guide-events': { status: 204 } }];
// B8's recording, as the page replays it: 16 steps, dalje to foulFound
const { steps: STEPS } = JSON.parse(readFileSync(new URL('../../../src/guide/hand1.recording.json', import.meta.url), 'utf8'));
// the buttons picked by name (src/i18n/catalog): the start card's (t.guide.start.action), the bela prompt's Play + Bela
// (t.board.bela.playBela) and the goal's "Zašto?" (t.guide.why.label)
const START = { hr: 'Sjedni za stol', en: 'Take a seat' };
const PLAY_BELA = { hr: 'Baci + bela', en: 'Play + Bela' };
const WHY = { hr: 'Zašto?', en: 'Why?' };
// how far the page's clock is run at a time, and at most in all (the hand takes about a minute)
const STEP_MS = 200;
const LIMIT_MS = 180000;
// real time for the moment's frame to draw before the clock stops (the motion values settle on the next frames)
const DRAW_MS = 300;
const PAUSE_AHEAD_MS = 250;

/** What the learner presses for a move: the suit (ringed), the card, or Challenge (ringed) in the hand result. */
function targetOf(move) {
    if (move.kind === 'bid') return `.board-bid__suit[data-suit="${move.trump}"]`;
    if (move.kind === 'play') return `[data-testid="hand-card"][data-card="${move.card.boja}-${move.card.rank}"]`;
    if (move.kind === 'challenge') return '[data-testid="hand-result"] button[data-marked]';
    throw new Error(`learn.mjs: the recording's move ${JSON.stringify(move)} is not a bid, a card or a challenge`);
}

const there = async (page, selector) => (await page.locator(selector).count()) > 0;

/** A pointer's press on `button` (a Locator), at the first point (across its middle, then higher and lower) that hits it. */
export async function press(page, button) {
    const point = await button.evaluate((element) => {
        const box = element.getBoundingClientRect();
        for (const at of [0.5, 0.35, 0.2, 0.65]) {
            const y = box.top + box.height * at;
            for (let x = box.left + 2; x < box.right - 2; x += 2) if (element.contains(document.elementFromPoint(x, y))) return { x, y };
        }
        return null;
    });
    if (!point) throw new Error(`learn.mjs: no point of ${button} takes a press`);
    await page.mouse.click(point.x, point.y);
    await page.mouse.move(0, 0);
}

/** Runs the page's clock on until `ready()` holds. */
async function runUntil(page, ready, what) {
    for (let ran = 0; !(await ready()); ran += STEP_MS) {
        if (ran > LIMIT_MS) throw new Error(`learn.mjs: ${what} not reached in ${LIMIT_MS / 1000} s of the page's time`);
        await page.clock.runFor(STEP_MS);
    }
}

/** Runs the page's clock on until `selector` shows. */
const runTo = (page, selector, what) => runUntil(page, () => there(page, selector), what);

/**
 * From the start card, plays hand 1 up to the step `lesson`: a move's goal line shows and its target takes a press
 * (guide-goal), or a beat's lines are said (guide-beat, on the live region's hidden lines). With no lesson, up to the
 * finish. The beats on the way hold and move on as the clock runs.
 */
export async function playTo(page, lang, lesson = null) {
    await page.clock.setSystemTime(FROZEN_TIME);
    const start = page.getByTestId('guide-start').getByRole('button', { name: START[lang], exact: true });
    await start.waitFor();
    await press(page, start);
    for (const step of STEPS) {
        const at = step.lesson === lesson;
        if (!step.move && !at) continue;
        const marker = `[data-testid="${step.move ? 'guide-goal' : 'guide-beat'}"][data-lesson="${step.lesson}"]`;
        const target = step.move ? targetOf(step.move) : null;
        await runUntil(page, async () => (await there(page, marker)) && (!target || (await there(page, `${target}:enabled`))), `the step ${step.lesson}`);
        if (at) return;
        await press(page, page.locator(target));
        if (step.move.declareBela) await playBela(page, lang);
    }
    if (lesson) throw new Error(`learn.mjs: no step ${lesson} in the recording`);
    await runTo(page, '[data-testid="guide-finish"]', 'the finish');
}

/** The bela prompt over the trump Kralj, up: its Play + Bela pressed. */
async function playBela(page, lang) {
    const bela = page.getByTestId('bela-prompt').getByRole('button', { name: PLAY_BELA[lang], exact: true });
    await bela.waitFor();
    await press(page, bela);
}

/** The step's move pressed (playTo stops just before it). */
const pressMove = (page, lesson) => press(page, page.locator(targetOf(STEPS.find((step) => step.lesson === lesson).move)));

/**
 * The moment drawn, the page's clock stops: nothing timed moves on before the shot. It stops a little ahead of the
 * page's last Date (pauseAt can't go back, and the page reads Date on); every moment holds far longer than that.
 */
export async function freeze(page) {
    await page.waitForTimeout(DRAW_MS);
    const now = await page.evaluate(() => Date.now());
    await page.clock.pauseAt(now + PAUSE_AHEAD_MS);
}

/** Each moment, reached from the start card; the scene then stops the clock (but at the start card, which runs none). */
const MOMENTS = {
    // the start card (§5.2): the pixel title, one line, the table's plates, "Sjedni za stol", Exit and where it goes
    start: (page) => page.getByTestId('guide-start').waitFor(),
    // the opener (§5.3), on Ivo's pass: Stipe's line from my seat, my plate still "Stipe"
    opener: (page, lang) => playTo(page, lang, 'dalje'),
    // the mus (§5.3): my bid panel, its four suit buttons ringed, and the goal line
    mus: (page, lang) => playTo(page, lang, 'mus'),
    // the first card (§5.4, §5.7): the goal line, the Tref cards lifted and the rest dimmed
    goal: (page, lang) => playTo(page, lang, 'followSuit'),
    // "Zašto?" (§5.4, §5.10) at the first card: the sheet with the move's full rule, named by its goal line
    why: async (page, lang) => {
        await playTo(page, lang, 'followSuit');
        await press(page, page.getByTestId('coach-goal').getByRole('button', { name: WHY[lang], exact: true }));
        await runTo(page, '[data-testid="guide-why"]', 'the "Zašto?" sheet');
    },
    // a refused card (§5.4): a Herc tapped at the first card slides back, and Ana says why
    refused: async (page, lang) => {
        await playTo(page, lang, 'followSuit');
        const herc = '[data-testid="hand-card"][data-card="HERC-SEDMICA"]';
        await runTo(page, `${herc}:enabled`, 'the 7 Herc enabled');
        await press(page, page.locator(herc));
        await runUntil(page, async () => (await there(page, '[data-testid="guide-refusal"]')) && (await there(page, '[data-testid="coach-bubble"]')), 'the refusal');
    },
    // bela (§5.4): the trump Kralj pressed, its prompt up over it, "Baci + bela" to choose
    bela: async (page, lang) => {
        await playTo(page, lang, 'bela');
        await pressMove(page, 'bela');
        await page.getByTestId('bela-prompt').getByRole('button', { name: PLAY_BELA[lang], exact: true }).waitFor();
    },
    // a story beat (§5.5): Mara on Ivo's Kralj Tref, the deck at 16
    beat: (page, lang) => playTo(page, lang, 'foulSeen'),
    // the deck mid-hand (§5.8): after trick 4, 16 of 32, at the next move (Ana has trumped, follow Tref)
    deck: (page, lang) => playTo(page, lang, 'followAfterCut'),
    // the deck with Pik in it (S6): after trick 7, 28 of 32, five of Pik's eight slots filled (trick 7 brought four), at
    // the last trick's move
    pik: (page, lang) => playTo(page, lang, 'lastTrick'),
    // padanje (§5.5): the hand result's sheet, our side short ("Pad!"), once the beat's second line is said, Mara's
    // "… ali čekaj" (after Ivo's "Pad!")
    padanje: async (page, lang) => {
        await playTo(page, lang, 'padanje');
        await runTo(page, '[data-testid="hand-result"]', 'the hand result');
        await runTo(page, '[data-testid="coach-bubble"][data-seat="mara"]', 'Mara\'s line at padanje');
    },
    // the challenge (§5.5, US-14): the hand result with Challenge ringed, the deck at 32 / 32 (where it has a room: at
    // 667×323 the result has none, R37)
    challenge: async (page, lang) => {
        await playTo(page, lang, 'challenge');
        await runTo(page, '[data-testid="guide-deck"][data-count="32"]', 'the deck at 32');
    },
    // the finish (§5.9): "Špil je tvoj." over the full deck, the score, Stipe's coffee, hand 2, again, Exit, the guest's
    // line
    finish: (page, lang) => playTo(page, lang),
};

/**
 * The moment's scene in `lang` at `sizes`: Croatian as `learn-<moment>`, English as `learn-<moment>-en`. A size in
 * `playAt` is played at the size it names, and the window turned to it at the moment.
 */
const scene = (moment, lang, { sizes = SIZES, playAt = {} } = {}) => ({
    name: `learn-${moment}${lang === 'hr' ? '' : `-${lang}`}`,
    path: '/learn',
    viewports: sizes,
    lang,
    user: null,
    api: API,
    setup: async (page) => {
        const shot = page.viewportSize();
        const via = playAt[`${shot.width}x${shot.height}`];
        if (via) await page.setViewportSize(parseViewport(via));
        await MOMENTS[moment](page, lang);
        if (via) await page.setViewportSize(shot);
        if (moment !== 'start') await freeze(page);
    },
});

export default [
    scene('start', 'hr'),
    scene('opener', 'hr'),
    scene('mus', 'hr'),
    scene('goal', 'hr', { sizes: [...SIZES, SMALL] }),
    scene('why', 'hr'),
    scene('refused', 'hr'),
    scene('bela', 'hr'),
    scene('beat', 'hr'),
    scene('deck', 'hr'),
    scene('pik', 'hr'),
    scene('padanje', 'hr'),
    scene('challenge', 'hr', { sizes: [...SIZES, SMALL], playAt: SMALL_VIA }),
    scene('finish', 'hr', { sizes: [...SIZES, SMALL], playAt: SMALL_VIA }),
    ...['start', 'goal', 'finish'].map((moment) => scene(moment, 'en')),
];
