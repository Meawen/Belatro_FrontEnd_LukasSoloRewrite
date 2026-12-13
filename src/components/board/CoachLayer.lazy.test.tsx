import { describe, test, expect, vi, afterEach, beforeEach, onTestFinished } from 'vitest'
import { act, cleanup } from '@testing-library/react'
import { privateFor, renderBoard, stateOf, tableState, view } from './testing'
import { find, playTable } from '../../test/fixtures/views/table'
import type { Rect } from './model/cardTargets'
import { advance } from '../../guide/testing'
import type { Coach, CoachBubble } from './coach'
import type { GameCard, PublicGameView } from '../../types/game'
import { en } from '../../i18n/catalog/en'
import { hr } from '../../i18n/catalog/hr'

/**
 * Final review I1 (ledger C5): the lesson layer works out the rooms over the ruled fan (R71's second choice) and the
 * bubbles' own rooms (R75 binds the goal alone) only when the goal's rooms leave a bubble cut, and what it draws is the
 * same as when it worked out all three every time. coachRooms is the real one, watched: each call's options are kept.
 */
const calls = vi.hoisted(() => [] as { offFans?: boolean; bubbles?: boolean }[])
vi.mock('./coachRooms', async (importOriginal) => {
    const actual = await importOriginal<typeof import('./coachRooms')>()
    return {
        ...actual,
        coachRooms: (...args: Parameters<typeof actual.coachRooms>) => {
            calls.push(args[4] ?? {})
            return actual.coachRooms(...args)
        },
    }
})

// the whole board renders in every test, at three sizes, several times: slower than a 5-s default on a slow CI runner
vi.setConfig({ testTimeout: 30_000 })

beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    await new Promise((done) => requestAnimationFrame(() => done(undefined)))
})
afterEach(async () => {
    if (vi.isFakeTimers()) await advance(2000)
    vi.useRealTimers()
    vi.restoreAllMocks()
})

// hand 1's table as recorded: me ('ti', team A), Ivo on my right, Mara across (my partner), Ana on my left
const CAST = ['ivo', 'mara', 'ana', 'ti'].map((id) => ({ id, cardsLeft: 8 }))
const NAMES: Record<string, string> = { mara: 'Mara', ivo: 'Ivo', ana: 'Ana', ti: 'Stipe' }
const HAND: GameCard[] = [
    { boja: 'HERC', rank: 'KRALJ' },
    { boja: 'KARA', rank: 'AS' },
    { boja: 'PIK', rank: 'BABA' },
]
const inPlay = () => stateOf(privateFor(view({
    seatingOrder: CAST, teamA: [CAST[3], CAST[1]], teamB: [CAST[0], CAST[2]],
    gameState: 'PLAYING', currentTrick: { leadPlayerId: 'ti', trump: 'HERC', plays: {} }, currentPlayerId: 'ti',
} as Partial<PublicGameView>), true, HAND))
const voice = (key: string, seat: string, line: string): CoachBubble => ({ key, seat, name: NAMES[seat], line })
const goalOf = (title: string, sub: string) => (
    <div className="board-goal">
        <p className="board-goal__title">{title}</p>
        <p className="board-goal__more"><span className="board-goal__sub">{sub}</span><button type="button" className="board-goal__why">Zašto?</button></p>
    </div>
)
/** A lesson as LearnPage gives hand 1's: its deck (four tricks in) and Exit with it, and the moment's goal or bubbles. */
const lesson = (more: Partial<Coach> = {}): Coach => ({
    allowed: () => true,
    deck: { cards: ['TREF-AS', 'TREF-DEVETKA', 'TREF-KRALJ', 'TREF-SEDMICA'], trump: 'HERC' },
    exit: { label: 'Izađi', line: 'Na početnu stranicu', short: 'na početnu', onExit: () => {} },
    ...more,
})
/** The board's effects and observers run out (the plates measured, the rooms worked out again with them). */
const settle = () => act(async () => {})

