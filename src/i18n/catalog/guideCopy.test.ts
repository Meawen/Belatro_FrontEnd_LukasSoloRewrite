import { describe, test, expect } from 'vitest'
import { LESSONS } from '../../guide/script'
import { en } from './en'
import { hr } from './hr'
import type { Catalog } from './types'

// Škola bele's one-line copy (redesign spec §5.4, §5.5, §5.9–§5.11, and the plan's copy rules), in hr and en.

/** The learner's ten moves and the six story beats (script.ts's MoveLesson and BeatLesson, from Task 7). */
const MOVES = ['mus', 'followSuit', 'mustTrump', 'lead', 'bela', 'followAfterCut', 'followTrump', 'followPik', 'lastTrick', 'challenge']
const BEATS = ['dalje', 'zvanja', 'foul', 'foulSeen', 'padanje', 'foulFound']

/** The limits (spec §5.11): a bubble line, a goal line, its sub-line. */
const BUBBLE = 60
const GOAL = 30
const SUB = 45

const length = (text: string) => [...text].length

/** A function leaf's sample arguments, by its path under `guide` (a function without one fails the walk). */
const SAMPLE: Record<string, unknown[]> = {
    'deck.label': [32],
    'bid.call': ['Herc'],
    'finish.points': ['9 Herc', 14, 0],
    'hand2.why.follow': ['Tref'],
    'hand2.why.beat': ['Tref'],
    'hand2.why.cut': ['Karo', 'Herc'],
    'hand2.why.overCut': ['Karo'],
    'hand2.why.any': ['Pik'],
}

/** Every string under `node` as [path, text], depth-first; a function is called with its sample. */
function texts(node: object, prefix = ''): [string, string][] {
    return Object.entries(node).flatMap(([key, value]): [string, string][] => {
        const path = prefix ? `${prefix}.${key}` : key
        if (typeof value === 'string') return [[path, value]]
        if (typeof value === 'function') {
            const args = SAMPLE[path]
            if (!args) throw new Error(`no sample for guide.${path}`)
            return [[path, String((value as (...a: unknown[]) => unknown)(...args))]]
        }
        return texts(value as object, path)
    })
}

/** The guide's strings. */
const guideTexts = (c: Catalog) => texts(c.guide)

/** Every line a seat bubble says: the refusals, the beats, and the bids (a call once per suit, as the board names it). */
function bubbles(c: Catalog): [string, string][] {
    const { say, beat, bid } = c.guide
    return [
        ...texts(say, 'say'),
        ...texts(beat, 'beat'),
        ['bid.pass', bid.pass],
        ...Object.values(c.cards.suit).map((suit): [string, string] => [`bid.call(${suit})`, bid.call(suit)]),
        // Stipe back with the coffee, at the finish (Task 10b, C8)
        ['finish.coffee', c.guide.finish.coffee],
    ]
}

const sentences = (text: string) => text.trim().split(/(?<=[.!?…])\s+/).length

