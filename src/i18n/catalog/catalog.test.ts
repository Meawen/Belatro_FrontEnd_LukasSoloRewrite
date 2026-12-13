import { describe, test, expect } from 'vitest'
import { en } from './en'
import { hr } from './hr'

/** Every leaf of a catalog as [dotted.path, value], depth-first. */
function leaves(node: object, prefix = ''): [string, unknown][] {
    return Object.entries(node).flatMap(([key, value]): [string, unknown][] => {
        const path = prefix ? `${prefix}.${key}` : key
        return value !== null && typeof value === 'object' ? leaves(value, path) : [[path, value]]
    })
}

describe('the catalogs (spec §1.2)', () => {
    test('hr has every key of en and nothing else, each non-empty (deep key walk)', () => {
        const enLeaves = new Map(leaves(en))
        const hrLeaves = new Map(leaves(hr))
        expect([...hrLeaves.keys()].sort()).toEqual([...enLeaves.keys()].sort())
        for (const [path, enValue] of enLeaves) {
            const hrValue = hrLeaves.get(path)
            for (const value of [enValue, hrValue]) {
                if (typeof value === 'string') expect(value.trim(), path).not.toBe('')
                else expect(typeof value, path).toBe('function')
            }
            expect(typeof hrValue, path).toBe(typeof enValue)
            if (typeof enValue === 'function' && typeof hrValue === 'function') expect(hrValue.length, path).toBe(enValue.length)
        }
    })

    test('the English seat chip says "Decl." (owner, Task M call 2: "Declarations" overran board-fit\'s upright columns); "Declarations" stays everywhere else', () => {
        expect(en.board.moment.chip('20')).toBe('Decl. 20')
        expect(en.board.moment.chip('100 + 20')).toBe('Decl. 100 + 20')
        expect(en.board.moment.title).toBe('Declarations')
        expect(en.board.moment.srLine('ivo 20', 'Team B scores 20')).toBe('Declarations: ivo 20. Team B scores 20.')
        expect(hr.board.moment.chip('20')).toBe('Zvanja 20')
    })

    test('the §1.4 names in the page titles', () => {
        const names = (titles: typeof en.titles) => [titles.home, titles.tables, titles.table, titles.matches, titles.friends, titles.profile, titles.settings, titles.ranked]
        expect(names(hr.titles)).toEqual(['Doma', 'Birtija', 'Stol', 'Zapisnik', 'Pajdaši', 'Profil', 'Postavke', 'Rangirano'])
        expect(names(en.titles)).toEqual(['Home', 'Tables', 'Table', 'Matches', 'Friends', 'Profile', 'Settings', 'Ranked'])
    })

    test('the §1.4 names S4 shows', () => {
        expect(hr.tables.privateTable).toBe('Stol za ekipu')
        expect(hr.ranked.find).toBe('Igraj rangirano')
        expect(hr.ranked.searching).toBe('Tražimo ti pajdaše…')
        expect(hr.matchDetails.capot).toBe('ŠTIGLJA')
        expect(hr.matchDetails.pass).toBe('DALJE')
        expect(en.tables.privateTable).toBe('Private table')
        expect(en.ranked.searching).toBe('Finding players…')
    })

    test('the §1.4 names S9 shows', () => {
        expect(hr.landing.learn.action).toBe('Navči me')
        expect(en.landing.learn.action).toBe('Teach me')
        expect(hr.landing.learn.title).toBe('Škola bele')
        expect(en.landing.learn.title).toBe('Bela school')
        expect(hr.home.people.ranked).toBe('Igraj rangirano')
        expect(hr.home.people.private).toBe('Stol za ekipu')
        expect(en.home.people.private).toBe('Private table')
        expect(hr.home.people.tables(3)).toBe('Birtija (3)')
        expect(hr.home.newToBela.action).toBe('Škola bele')
    })

    test('the words S10 shows (§1.4, §5, §6)', () => {
        expect(hr.board.end.playAgain).toBe('Ajmo još jednu!')
        expect(en.board.end.playAgain).toBe('Play again')
        expect(hr.titles.home).toBe('Doma')
        expect(hr.tables.privateTable).toBe('Stol za ekipu')
        expect(hr.board.end.withPeople).toBe('Igraj s ljudima')
        expect(hr.common.back).toBe('Natrag')
        expect(hr.tables.form.privateName('ana')).toBe('Kod ana')
        expect(hr.table.sharePassword('kuna7')).toBe('Lozinka: kuna7')
        expect(hr.table.shareHostKnows).toBe('Lozinku zna domaćin.')
        expect(hr.tables.emptyBots).toBe('Igraj protiv botova')
    })

    test("Ruling 48's Croatian for the landing page and Doma", () => {
        expect(hr.landing.ended.label).toBe('Sesija gosta je završila')
        expect(hr.landing.ended.body).toBe('Tvoja sesija gosta je završila. Odaberi ispod kako ćeš krenuti ispočetka.')
        expect(hr.landing.bots.body).toBe('Znam igrati: partija protiv tri bota, odmah, kao gost.')
        expect(hr.home.people.body).toBe('Pravi igrači: rangirane partije za rejting, stolovi za društvo.')
        expect(hr.landing.guest.body).toBe('Ovaj preglednik pamti tvoje ime gosta. Promijeni ga kad god želiš: to ime vide svi za stolom.')
        expect(hr.landing.rename.title).toBe('Promijeni ime gosta')
    })

    test("Ruling 44's Croatian for the needs-an-account lines", () => {
        expect(hr.guest.needsAccount.what.home).toBe('Tvoja statistika, zadnje partije i svi načini igre na jednom mjestu.')
        expect(en.guest.needsAccount.what.home).toBe('Your stats, your recent games and all the ways to play, in one place.')
        expect(hr.guest.needsAccount.what.profile).toBe('Tvoj rang, kretanje rejtinga, tvoje partije i profili drugih igrača.')
        expect(hr.guest.needsAccount.what.tables).toBe('Otvoreni stolovi: sjedni za stol s drugim igračima ili otvori svoj stol.')
    })

    test("S4's counts: three Croatian forms around 11–14 and 21–24", () => {
        expect([1, 2, 5, 11, 12, 21, 22, 25].map(hr.matches.count)).toEqual(
            ['1 partija', '2 partije', '5 partija', '11 partija', '12 partija', '21 partija', '22 partije', '25 partija'])
        expect([1, 2, 5, 21, 22].map(hr.tables.bots)).toEqual(['1 bot', '2 bota', '5 botova', '21 bot', '22 bota'])
        expect([1, 2, 5].map(hr.tables.open)).toEqual(['1 otvoren stol', '2 otvorena stola', '5 otvorenih stolova'])
        expect([1, 2, 12].map(hr.admin.users.found)).toEqual(['Pronađen 1 korisnik', 'Pronađena 2 korisnika', 'Pronađeno 12 korisnika'])
        expect([1, 2, 4].map(hr.matchDetails.cardCount)).toEqual(['1 karta', '2 karte', '4 karte'])
    })

    test("§1.4's game moments, word for word", () => {
        const moments = (c: typeof en) => [
            c.board.result.fellMine, c.board.result.fellTheirs, c.game.end.won, c.game.end.lost, c.board.bid.mustCall, c.board.away,
            c.board.peek.lastTrick, c.common.loading, c.board.end.playAgain, c.board.capot, c.board.pass, c.board.yourTurn, c.board.bela.chip,
        ]
        expect(moments(hr)).toEqual([
            'Pad! Pali ste.', 'Pad! Pali su.', 'Kaj ste dobri, pajdaši!', 'Bu bolje drugi put.', 'Mus! Moraš zvati.', 'Zaspal si?',
            'Zadnji štih', 'Mešamo karte…', 'Ajmo još jednu!', 'Štiglja!', 'Dalje', 'Na tebi je!', 'Bela!',
        ])
        expect(moments(en)).toEqual([
            'Fell! You fell.', 'They fell.', 'You won!', 'Next time.', 'You must call trump.', 'Still there?',
            'Last trick', 'Shuffling…', 'Play again', 'Capot', 'Pass', 'Your turn', 'Bela!',
        ])
        // the seat's card count, for screen readers (S5 call 13)
        expect([1, 2, 5, 11, 21, 22].map(hr.board.seat.cards)).toEqual(['karta', 'karte', 'karata', 'karata', 'karta', 'karte'])
        expect([1, 2].map(en.board.seat.cards)).toEqual(['card', 'cards'])
    })

    test("S5's Croatian, corrected (Ruling 25): a four agrees with karte, and a challenge that finds no foul", () => {
        expect(hr.board.moment.fourMine('A', 100)).toBe('Imaš četiri iste, to tuče niz: ekipa A piše 100')
        expect(hr.board.moment.four('ivo', 'A', 100)).toBe('ivo ima četiri iste, to tuče niz: ekipa A piše 100')
        expect(hr.board.say.failed('ivo')).toBe('ivo prijavljuje prekršaj, ali prekršaja nema')
    })

    test("S4's Croatian, corrected (Ruling 23)", () => {
        expect(hr.table.removed).toBe('Više nisi za ovim stolom.')
        expect(hr.table.removeTitle('ana')).toBe('Maknuti igrača ana sa stola?')
        expect(hr.table.removeConfirm('ana')).toBe('Makni igrača ana')
        expect([1, 2, 5, 21].map(hr.rank.ladder.placing)).toEqual(
            ['1 igrač se još svrstava', '2 igrača se još svrstavaju', '5 igrača se još svrstava', '21 igrač se još svrstava'])
        expect(hr.rank.forecast.far('Majster', 100)).toBe('Ovim tempom: Majster za više od 100 partija.')
        expect([1, 2, 7].map(hr.rank.ladder.toJoin)).toEqual([
            'Odigraj još 1 rangiranu partiju da se svrstaš.',
            'Odigraj još 2 rangirane partije da se svrstaš.',
            'Odigraj još 7 rangiranih partija da se svrstaš.',
        ])
    })

    test("the guest's words: Gost (§1.4) and the after-guide buttons (spec §7.4)", () => {
        expect(hr.guest.removed).toBe('Gost')
        expect(en.guest.removed).toBe('Guest')
        expect(hr.guest.needsAccount.signUp).toBe('Registriraj se')
        expect(hr.guest.needsAccount.bots).toBe('Igraj protiv botova kao gost')
    })

    test("the guest codes' lines: what happened, then what to do (Ruling 4)", () => {
        const lines = (c: typeof en) => [c.errors.codes.IN_GAME, c.errors.codes.GUEST_ONLY, c.errors.codes.ALREADY_IN_GAME]
        expect(lines(en)).toEqual([
            "You can't change your name while you're at a table or in a game. Leave the table or finish the game, then try again.",
            'Only a guest can change their name this way.',
            // B5's sentence, then what to do
            'You already have a game in progress. Go back to it first.',
        ])
        expect(lines(hr)).toEqual([
            'Ime ne možeš mijenjati dok sjediš za stolom ili igraš partiju. Napusti stol ili dovrši partiju pa pokušaj ponovno.',
            'Ime na ovaj način može promijeniti samo gost.',
            'Već imaš partiju u tijeku. Prvo se vrati u nju.',
        ])
    })

    test("S7's username lines, corrected (Ruling 34)", () => {
        expect(en.errors.codes.USERNAME_TAKEN).toBe(
            'Username is already taken. Names that differ only in capitals or in the marks on č ć š ž đ count as the same name. Choose another one.')
        expect(hr.errors.codes.USERNAME_TAKEN).toBe(
            'To korisničko ime već je zauzeto. Imena koja se razlikuju samo po velikim i malim slovima ili po dijakritičkim znakovima (č ć š ž đ) smatraju se istim imenom. Odaberi drugo.')
        expect(hr.errors.codes.USERNAME_RESERVED).toBe('Imena koja počinju s obrisan_ rezervirana su. Odaberi drugo ime.')
        expect(hr.errors.rules.username).toBe('Korisničko ime mora imati 3–20 znakova: slova (uključujući č ć š ž đ), brojke ili donju crtu.')
    })

    test("the waitlist is Red za stol / Waitlist (§1.4), and the invite field's keys are gone (spec §2.1)", () => {
        expect(hr.auth.waitlist.title).toBe('Red za stol')
        expect(hr.titles.waitlist).toBe('Red za stol')
        expect(en.auth.waitlist.title).toBe('Waitlist')
        expect(en.titles.waitlist).toBe('Waitlist')
        for (const signUp of [en.auth.signUp, hr.auth.signUp]) {
            expect(Object.keys(signUp).filter((key) => key.startsWith('inviteCode'))).toEqual([])
        }
        // the server still answers it while signup.invite-code is set (B7, flag 7)
        expect(en.errors.codes.INVITE_CODE_INVALID).toBeTruthy()
    })

    test("Ruling 62's Croatian for the waitlist and the cap: no 'u redu' that reads as 'okay', no 'puna registracija'", () => {
        expect(hr.auth.waitlist.lead).toBe('Zasad nema slobodnih mjesta. Ostavi e-adresu i javit ćemo ti se čim se oslobodi mjesto.')
        expect(hr.auth.waitlist.confirmFirst).toBe('Najprije ćemo ti poslati poveznicu za potvrdu. Mjesto ti čuvamo tek kad potvrdiš adresu.')
        expect(hr.auth.waitlistConfirm.button).toBe('Potvrdi svoje mjesto')
        expect(hr.auth.waitlistConfirm.failed).toBe('Tvoje mjesto nismo uspjeli potvrditi.')
        expect(hr.admin.beta.waiting).toBe('Čekaju u redu (potvrđeni)')
        expect(hr.admin.beta.cap).toBe('Najveći broj računa')
        expect(hr.admin.beta.capHelper).toBe(
            'Najviše računa u beti; botovi i gosti se ne broje. Ostavi prazno ako ograničenja nema. Kad povećaš ograničenje, sljedeći u Redu za stol odmah dobivaju e-poruku.')
        expect(hr.errors.codes.SIGNUP_FULL).toBe(
            'Slobodnih mjesta više nema pa račun nije izrađen. Ispod se upiši u Red za stol i javit ćemo ti se e-porukom čim se oslobodi mjesto.')
        // Ruling 64: "Ispod se ponovno upiši", in SIGNUP_FULL's order ("Ispod se upiši")
        expect(hr.errors.codes.INVITE_LINK_INVALID).toBe(
            'Ova poveznica za registraciju ne vrijedi ili je istekla, a slobodnih mjesta trenutno nema. Ispod se ponovno upiši u Red za stol ili igraj kao gost.')
    })

    test("the line when English didn't load (Ruling 62): what happened, and what to do", () => {
        expect(en.langSwitch.englishFailed).toBe("English didn't load. Reload the page to try again.")
        expect(hr.langSwitch.englishFailed).toBe('Engleski se nije učitao. Ponovno učitaj stranicu pa pokušaj opet.')
    })

    test('the §1.4 words S13 shows', () => {
        expect(hr.titles.learn).toBe('Škola bele')
        expect(en.titles.learn).toBe('Bela school')
        expect(hr.guide.lessons.mus.title).toBe('Mus! Moraš zvati.')
        expect(en.guide.lessons.mus.title).toBe('You must call trump.')
        expect(hr.guide.lessons.padanje.title).toBe('Pad! Pali ste.')
        expect(en.guide.lessons.padanje.title).toBe('Fell! You fell.')
        expect(hr.guide.lessons.lastTrick.title).toBe('Zadnji štih')
        expect(hr.guide.do.challenge).toContain('Prijavi prekršaj')
        expect(hr.guide.exit.label).toBe('Izađi')
        expect(en.guide.exit.label).toBe('Exit')
        // a lesson-only stop's button is not "Dalje", which is the bid's Pass (§1.4)
        expect(hr.guide.next).toBe('Nastavi')
        expect(hr.guide.next).not.toBe(hr.board.pass)
        expect(en.guide.next).toBe('Next')
    })

    test('the words S14 shows (spec §7.3, §7.4, Ruling 9)', () => {
        expect(hr.guide.done.continue).toBe('Nastavi ovu igru')
        expect(en.guide.done.continue).toBe('Continue this game')
        expect(hr.guide.hand2.warning.anyway).toBe('Odigraj svejedno')
        expect(hr.guide.hand2.warning.other).toBe('Odaberi drugu')
        expect(en.guide.hand2.warning.anyway).toBe('Play it anyway')
        expect(hr.guide.end.again).toBe('Ponovi Školu bele')
        expect(hr.guest.needsAccount.signUp).toBe('Registriraj se')
        expect(hr.auth.waitlist.title).toBe('Red za stol')
        expect(hr.titles.ranked).toBe('Rangirano')
        expect(hr.titles.home).toBe('Doma')
        expect(hr.guide.done.addsFriends).toBe('Pajdaši')
        expect(hr.guide.done.addsMatches).toContain('Zapisnik')
        expect(hr.guide.done.addsRanked).toContain('Rangirano')
    })

    test("Ruling 70: the challenge at padanje has its own line, and bela says you call it yourself", () => {
        expect(en.guide.refuse.challengeNow).toBe('Right time: in a real game you\'d challenge now, within 10 seconds. Read this first, then press "Next".')
        expect(hr.guide.refuse.challengeNow).toBe('Točno na vrijeme: u pravoj igri sad bi bio trenutak za prijavu, u roku od 10 sekundi. Prvo pročitaj ovo, pa pritisni „Nastavi”.')
        expect(hr.guide.refuse.challengeNow).toContain(hr.guide.refuse.readFirst)
        expect(en.guide.refuse.challengeNow).toContain(en.guide.refuse.readFirst)
        expect(en.guide.lessons.bela.body).toContain('but you have to call it yourself.')
        expect(en.guide.lessons.bela.body).not.toContain("doesn't count it for you")
    })

    test("Ruling 71's Croatian for hand 2, found by its text", () => {
        expect(hr.guide.hand2.warning.body).toBe('U igri s ljudima netko bi ovu kartu mogao prijaviti kao prekršaj. Botovi nikad ne prijavljuju prekršaje.')
        expect(hr.guide.hand2.why.beat('Tref')).toBe('Prvi je bačen Tref, a ti možeš nadjačati najjači Tref na stolu, pa moraš baciti jači.')
        expect(hr.guide.hand2.why.overTrump).toBe('Prvi je bačen adut, a ti možeš nadjačati najjači adut na stolu, pa moraš baciti jači adut.')
        expect(hr.guide.hand2.why.overCut('Karo')).toBe('Nemaš nijedan Karo, pa moraš rezati adutom, i to jačim od svakog aduta koji je već u štihu, jer imaš jači.')
        expect(hr.guide.hand2.why.followTrump).toBe('Prvi je bačen adut, a ti imaš adut, pa moraš odgovoriti adutom. Ovdje smiješ baciti bilo koji svoj adut.')
        expect(hr.guide.end.after).toBe('Škola bele završava s tim dijeljenjem, a zatim biraš kako dalje.')
        expect(hr.guide.hand2.tipMust).toMatch(/^Svi ostali su rekli „Dalje”, pa zoveš ti: /)
        expect(en.guide.hand2.tipMust).toMatch(/^Everyone else passed, so you call: /)
        // bela as EN says it since Ruling 70: you call it yourself, within the live-trick budget
        expect(hr.guide.lessons.bela.body).toContain('ali belu moraš zvati ti.')
        expect(hr.guide.lessons.bela.body.length).toBeLessThanOrEqual(140)
    })

    test("Ruling 69's corrections to Škola bele's copy: the 152/162 count, and the Croatian found by its text", () => {
        expect(en.guide.intro.lastTrick).toBe("The last trick is worth 10 more: a hand's cards are worth 152, and 162 with the last trick.")
        expect(hr.guide.intro.lastTrick).toBe('Zadnji štih vrijedi još 10: karte jednog dijeljenja vrijede 152 boda, a sa zadnjim štihom 162.')
        expect(hr.guide.intro.deck).toMatch(/^Bela se igra s 32 karte: /)
        expect(hr.guide.intro.trumpNote).toContain('na početku dijeljenja; ona tuče sve ostale boje.')
        expect(hr.guide.lessons.dalje.body).toContain('a Ivo i Ana igraju protiv vas')
        expect(hr.guide.lessons.dalje.body).toContain('Redom, počevši od igrača nakon djelitelja,')
        expect(hr.guide.lessons.dalje.body).toContain('pa si na redu na kraju.')
        expect(hr.guide.lessons.mus.body).toContain('Kad svi ostali kažu „Dalje”')
        expect(hr.guide.lessons.mus.body).toContain('a Kralj i Baba aduta u istoj ruci čine belu')
        expect(hr.guide.lessons.zvanja.body).toContain('Igra sama pronalazi zvanja i objavljuje ih')
        expect(hr.guide.lessons.followSuit.body).toContain('s tvojom kartom te četiri karte čine štih')
        expect(hr.guide.lessons.bela.body).toContain('Kralj i Baba aduta čine belu')
        expect(hr.guide.lessons.bela.body).toContain('ali belu moraš zvati ti')
        expect(hr.guide.lessons.followTrump.body).toContain('Kad netko otvori adutom')
        expect(hr.guide.lessons.lead.body).toContain('As Tref je već pao')
        expect(hr.guide.lessons.padanje.body).toContain('tvoja ih nema više')
        expect(hr.guide.lessons.padanje.body).toContain('sva 232 boda')
        expect(hr.guide.illegal.bela).toBe('Ivo je otvorio Hercom, a ti ga imaš: moraš odgovoriti Hercom.')
        expect(hr.guide.illegal.followTrump).toBe('Ana je otvorila adutom, a ti imaš Herc: moraš odgovoriti adutom.')
        expect(hr.guide.refuse.bela).toContain('inače nećeš dobiti njezinih 20 bodova')
        expect(hr.guide.refuse.challengeEarly).toMatch(/^U pravoj igri možeš prijaviti čim/)
        expect(hr.guide.refuse.challengeFoul).toContain('točna bi prijava sad odmah završila')
        expect(hr.guide.end.learned).toContain('zbrojiti bodove dijeljenja')
        expect(en.guide.lessons.followSuit.body).toContain('with your card these four cards make a trick')
        expect(en.guide.lessons.lead.body).toContain('The As Tref has been played, so')
        // every "smiješ" says what you may do, and no "Smiješ i nju"
        for (const [path, value] of leaves(hr.guide)) {
            if (typeof value !== 'string') continue
            expect(value, path).not.toMatch(/smiješ bilo/i)
            expect(value, path).not.toContain('Smiješ i nju')
        }
    })

    test("the capacity lines, word for word (capacity spec §8's drafts; the owner reviews them on screenshots)", () => {
        expect(hr.capacity).toEqual({
            guestsTitle: 'Puno je igrača',
            guestsBody: 'Dok je gužva, prednost imaju igrači s računom. Registriraj se i igraj odmah, ili pokušaj za par minuta.',
            guestsBodyFull: 'Dok je gužva, prednost imaju igrači s računom. Upiši se u red za stol ili pokušaj za par minuta.',
            pausedTitle: 'Nove partije su na kratkoj pauzi',
            pausedBody: 'Server je zauzet. Partije koje traju igraju se do kraja. Pokušaj za par minuta.',
            queuePaused: 'Nove partije su na kratkoj pauzi. Tvoje mjesto u redu čuva se do 10 minuta.',
            cutTitle: 'Trebalo nam je tvoje mjesto.',
            cutBody: 'Server je pun, a prednost imaju igrači s računom, pa je ova partija završila. S računom ti se to neće dogoditi.',
        })
        expect(en.capacity).toEqual({
            guestsTitle: 'Lots of players right now',
            guestsBody: "Players with an account go first while it's busy. Sign up and you can play right away, or try again in a few minutes.",
            guestsBodyFull: "Players with an account go first while it's busy. Join the waitlist for a seat, or try again in a few minutes.",
            pausedTitle: 'New games are paused for a moment',
            pausedBody: 'The server is busy. Games already running carry on. Try again in a few minutes.',
            queuePaused: 'New games are paused for a moment. Your place in the queue is kept for up to 10 minutes.',
            cutTitle: 'We needed your seat.',
            cutBody: "The server is full and players with an account go first, so this game has ended. With an account, that won't happen to you.",
        })
        // the site's own verb (§1.4), as the guest notice's button says it
        expect(hr.capacity.guestsBody).toContain(hr.guest.needsAccount.signUp)
        // and the waitlist's own name where the button is the waitlist (the owner's line, 2026-12-13)
        expect(hr.capacity.guestsBodyFull.toLowerCase()).toContain(hr.auth.waitlist.title.toLowerCase())
        expect(en.capacity.guestsBodyFull).toContain(en.auth.waitlist.submit)
        const codes = (c: typeof en) => [c.errors.codes.GUESTS_PAUSED, c.errors.codes.NEW_GAMES_PAUSED, c.errors.codes.CAPACITY_LIMITS_INVALID]
        expect(codes(hr)).toEqual([
            'Puno je igrača. Pokušaj za par minuta.',
            'Nove partije su na kratkoj pauzi. Pokušaj za par minuta.',
            'Ta se ograničenja ne slažu. Provjeri ih i spremi ponovno.',
        ])
        expect(codes(en)).toEqual([
            'Lots of players right now. Try again in a few minutes.',
            'New games are paused for a moment. Try again in a few minutes.',
            "Those limits don't fit together. Check them and save again.",
        ])
    })

    test("/admin's New games: the given title, switch and lead (capacity spec §6, mockup 4)", () => {
        expect(hr.admin.capacity.title).toBe('Nove partije')
        expect(en.admin.capacity.title).toBe('New games')
        expect(hr.admin.capacity.newGames).toEqual({ OPEN: 'Otvoreno', ACCOUNTS_ONLY: 'Samo računi', PAUSED: 'Pauza' })
        expect(en.admin.capacity.newGames).toEqual({ OPEN: 'Open', ACCOUNTS_ONLY: 'Accounts only', PAUSED: 'Paused' })
        expect(en.admin.capacity.lead).toBe('Running games always finish. "Accounts only" stops new guest games; "Paused" stops every new game.')
        // the lead names the switch's own words, and says what capacity.pausedBody says of running games
        for (const c of [en, hr]) {
            expect(c.admin.capacity.lead).toContain(c.admin.capacity.newGames.ACCOUNTS_ONLY)
            expect(c.admin.capacity.lead).toContain(c.admin.capacity.newGames.PAUSED)
        }
        expect(hr.admin.capacity.lead).toContain('Partije koje traju')
    })
})
