// Škola bele (/learn, redesign spec §5, §8): hand 1 on the real board, signed out, at both phone orientations and the
// desktop, in Croatian, with an English set for the start card, a goal and the finish. It replaces hr.mjs's
// hr-guide-step. The scene format is documented at the top of e2e/visual.mjs.
//
// Each setup plays hand 1 from the start card to its moment as a learner does: the moves of
// src/guide/hand1.recording.json in order, each once its goal line shows (the step's suit, card, bela or Challenge,
// picked by their data attributes, the same in either language). Every press is a pointer's, at a point of the button
// that takes it (a fanned card is mostly under its neighbour), and the pointer then leaves for the page's corner, so no
// hover lifts a card in the shot; the page's own focus moves then follow a pointer, as for a learner who taps.
// The harness fixes the page's Date (lib.mjs, FROZEN_TIME), and play opens only once Date passes the declaration pause
// (the board's playOpensAt). So a setup lets the page's Date run (Playwright's clock, setSystemTime) and runs the clock
// on in steps (runFor): the table's timers fire in order and the page renders between them, so a hand takes seconds,
// not a minute. At its moment the setup lets the frame draw, then stops the clock (pauseAt), so a beat's hold, a
// bubble's 6 s and the table's pace stand still for the shot.
import { readFileSync } from 'node:fs';
import { FROZEN_TIME } from '../lib.mjs';

const SIZES = ['375x812', '812x375', '1440x900'];
// the guide's counts (spec §9), answered as the server does
const API = [{ 'POST /api/public/guide-events': { status: 204 } }];
// B8's recording, as the page replays it: 16 steps, dalje to foulFound
const { steps: STEPS } = JSON.parse(readFileSync(new URL('../../../src/guide/hand1.recording.json', import.meta.url), 'utf8'));
// the start card's button (t.guide.start.action)
const START = { hr: 'Sjedni za stol', en: 'Take a seat' };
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
async function press(page, button) {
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

/**
 * From the start card, plays hand 1 up to the step `lesson`: a move's goal line shows (guide-goal), or a beat's lines
 * are said (guide-beat, on the live region's hidden lines). With no lesson, up to the finish. The beats on the way
 * hold and move on as the clock runs.
 */
async function playTo(page, lang, lesson = null) {
    await page.clock.setSystemTime(FROZEN_TIME);
    const start = page.getByTestId('guide-start').getByRole('button', { name: START[lang], exact: true });
    await start.waitFor();
    await press(page, start);
    for (const step of STEPS) {
        const at = step.lesson === lesson;
        if (!step.move && !at) continue;
        const marker = `[data-testid="${step.move ? 'guide-goal' : 'guide-beat'}"][data-lesson="${step.lesson}"]`;
        const target = step.move && !at ? targetOf(step.move) : null;
        await runUntil(page, async () => (await there(page, marker)) && (!target || (await there(page, `${target}:enabled`))), `the step ${step.lesson}`);
        if (at) return;
        await press(page, page.locator(target));
        if (step.move.declareBela) {
            // the bela prompt over the card: its second button, Play + Bela
            const bela = page.getByTestId('bela-prompt').getByRole('button').nth(1);
            await bela.waitFor();
            await press(page, bela);
        }
    }
    if (lesson) throw new Error(`learn.mjs: no step ${lesson} in the recording`);
    await runUntil(page, () => there(page, '[data-testid="guide-finish"]'), 'the finish');
}

/**
 * The moment drawn, the page's clock stops: nothing timed moves on before the shot. It stops a little ahead of the
 * page's last Date (pauseAt can't go back, and the page reads Date on); every moment holds far longer than that.
 */
async function freeze(page) {
    await page.waitForTimeout(DRAW_MS);
    const now = await page.evaluate(() => Date.now());
    await page.clock.pauseAt(now + PAUSE_AHEAD_MS);
}

const MOMENTS = {
    // the start card (§5.2): the pixel title, one line, "Sjedni za stol", Exit and where it goes
    start: async (page) => {
        await page.getByTestId('guide-start').waitFor();
    },
    // the opener (§5.3), on Ivo's pass: Stipe's line from my seat, my plate still "Stipe"
    opener: async (page, lang) => {
        await playTo(page, lang, 'dalje');
        await freeze(page);
    },
    // the first card (§5.4, §5.7): the goal line, the Tref cards lifted and the rest dimmed
    goal: async (page, lang) => {
        await playTo(page, lang, 'followSuit');
        await freeze(page);
    },
    // a refused card (§5.4): a Herc tapped at the first card slides back, and Ana says why
    refused: async (page, lang) => {
        await playTo(page, lang, 'followSuit');
        const herc = '[data-testid="hand-card"][data-card="HERC-SEDMICA"]';
        await runUntil(page, () => there(page, `${herc}:enabled`), 'the 7 Herc enabled');
        await press(page, page.locator(herc));
        await runUntil(page, async () => (await there(page, '[data-testid="guide-refusal"]')) && (await there(page, '[data-testid="coach-bubble"]')), 'the refusal');
        await freeze(page);
    },
    // a story beat (§5.5): Mara on Ivo's Kralj Tref, the deck at 16
    beat: async (page, lang) => {
        await playTo(page, lang, 'foulSeen');
        await freeze(page);
    },
    // the deck mid-hand (§5.8): after trick 4, 16 of 32, at the next move (Ana has trumped, follow Tref)
    deck: async (page, lang) => {
        await playTo(page, lang, 'followAfterCut');
        await freeze(page);
    },
    // the finish (§5.9): "Špil je tvoj." over the full deck, hand 2, again, Exit, the guest's line
    finish: async (page, lang) => {
        await playTo(page, lang);
        await freeze(page);
    },
};

/** The moment's scene in `lang`: Croatian as `learn-<moment>`, English as `learn-<moment>-en`. */
const scene = (moment, lang) => ({
    name: `learn-${moment}${lang === 'hr' ? '' : `-${lang}`}`,
    path: '/learn',
    viewports: SIZES,
    lang,
    user: null,
    api: API,
    setup: (page) => MOMENTS[moment](page, lang),
});

export default [
    ...Object.keys(MOMENTS).map((moment) => scene(moment, 'hr')),
    ...['start', 'goal', 'finish'].map((moment) => scene(moment, 'en')),
];