/**
 * The plates as Chromium draws hand 1's cast, 60 × 26 at each seat's corner (jsdom lays out none), and the docked sheet at
 * `sheet` (board coordinates) where there is one. Returns the undo.
 */
function standInPlates(sheet?: Rect): () => void {
    const docked = (element: Element) => sheet !== undefined && element.classList.contains('board-dock')
    const plateOf = (element: Element) => {
        const seat = element.classList.contains('board-seat__name') ? element.closest<HTMLElement>('.board-seat') : null
        if (!seat) return null
        const left = Number.parseFloat(seat.style.left)
        return { x: seat.style.transform.includes('translateX(-100%)') ? left - 60 : left, y: Number.parseFloat(seat.style.top), w: 60, h: 26 }
    }
    const spies = [
        vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) { return docked(this) ? sheet!.w : plateOf(this)?.w ?? 0 }),
        vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) { return docked(this) ? sheet!.h : plateOf(this)?.h ?? 0 }),
        vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) { return docked(this) ? sheet!.y : 0 }),
        vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) { return docked(this) ? sheet!.x : 0 }),
        vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
            const box = plateOf(this)
            return box ? new DOMRect(box.x, box.y, box.w, box.h) : new DOMRect(0, 0, 0, 0)
        }),
    ]
    return () => spies.forEach((spy) => spy.mockRestore())
}

/** Runs `body` at a device-pixel ratio (layoutFor reads it from the window). */
async function atDpr<T>(dpr: number, body: () => T | Promise<T>): Promise<T> {
    const before = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio')
    Object.defineProperty(window, 'devicePixelRatio', { value: dpr, configurable: true })
    try {
        return await body()
    } finally {
        if (before) Object.defineProperty(window, 'devicePixelRatio', before)
        else delete (window as { devicePixelRatio?: number }).devicePixelRatio
    }
}

/** What the layer draws: the goal's box and marks, each bubble's seat, place, tail and its strip's box, the deck's box. */
function drawn(): string[] {
    const box = (element: Element | null) => (element ? ['left', 'top', 'width', 'height'].map((k) => (element as HTMLElement).style.getPropertyValue(k)).join(' ') : '-')
    const layer = document.querySelector('.board-lesson')
    const goal = document.querySelector<HTMLElement>('[data-testid="coach-goal"]')
    return [
        `layer goal=${layer?.getAttribute('data-goal') ?? '-'}`,
        goal ? `goal ${box(goal)} ${goal.dataset.density} step=${goal.dataset.step} cut=${goal.dataset.truncated ?? '-'} replaced=${goal.dataset.replaced ?? '-'}` : 'goal -',
        ...[...document.querySelectorAll<HTMLElement>('[data-testid="coach-bubble"]')].map((one) => `bubble ${one.dataset.seat} ${one.dataset.place} ${one.dataset.tail ?? '-'} in ${box(one.closest('.board-lesson__strip'))}`),
        `deck ${box(document.querySelector('.board-lesson__deck'))}`,
    ]
}