describe("Škola bele's lesson copy (redesign spec §5.4, §5.5, §5.10, §5.11)", () => {
    test("the moves and the beats are hand 1's lessons, each once", () => {
        expect([...MOVES, ...BEATS].sort()).toEqual([...LESSONS].sort())
    })

    describe.each([['hr', hr], ['en', en]] as const)('%s', (_lang, c) => {
        test('every move has a goal and a "Zašto?" text, every beat its lines, and the refusals are keyed by move', () => {
            expect(Object.keys(c.guide.goal).sort()).toEqual([...MOVES].sort())
            expect(Object.keys(c.guide.why.text).sort()).toEqual([...MOVES].sort())
            expect(Object.keys(c.guide.beat).sort()).toEqual([...BEATS].sort())
            for (const lines of Object.values(c.guide.beat)) expect(lines.length).toBeGreaterThan(0)
            for (const kind of [c.guide.say.illegal, c.guide.say.other]) {
                for (const lesson of Object.keys(kind)) expect(MOVES, lesson).toContain(lesson)
            }
        })

        test(`every bubble line is at most ${BUBBLE} characters`, () => {
            for (const [path, line] of bubbles(c)) expect(length(line), `${path}: ${line}`).toBeLessThanOrEqual(BUBBLE)
        })

        test(`every goal line is at most ${GOAL} characters, and its sub-line at most ${SUB}`, () => {
            for (const [lesson, { goal, sub }] of Object.entries(c.guide.goal as Record<string, { goal: string; sub?: string }>)) {
                expect(length(goal), `${lesson}: ${goal}`).toBeLessThanOrEqual(GOAL)
                if (sub !== undefined) expect(length(sub), `${lesson}: ${sub}`).toBeLessThanOrEqual(SUB)
            }
        })

        test('no guide string says Pogrešno, Krivo, Wrong or lekcija', () => {
            for (const [path, text] of guideTexts(c)) expect(text, path).not.toMatch(/pogrešno|krivo|wrong|lekcij/i)
        })

        test('no guide string has an emoji', () => {
            for (const [path, text] of texts(c.guide)) expect(text, path).not.toMatch(/\p{Extended_Pictographic}/u)
        })

        test('each "Zašto?" text is two or three sentences (spec §5.10)', () => {
            for (const [lesson, text] of Object.entries(c.guide.why.text)) {
                expect(sentences(text), `${lesson}: ${text}`).toBeGreaterThanOrEqual(2)
                expect(sentences(text), `${lesson}: ${text}`).toBeLessThanOrEqual(3)
            }
        })
    })

    test('English says Declarations, never Zvanja', () => {
        for (const [path, text] of texts(en.guide)) expect(text, path).not.toMatch(/zvanj/i)
    })

    test("the Croatian is spec §5.4's draft, word for word (it pins the source)", () => {
        expect(hr.guide.goal.followSuit).toEqual({ goal: 'Odgovori na boju.', sub: 'Ne daj im bodove.' })
        expect(hr.guide.say.illegal.followSuit).toBe('E, ne može! Imaš Tref.')
    })

    test("rulings R26–R28: where the copy leaves the spec's drafts", () => {
        // R26: English names cards by the board's ranks (Kralj, Baba, Decko, As), never King, Queen, Jack or Ace
        for (const [path, text] of guideTexts(en)) expect(text, path).not.toMatch(/\b(King|Queen|Jack|Ace)\b/)
        expect(en.guide.goal.lead.sub).toBe("The As Tref is gone. What's top now?")
        expect(en.guide.goal.bela.sub).toBe('Trump Kralj and Baba: 20 points.')
        expect(en.guide.say.other.followAfterCut).toBe('Allowed, but Ana takes it. Give her less: the Decko.')
        expect(en.guide.beat.foulSeen).toEqual(['Kralj Tref? So he had Tref when he trumped!'])
        // R27: the challenge's goal names the board's button (the draft said "Report the foul.")
        expect(en.guide.goal.challenge.goal).toBe(`${en.board.challenge.button} the foul.`)
        // R28: no gendered participle for the learner (the drafts said "Sve si ih odigrao" and "Pali ste!"); the finish's
        // statement line it corrected is gone since Task 10b (M3: an invitation to tap)
        expect(hr.guide.beat.padanje[0]).toBe('Pad! Svih 232 je naše.')
        // R28: "a ti imaš" (the drafts said "a imaš"), and "Baš na vrijeme!" (the draft said "Točno sad!")
        expect(hr.guide.say.illegal.bela).toBe('Ivo je otvorio Hercom, a ti imaš Herc.')
        expect(hr.guide.say.illegal.followTrump).toBe('Otvorila sam adutom, a ti imaš Herc.')
        expect(hr.guide.say.challengeNow).toBe('Baš na vrijeme! Prvo vidi što je bilo.')
        // kept as drafted: the owner liked it in the mockups
        expect(hr.guide.say.illegal.followSuit).toMatch(/^E, ne može!/)
    })

    test("mustTrump never advises keeping Kralj and Baba for bela: bela counts with the first of them, and the 7 is only the hand's pace (owner, 2026-12-16)", () => {
        expect(hr.guide.goal.mustTrump).toEqual({ goal: 'Nemaš Karo? Reži adutom.', sub: 'Štih je tvoj.' })
        expect(en.guide.goal.mustTrump).toEqual({ goal: 'No Karo? Trump it.', sub: "It's your trick." })
        expect(hr.guide.say.other.mustTrump).toBe('Može, ali bela je malo kasnije. Daj 7.')
        expect(en.guide.say.other.mustTrump).toBe('Allowed, but bela comes later. Play the 7.')
        expect(hr.guide.why.text.mustTrump).toContain('a dobar bi bio i Kralj: belu zoveš već s njim, ne čekaš Babu, i odmah vrijedi 20 bodova.')
        expect(en.guide.why.text.mustTrump).toContain('and the Kralj would be a good choice: you call bela as you play it, no need to wait for the Baba, and it counts 20 at once.')
        for (const c of [hr, en]) {
            const lines = [c.guide.goal.mustTrump.sub, c.guide.say.other.mustTrump, c.guide.why.text.mustTrump]
            for (const line of lines) expect(line).not.toMatch(/čuvaj|keep|save/i)
        }
    })

    test('ruling R1: the dalje beat is Stipe\'s line alone, and Ivo\'s "Dalje." is his bid, the board\'s Pass', () => {
        expect(hr.guide.beat.dalje).toEqual(['Idem po kavu. Igraj ti.'])
        expect(en.guide.beat.dalje).toEqual(['Off for a coffee. You play.'])
        expect(hr.guide.bid.pass).toBe(`${hr.board.pass}.`)
        expect(en.guide.bid.pass).toBe(`${en.board.pass}.`)
        expect(hr.guide.bid.call(hr.cards.suit.HERC)).toBe('Zovem Herc.')
        expect(en.guide.bid.call(en.cards.suit.HERC)).toBe('I call Herc.')
    })

    test('the start card (spec §5.2) and the finish (§5.9): the guest line kept, a card\'s points as the board names it', () => {
        expect(hr.guide.start).toEqual({ title: 'ŠKOLA BELE', lead: 'Jedno dijeljenje. Oko tri minute.', action: 'Sjedni za stol' })
        expect(hr.guide.finish.guest).toBe('Igrat ćeš kao gost, račun ti ne treba.')
        expect(en.guide.finish.guest).toBe("You'll play as a guest: no account needed.")
        const jack = (c: Catalog) => c.cards.card(c.cards.rank.DECKO, c.cards.suit.HERC)
        expect(hr.guide.finish.points(jack(hr), 20, 2)).toBe('Dečko Herc: u adutu 20, inače 2')
        expect(en.guide.finish.points(jack(en), 20, 2)).toBe('Decko Herc: 20 in trump, 2 otherwise')
    })

    test("the finish's lines since Task 10b (M3, C8): an invitation to tap for the statement, Stipe's coffee, the trump row's tag", () => {
        expect('line' in hr.guide.finish).toBe(false)
        expect('line' in en.guide.finish).toBe(false)
        expect(hr.guide.finish.tap).toBe('Dirni kartu, vidi koliko nosi.')
        expect(en.guide.finish.tap).toBe("Tap a card, see what it's worth.")
        expect(hr.guide.finish.coffee).toBe('Evo kave. Mjesto je tvoje.')
        expect(en.guide.finish.coffee).toBe("Here's your coffee. The seat's yours.")
        expect(hr.guide.finish.trump).toBe('adut')
        expect(en.guide.finish.trump).toBe('trump')
    })

    test('a move\'s "Zašto?" starts with the rule of the beats before it (spec §5.10)', () => {
        // mus: the passes; followSuit: the zvanja; the challenge: the foul, the foul seen and padanje
        expect(hr.guide.why.text.mus).toContain('„Dalje”')
        expect(en.guide.why.text.mus).toMatch(/passes/)
        expect(hr.guide.why.text.followSuit).toMatch(/zvanje/)
        expect(en.guide.why.text.followSuit).toMatch(/declaration/)
        for (const c of [hr, en]) {
            expect(c.guide.why.text.challenge).toContain('Kralj')
            expect(c.guide.why.text.challenge).toContain('232')
        }
        // the challenge exists because a real game records an illegal card instead of blocking it (hand 1 refuses only
        // the learner's own); and 232 is this hand's worth, not every hand's (R30)
        expect(hr.guide.why.text.challenge).toMatch(/^Igra ne sprječava nedopuštene karte, nego ih bilježi: /)
        expect(en.guide.why.text.challenge).toMatch(/^The game doesn't block illegal cards, it records them: /)
        expect(hr.guide.why.text.challenge).toContain('i morao odgovoriti na boju')
        expect(en.guide.why.text.challenge).toContain('had to follow suit')
        expect(hr.guide.why.text.challenge).toContain('sva 232 boda ovog dijeljenja')
        expect(en.guide.why.text.challenge).toContain('all 232 points of this hand')
    })
})