const MUST_TRUMP = { title: hr.guide.goal.mustTrump.goal, sub: hr.guide.goal.mustTrump.sub ?? '' }
/** Hand 1's moments in play, as LearnPage gives them: the goal alone, refusals (hand 1's widest lines), a beat's two lines. */
const MOMENTS: [string, Partial<Coach>][] = [
    ['the goal alone', { goal: goalOf(MUST_TRUMP.title, MUST_TRUMP.sub) }],
    ['en followSuit\'s other-card refusal', { goal: goalOf(en.guide.goal.followSuit.goal, en.guide.goal.followSuit.sub ?? ''), bubbles: [voice('r1', 'mara', en.guide.say.other.followSuit!)] }],
    ['hr mustTrump\'s refusal', { goal: goalOf(MUST_TRUMP.title, MUST_TRUMP.sub), bubbles: [voice('r2', 'ana', hr.guide.say.illegal.mustTrump!)] }],
    ['en zvanja\'s two lines', { bubbles: [voice('z1', 'mara', en.guide.beat.zvanja[0]), voice('z2', 'ivo', en.guide.beat.zvanja[1])] }],
    ['hr padanje\'s two lines', { bubbles: [voice('p1', 'ivo', hr.guide.beat.padanje[0]), voice('p2', 'mara', hr.guide.beat.padanje[1])] }],
    ['en foulSeen\'s line', { bubbles: [voice('s1', 'mara', en.guide.beat.foulSeen[0])] }],
    ['en foulFound\'s two lines', { bubbles: [voice('f1', 'mara', en.guide.beat.foulFound[0]), voice('f2', 'ivo', en.guide.beat.foulFound[1])] }],
]
/** The sizes and moments: the three the review named in play, and 851x329 at the hand result, where a line takes the bubbles' own rooms. */
const CASES = {
    '740x300 in play': { size: { width: 740, height: 300 }, dpr: 3, state: inPlay, me: 'ti', sheet: undefined, moments: MOMENTS },
    '667x323 in play': { size: { width: 667, height: 323 }, dpr: 2, state: inPlay, me: 'ti', sheet: undefined, moments: MOMENTS },
    '375x553 in play': { size: { width: 375, height: 553 }, dpr: 2, state: inPlay, me: 'ti', sheet: undefined, moments: MOMENTS },
    // (R75's own test: Mara's foulFound line, which the goal's room off Ivo's plate would cut, in the deck's rules' room)
    '851x329 at the hand result': {
        size: { width: 851, height: 329 }, dpr: 2.75, state: () => tableState(find(playTable(), 'window-open')), me: undefined,
        sheet: { x: 145.5, y: 75.4, w: 560, h: 253.6 }, moments: [['en foulFound\'s line', { bubbles: [voice('f1', 'mara', en.guide.beat.foulFound[0])] }]] as [string, Partial<Coach>][],
    },
} as const
type CaseName = keyof typeof CASES

/** Renders `moment` in `name`'s case and runs it out; the calls of coachRooms it made are in `calls`. */
async function render(name: CaseName, coach: Partial<Coach>) {
    const { size, state, me } = CASES[name]
    calls.length = 0
    renderBoard({ state: state(), ...(me ? { me } : {}), viewport: size, coach: lesson(coach) })
    await settle()
}

describe('final review I1 (ledger C5): the lesson\'s spare rooms are worked out only when they are needed', () => {
    test('with nothing to read whole (no bubble), only the goal\'s rooms are worked out: not the rooms over the fan, nor the bubbles\' own (740x300 and 667x323 in play, the plates drawn)', async () => {
        for (const name of ['740x300 in play', '667x323 in play'] as const) {
            await atDpr(CASES[name].dpr, async () => {
                const undo = standInPlates()
                await render(name, { goal: goalOf(MUST_TRUMP.title, MUST_TRUMP.sub) })
                expect(calls.length, `${name}: the goal's rooms`).toBeGreaterThan(0)
                expect(calls.filter((one) => one.offFans === false || one.bubbles), name).toEqual([])
                cleanup()
                undo()
            })
        }
    })

    test('where a line is cut in the goal\'s rooms, the spare ones are worked out: 667x323\'s en followSuit refusal tries the rooms over the fan, 851x329\'s foulFound line at the result the bubbles\' own', async () => {
        await atDpr(2, async () => {
            const undo = standInPlates()
            await render('667x323 in play', MOMENTS[1][1])
            expect(calls.filter((one) => one.offFans === false).length).toBeGreaterThan(0)
            cleanup()
            undo()
        })
        await atDpr(2.75, async () => {
            const undo = standInPlates(CASES['851x329 at the hand result'].sheet)
            await render('851x329 at the hand result', CASES['851x329 at the hand result'].moments[0][1])
            expect(calls.filter((one) => one.bubbles).length).toBeGreaterThan(0)
            cleanup()
            undo()
        })
    })

    test.each(Object.keys(CASES) as CaseName[])('at %s the layer draws what it drew working out all three rooms every time, through hand 1\'s moments', (name) => atDpr(CASES[name].dpr, async () => {
        const undo = standInPlates(CASES[name].sheet)
        onTestFinished(undo)
        const seen: string[] = []
        for (const [moment, coach] of CASES[name].moments) {
            await render(name, coach)
            seen.push(`${moment}:`, ...drawn().map((line) => `  ${line}`))
            cleanup()
        }
        expect(seen.join('\n')).toBe(EAGER[name])
    }))
})

/** What the layer drew at each size before the spare rooms were worked out lazily (recorded on the eager code). */
const EAGER: Record<CaseName, string> = {
    '740x300 in play': [
        'the goal alone:',
        '  layer goal=-',
        '  goal 465.0501940616424px 157.33333333333334px 266.9498059383576px 44px short step=title cut=- replaced=-',
        '  deck 616px 212px 116px 80px',
        'en followSuit\'s other-card refusal:',
        '  layer goal=-',
        '  goal 465.0501940616424px 157.33333333333334px 266.9498059383576px 44px short step=title cut=- replaced=true',
        '  bubble mara strip up-left in 465.0501940616424px 157.33333333333334px 266.9498059383576px 48.66666666666666px',
        '  deck 616px 212px 116px 80px',
        'hr mustTrump\'s refusal:',
        '  layer goal=-',
        '  goal 465.0501940616424px 157.33333333333334px 266.9498059383576px 44px short step=title cut=- replaced=-',
        '  bubble ana strip left in 122.58892155753821px 108px 152.36088438081939px 63.599999999999994px',
        '  deck 616px 212px 116px 80px',
        'en zvanja\'s two lines:',
        '  layer goal=-',
        '  goal -',
        '  bubble ivo strip up-right in 465.0501940616424px 157.33333333333334px 266.9498059383576px 48.66666666666666px',
        '  deck 616px 212px 116px 80px',
        'hr padanje\'s two lines:',
        '  layer goal=-',
        '  goal -',
        '  bubble mara strip up-left in 465.0501940616424px 157.33333333333334px 266.9498059383576px 48.66666666666666px',
        '  deck 616px 212px 116px 80px',
        'en foulSeen\'s line:',
        '  layer goal=-',
        '  goal -',
        '  bubble mara strip up-left in 465.0501940616424px 157.33333333333334px 266.9498059383576px 48.66666666666666px',
        '  deck 616px 212px 116px 80px',
        'en foulFound\'s two lines:',
        '  layer goal=-',
        '  goal -',
        '  bubble ivo strip right in 465.0501940616424px 113.5px 152.36088438081936px 37.83333333333334px',
        '  bubble mara strip up-left in 465.0501940616424px 157.33333333333334px 266.9498059383576px 48.66666666666666px',
        '  deck 616px 212px 116px 80px',
    ].join('\n'),
    '667x323 in play': [
        'the goal alone:',
        '  layer goal=-',
        '  goal 56.588921557538214px 156.1097879007645px 181.8608843808194px 60px compact step=title cut=- replaced=-',
        '  deck 428.5501940616424px 194.5194607787691px 168px 62px',
        'en followSuit\'s other-card refusal:',
        '  layer goal=-',
        '  goal 56.588921557538214px 156.1097879007645px 181.8608843808194px 60px compact step=title cut=- replaced=true',
        '  bubble mara strip up-right in 56.588921557538214px 156.1097879007645px 181.8608843808194px 87.6054356743004px',
        '  deck 428.5501940616424px 194.5194607787691px 168px 62px',
        'hr mustTrump\'s refusal:',
        '  layer goal=-',
        '  goal 56.588921557538214px 156.1097879007645px 181.8608843808194px 60px compact step=title cut=- replaced=true',
        '  bubble ana strip up-left in 56.588921557538214px 156.1097879007645px 181.8608843808194px 87.6054356743004px',
        '  deck 428.5501940616424px 194.5194607787691px 168px 62px',
        'en zvanja\'s two lines:',
        '  layer goal=-',
        '  goal -',
        '  bubble ivo strip up-right in 428.5501940616424px 154.1097879007645px 181.86088438081936px 34.409672878004585px',
        '  bubble mara strip up-right in 56.588921557538214px 156.1097879007645px 181.8608843808194px 87.6054356743004px',
        '  deck 428.5501940616424px 194.5194607787691px 168px 62px',
        'hr padanje\'s two lines:',
        '  layer goal=-',
        '  goal -',
        '  bubble mara strip up-right in 56.588921557538214px 156.1097879007645px 181.8608843808194px 87.6054356743004px',
        '  deck 428.5501940616424px 194.5194607787691px 168px 62px',
        'en foulSeen\'s line:',
        '  layer goal=-',
        '  goal -',
        '  bubble mara strip up-right in 56.588921557538214px 156.1097879007645px 181.8608843808194px 87.6054356743004px',
        '  deck 428.5501940616424px 194.5194607787691px 168px 62px',
        'en foulFound\'s two lines:',
        '  layer goal=-',
        '  goal -',
        '  bubble ivo strip up-right in 428.5501940616424px 154.1097879007645px 181.86088438081936px 34.409672878004585px',
        '  bubble mara strip up-right in 56.588921557538214px 156.1097879007645px 181.8608843808194px 87.6054356743004px',
        '  deck 428.5501940616424px 194.5194607787691px 168px 62px',
    ].join('\n'),
    '375x553 in play': [
        'the goal alone:',
        '  layer goal=-',
        '  goal 60px 129.73615194692277px 307px 44px short step=title cut=- replaced=-',
        '  deck 134px 58px 78px 46px',
        'en followSuit\'s other-card refusal:',
        '  layer goal=-',
        '  goal 60px 129.73615194692277px 307px 44px short step=title cut=- replaced=true',
        '  bubble mara strip right-top in 60px 129.73615194692277px 307px 45.71983292903289px',
        '  deck 134px 58px 78px 46px',
        'hr mustTrump\'s refusal:',
        '  layer goal=-',
        '  goal 60px 129.73615194692277px 307px 44px short step=title cut=- replaced=true',
        '  bubble ana strip down-left in 60px 129.73615194692277px 307px 45.71983292903289px',
        '  deck 134px 58px 78px 46px',
        'en zvanja\'s two lines:',
        '  layer goal=-',
        '  goal -',
        '  bubble ivo strip down-right in 60px 129.73615194692277px 307px 45.71983292903289px',
        '  deck 134px 58px 78px 46px',
        'hr padanje\'s two lines:',
        '  layer goal=-',
        '  goal -',
        '  bubble mara strip up-right in 60px 129.73615194692277px 307px 45.71983292903289px',
        '  deck 134px 58px 78px 46px',
        'en foulSeen\'s line:',
        '  layer goal=-',
        '  goal -',
        '  bubble mara strip right-top in 60px 129.73615194692277px 307px 45.71983292903289px',
        '  deck 134px 58px 78px 46px',
        'en foulFound\'s two lines:',
        '  layer goal=-',
        '  goal -',
        '  bubble ivo strip down-right in 60px 129.73615194692277px 307px 45.71983292903289px',
        '  deck 134px 58px 78px 46px',
    ].join('\n'),
    '851x329 at the hand result': [
        'en foulFound\'s line:',
        '  layer goal=-',
        '  goal -',
        '  bubble mara strip up in 711.5px 127px 131.5px 108px',
        '  deck 727px 241px 116px 80px',
    ].join('\n'),
}
