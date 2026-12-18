const assert = require('node:assert/strict')
const test = require('node:test')
const {NOW, createPage, loadSource} = require('./helpers')

// objects created inside jsdom have other prototypes
const plain = value => JSON.parse(JSON.stringify(value))
// the collectors run once the page is ready, which can take a while when the computer is busy
const stored = async (window, key) => {
    for (let i = 0; i < 100 && window.localStorage[key] === undefined; i++) {await new Promise(resolve => setTimeout(resolve, 10))}
    return JSON.parse(window.localStorage[key])
}

test('dashboard entries and alerts', t => {
    const {window, exports: {collectEntries, checkAlerts}} = loadSource('export * from "./modules/DashboardModule/entries"')
    t.after(() => window.close())
    const collect = (data, energies = []) => plain(collectEntries(key => data[key] ?? null, energies, NOW))

    assert.deepEqual(collect({}), [])
    assert.deepEqual(collect({HHPlusPlusEventTime: NOW - 1, HHPlusPlusLeagueTime: NOW + 9}).map(({id}) => id), ['league'])
    assert.equal(collect({HHPlusPlusTrackedTimes: {champs: {1: {available: true}, 2: {time: NOW + 50}}}})[0].endsAt, 0)
    assert.equal(collect({HHPlusPlusBoosterStatus: {normal: [{endAt: NOW - 5}, {endAt: NOW + 90}, {endAt: NOW + 30}]}})[0].endsAt, NOW + 30)
    assert.deepEqual(collect({HHPlusPlusStarsReady: {count: 2, first: '7'}}).map(({id, href, endsAt}) => [id, href, endsAt]), [['starsReady', '/characters/7', 0]], 'stars that only need gold are ready now')
    assert.deepEqual(collect({HHPlusPlusStarsReady: {count: 0}}), [])

    const waiting = collect({}, [{type: 'kiss', fullIn: 100}])
    const full = collect({}, [{type: 'kiss', fullIn: 0}])
    const alerts = (entries, pending, now) => plain(checkAlerts(entries, pending, now))

    const {pending, due} = alerts(waiting, {}, NOW)
    assert.deepEqual({pending, due}, {pending: {energy_kiss: NOW + 100}, due: []})
    assert.equal(alerts(full, pending, NOW + 98).due.length, 1, 'finished slightly before predicted')
    assert.deepEqual(alerts(full, {}, NOW), {due: [], pending: {}}, 'already ready when first seen')
    assert.equal(alerts(full, pending, NOW + 5000).due.length, 0, 'too old')
    assert.equal(alerts(waiting, {energy_kiss: NOW - 1}, NOW).due.length, 0, 'spent in the meantime')
})

const fighter = (changes) => ({
    hp: 1000, atk: 300, def: 100, critchance: 0.3, atkMult: 1, defMult: 1,
    bonuses: {critDamage: 0, critChance: 0, healOnHit: 0}, ...changes
})

// straightforward version without cache
const bruteForce = (player, opponent) => {
    const attack = (x, turn, crit) => {
        const dmg = Math.max(0, x.atk * x.atkMult ** turn - x.def * x.defMult ** turn) * (crit ? 2 + x.bonuses.critDamage : 1)
        return [Math.ceil(dmg), Math.ceil(dmg * x.bonuses.healOnHit)]
    }
    const play = (hp, opponentHp, turn) => [false, true].reduce((win, crit) => {
        const p = crit ? player.critchance : 1 - player.critchance
        const [dmg, heal] = attack(player, turn, crit)
        if (opponentHp - dmg <= 0) {return win + p}
        const healed = Math.min(player.hp, hp + heal)
        return win + p * [false, true].reduce((win, crit) => {
            const p = crit ? opponent.critchance : 1 - opponent.critchance
            const [dmg2, heal2] = attack(opponent, turn, crit)
            return healed - dmg2 <= 0 ? win : win + p * play(healed - dmg2, Math.min(opponent.hp, opponentHp - dmg + heal2), turn + 1)
        }, 0)
    }, 0)
    return play(player.hp, opponent.hp, 1)
}

test('the simulator matches an uncached calculation', t => {
    const {window, exports: {Simulator}} = loadSource('export {default as Simulator} from "./modules/BattleSimulatorModule/Simulator"')
    t.after(() => window.close())
    const heal = {critDamage: 0.1, critChance: 0, healOnHit: 0.2}
    const cases = [
        [fighter(), fighter()],
        [fighter({bonuses: heal, atkMult: 1.1}), fighter({bonuses: heal, defMult: 1.05})],
        // HP pairs are repeated on different turns
        [fighter({hp: 10, atk: 4, def: 0, atkMult: 1.3}), fighter({hp: 14, atk: 3, def: 0, atkMult: 1.2, bonuses: {...heal, healOnHit: 1}})]
    ]
    cases.forEach(([player, opponent]) => {
        const result = new Simulator({player, opponent}).run()
        assert.ok(Math.abs(result.win - bruteForce(player, opponent)) < 1e-9)
        assert.ok(Math.abs(Object.values(result.points).reduce((a, b) => a + b) - 1) < 1e-9)
    })
})

test('league and season scale each defence with the skills of its owner', async t => {
    const {window, exports: {League, Season}} = loadSource(`
        export {default as League} from "./modules/BattleSimulatorModule/League"
        export {default as Season} from "./modules/BattleSimulatorModule/Season"`)
    t.after(() => window.close())
    const build = (id, defenceSkill) => ({
        id_fighter: id, nickname: 'x', chance: 1, damage: 10, defense: 5, total_ego: 100,
        team: {
            caracs: {chance: 1, damage: 10, defense: 5, ego: 100},
            theme_elements: [],
            synergies: ['fire', 'stone', 'water', 'sun'].map(type => ({element: {type}, bonus_multiplier: 0, team_bonus_per_girl: 0, team_girls_count: 1})),
            girls: [{skills: {10: {skill: {percentage_value: defenceSkill}}}}, {}]
        }
    })
    const player = build(1, 10)
    const opponent = build(2, 20)
    Object.assign(window, {hero_data: player, opponents: [{player: opponent}], caracs_per_opponent: {2: player}})

    for (const simulated of [new League(true, player, {player: opponent}).extract(), new Season(1).extract()]) {
        assert.equal(simulated.player.defMult, 1.2)
        assert.equal(simulated.opponent.defMult, 1.1)
    }
})

test('teams are compared against the opponents as they would be for each team', async t => {
    const {window, exports: {extractTeams, adjustRival, compareTeams}} = loadSource('export * from "./modules/BattleSimulatorModule/compareTeams"')
    t.after(() => window.close())
    const build = (id, theme, damage, sun = 0, skill = {skill: {percentage_value: 1}}) => ({
        id_team: id, slot_index: -id, name: 'unneeded',
        caracs: {chance: 10, damage, defense: 50, ego: 1000},
        theme_elements: theme.map(type => ({type})),
        synergies: ['fire', 'stone', 'water', 'sun'].map(type => ({element: {type}, bonus_multiplier: type === 'sun' ? sun : 0, team_bonus_per_girl: 0, team_girls_count: 1})),
        girls: [{skills: {9: skill, 1: {}}, ico: 'a.png'}, {ico: 'b.png'}]
    })
    const teams = extractTeams({a: build(1, ['water'], 300), b: build(2, ['nature'], 300, 0.2), c: build(3, ['water'], 400), empty: {id_team: null}})
    assert.deepEqual(plain(teams.map(({id_team}) => id_team)), [3, 2, 1], 'ordered by slot')
    assert.deepEqual(plain(teams[0].girls), [{skills: {9: {skill: {percentage_value: 1}}}, ico: 'a.png'}, {skills: {}}])
    assert.throws(() => extractTeams({a: build(1, [], 1, 0, {value: 5})}), /unknown format/)

    // fire beats nature: against the current team (2) the opponent is shown with +10% attack and ego, and 20% less defence
    const player = {chance: 10, damage: 330, defense: 80, total_ego: 1100, team: build(9, ['fire'], 300)}
    const [, current, weak] = teams
    const {damage, defense, total_ego} = adjustRival(player, current, weak)
    assert.deepEqual([damage, defense, total_ego], [300, 100, 1000])
    assert.equal(adjustRival(player, current, current).damage, 330)

    const progress = []
    const {points, fights} = await compareTeams(teams, {team: current}, [{player, remaining: 2}], (done, total) => progress.push([done, total]))
    assert.equal(fights, 2)
    assert.ok(points[0] > points[2] && points.every(value => value > 6 && value <= 50), String(points))
    assert.deepEqual(progress.at(-1), [3, 3])

    const broken = await compareTeams(teams, {team: current}, [{player: {...player, total_ego: NaN}, remaining: 2}], () => {})
    assert.ok(broken.fights === 0 || broken.points.every(Number.isFinite))
})

test('a backup restores the settings without losing newer data', t => {
    const page = createPage({storage: {
        HHPlusPlusConfig: {core_villain: false}, HHPlusPlusLeagueHistory: [{day: '2020-01-01', points: 5}, {day: '2020-01-02', points: 6}],
        HHPlusPlusSeasonStats: {fights: 9}, HHPlusPlusSeasonEndTime: NOW + 10, HHPlusPlusPlayerData: {name: 'private'}, HHPlusPlusTeamStats: {updatedAt: 1}, HHPlusPlusLeagueTime: 5
    }})
    const {window, exports: {buildBackup, parseBackup, restoreBackup}} = loadSource('export * from "./common/backup"', page)
    t.after(() => window.close())
    const storage = window.localStorage
    const get = key => JSON.parse(storage.getItem(`HHPlusPlus${key}`))
    const set = (key, value) => storage.setItem(`HHPlusPlus${key}`, JSON.stringify(value))
    const text = JSON.stringify(buildBackup('1', NOW))
    assert.doesNotMatch(text, /private|LeagueTime/)

    set('Config', {core_villain: true})
    set('LeagueHistory', [{day: '2020-01-02', points: 60}, {day: '2020-01-03', points: 70}])
    set('SeasonStats', {fights: 12})
    set('TeamStats', {updatedAt: 2})
    set('EquipFavorites', [1])
    restoreBackup(parseBackup(text), NOW)
    assert.equal(get('Config').core_villain, false)
    assert.deepEqual(get('LeagueHistory').map(({points}) => points), [5, 60, 70])
    assert.equal(get('SeasonStats').fights, 12)
    assert.equal(get('TeamStats').updatedAt, 2)
    assert.equal(get('EquipFavorites'), null, 'it had the default value')

    storage.clear()
    restoreBackup(parseBackup(text), NOW + 20)
    assert.equal(get('SeasonStats'), null, 'that season is over')
    assert.equal(get('TeamStats').updatedAt, 1)
    storage.clear()
    restoreBackup(parseBackup(text), NOW)
    assert.equal(get('SeasonStats').fights, 9)

    const change = changes => JSON.stringify({...JSON.parse(text), ...changes})
    for (const bad of ['{', 'null', '{}', change({data: {HHPlusPlusConfig: 1}}), change({createdAt: 'x'})]) {
        assert.throws(() => parseBackup(bad), /backupInvalid/)
    }
    assert.throws(() => parseBackup(change({game: 'GH'})), /backupOtherGame/)
    restoreBackup(parseBackup(change({data: {other: 'x', HHPlusPlusPlayerData: '1'}})), NOW)
    assert.deepEqual([storage.getItem('other'), get('PlayerData')], [null, null], 'only known keys')

    // a copy from an older version, before the harem table and the team planner existed
    storage.clear()
    set('HaremList', {sort: 'power'})
    set('TeamPlan', {at: 5})
    set('OldSeasonStats', {fights: 3})
    restoreBackup(parseBackup(JSON.stringify({format: 'hh-plus-plus-next', version: '3.0.0', game: 'HH', createdAt: NOW,
        data: {HHPlusPlusConfig: '{"core_villain":false}', HHPlusPlusOldSeasonStats: '{"fights":1}', HHPlusPlusLeagueScoreOld: '{"points":7}'}})), NOW)
    assert.equal(get('Config').core_villain, false)
    assert.deepEqual([get('HaremList'), get('TeamPlan')], [{sort: 'power'}, {at: 5}], 'what the old copy did not have stays')
    assert.equal(get('OldSeasonStats').fights, 3, 'the one stored is newer')
    assert.equal(get('LeagueScoreOld').points, 7, 'the last league, which the game no longer shows')

    // full storage
    const {setItem} = window.Storage.prototype
    const before = storage.getItem('HHPlusPlusConfig')
    let writes = 0
    window.Storage.prototype.setItem = function (key, value) {
        if (++writes === 2) {throw new Error('quota')}
        setItem.call(this, key, value)
    }
    assert.throws(() => restoreBackup(parseBackup(change({data: {HHPlusPlusConfig: '{"a":1}', HHPlusPlusDashboard: '{}'}})), NOW), /backupFailed/)
    assert.equal(storage.getItem('HHPlusPlusConfig'), before)
    assert.equal(storage.getItem('HHPlusPlusDashboard'), null)
})

test('a failing or invalid response does not affect the other handlers', t => {
    const {window, exports: {Helpers}} = loadSource('export {default as Helpers} from "./common/Helpers"')
    t.after(() => window.close())
    window.console.error = () => {}
    const received = []
    Helpers.onAjaxResponse(/action=a/, () => {throw new Error('broken')})
    Helpers.onAjaxResponse(/action=a/, ({value}) => {received.push(value)})
    const complete = responseText => window.$(window.document).trigger('ajaxComplete', [{responseText}, {data: 'action=a'}])
    complete('<html>')
    complete('{"success": true, "value": 1}')
    assert.deepEqual(received, [1])
})

test('path end time is stored when the timer is filled in late', async t => {
    const {window, exports: {Collector}} = loadSource('export {default as Collector} from "./collectors/PathEventCollector"')
    t.after(() => window.close())
    window.$('body').append('<div class="potions-paths-timer"></div>')
    Collector.collectEndTime('pov')
    window.$('.potions-paths-timer').attr('data-time-stamp', '60')
    assert.equal(await stored(window, 'HHPlusPlusPathTimePoV'), NOW + 60)
})

test('league opponents are ranked by expected points, the ones whose boosters run out go last', t => {
    const {window, exports: {rankOpponents}} = loadSource('export * from "./modules/DashboardModule/recommendations"')
    t.after(() => window.close())
    const opponent = (id, power, changes = {}) => ({
        player: {id_fighter: id, nickname: `p${id}`}, match_history: {[id]: [null, null, null]}, boosters: [], power, sim: {win: 0.5}, ...changes
    })
    const tips = plain(rankOpponents([
        opponent(1, 10),
        opponent(2, 24, {boosters: [{expiration: 50}, {expiration: 90}]}),
        opponent(3, 20, {match_history: {3: [{attacker_won: 'won'}, null, null]}}),
        opponent(4, 25, {match_history: {4: [{}, {}, {}]}}),
        opponent(5, 0, {match_history: {5: false}}),
        opponent(6, undefined, {sim: undefined}),
        opponent(7, 15, {boosters: [{expiration: 5000}]})
    ], NOW, NOW + 1000))

    assert.deepEqual(tips.map(({id}) => id), ['3', '7', '1', '2'])
    assert.equal(tips[0].remaining, 2)
    assert.equal(tips[1].waitUntil, undefined, 'boosted until after the end, waiting is useless')
    assert.equal(tips[3].waitUntil, NOW + 90)
})

test('villains are ranked by limited drops, rarity and progress', t => {
    const {window, exports: {rankVillains, recordDay}} = loadSource('export * from "./modules/DashboardModule/recommendations"')
    t.after(() => window.close())
    const villains = [
        {key: 'a', world: 2, girls: {1: ['1']}},
        {key: 'b', world: 3, girls: {1: ['2'], 2: ['3']}},
        {key: 'c', world: 4, girls: {1: ['4']}},
        {key: 'done', world: 5, girls: {1: ['5']}},
        {key: 'far', world: 9, girls: {1: ['6']}},
        {key: 'side', world: 2, opponent: 20, adventure: 2, girls: {1: ['7']}}
    ]
    const girls = new window.Map(Object.entries({
        1: {name: 'One', rarity: 'common', shards: 90},
        2: {name: 'Two', rarity: 'common', shards: 10},
        3: {name: 'Three', rarity: 'epic', shards: 40},
        4: {name: 'Four', rarity: 'epic', shards: 60},
        5: {name: 'Five', rarity: 'epic', shards: 100},
        8: {name: 'Eight', rarity: 'rare', shards: 5}
    }))
    const rank = limited => plain(rankVillains(villains, adventure => adventure === 1 ? 6 : 1, limited, girls))

    assert.deepEqual(rank([]).map(({key}) => key), ['c', 'b', 'a'])
    assert.deepEqual(rank([])[1].missing.map(({name}) => name), ['Three', 'Two'])
    const [first] = rank([{troll: '1', id: '8'}, {troll: '3', id: '5'}])
    assert.deepEqual(first, {id: '1', key: 'a', world: 2, limited: true, missing: [{id: '8', name: 'Eight', rarity: 'rare', shards: 5}]})

    const history = plain(recordDay([{day: '1', points: 1}, {day: '2', points: 2}], '2', 5))
    assert.deepEqual(history, [{day: '1', points: 1}, {day: '2', points: 5}])
})

test('the fullest energy goes first in what to do now', t => {
    const {window, exports: {nextSteps}} = loadSource('export * from "./modules/DashboardModule/recommendations"')
    t.after(() => window.close())
    const energy = (type, amount, max = 10) => ({type, amount, max})
    const steps = plain(nextSteps([energy('quest', 10), energy('kiss', 4), energy('challenge', 15, 15), energy('fight', 30, 20), energy('worship', 0), energy('drill', 9)], {challenge: true}))
    assert.deepEqual(steps, [{type: 'fight', amount: 30, full: true}, {type: 'drill', amount: 9, full: false}, {type: 'kiss', amount: 4, full: false}])
})

test('the season opponent with most expected mojo is marked', t => {
    const {window, exports: {Season, rankSeasonOpponents}} = loadSource(`
        export {default as Season} from "./modules/BattleSimulatorModule/Season"
        export {rankSeasonOpponents} from "./modules/DashboardModule/recommendations"`)
    t.after(() => window.close())
    const container = i => `<div class="season_arena_opponent_container opponent-${i}"><div class="player_team_block opponent"><div class="average-lvl"></div></div></div>`
    window.$('body').append(`<div id="season-arena"><div class="opponents_arena">${[0, 1, 2].map(container).join('')}</div></div>`)
    const opponent = (nickname, mojo) => ({player: {nickname}, rewards: {rewards: [{type: 'victory_points', value: String(mojo)}]}})
    Object.assign(window, {hero_data: {current_season_mojo: 8000}, opponents: [opponent('a', 10), opponent('b', 30), opponent('c', 35)]})

    const wins = [1, 0.9, 0.1]
    wins.forEach((win, i) => new Season(i + 1).display({win, scoreClass: ''}))
    // 10, 0.9 * 30 - 0.1 * 10 = 26, 0.1 * 35 - 0.9 * 5 = -1
    const tips = plain(rankSeasonOpponents(Object.values(window.opponents)))
    assert.deepEqual(tips.map(({name, expected}) => [name, Math.round(expected)]), [['b', 26], ['a', 10], ['c', -1]])
    assert.equal(window.$('.script-season-best').length, 1)
    assert.equal(window.$('.opponent-1 .script-season-best').length, 1)
    assert.equal(window.$('.script-season-best-card').length, 1)
    assert.equal(window.$('.opponent-1 .matchRating-expected').text(), '+26')
    assert.deepEqual(plain(rankSeasonOpponents([{player: {nickname: 'x'}}])), [])
})

test('the league sim lets the page respond, and one bad opponent does not stop the rest', async t => {
    const {window, exports: {Module}} = loadSource('export {default as Module} from "./modules/BattleSimulatorModule"', createPage({page: '/leagues.html'}))
    t.after(() => window.close())
    window.console.error = () => {}
    const events = []
    const manager = id => ({extract: () => ({player: fighter(), opponent: fighter()}), display: ({win}) => {events.push(`${id}:${win > 0}`)}})
    const module = new Module()
    module.simManagers = [manager(1), {extract: () => {throw new Error('bad data')}}, manager(3)]
    window.$(window.document).on('league:sim-done', () => events.push('done'))

    const run = module.runManagedSim()
    window.setTimeout(() => events.push('page'))
    await run
    assert.deepEqual(events, ['1:true', 'page', '3:true', 'done'])
})

test('the simulator accuracy pairs each fight with the prediction made before it', t => {
    const {window, exports: {emptyLog, recordLeague, predictSeason, recordSeason, summarize}} = loadSource('export * from "./modules/DashboardModule/accuracy"')
    t.after(() => window.close())
    const match = (won, points) => ({attacker_won: won ? 'won' : 'lost', match_points: `${points}`})
    const opponent = (id, history, power = 20, win = 0.8) => ({player: {id_fighter: id, nickname: `p${id}`}, match_history: {[id]: history}, power, sim: {win}})

    let log = recordLeague(emptyLog(), [opponent(1, [null, null, null]), opponent(2, [match(true, 25), null, null]), {player: {id_fighter: 9}, match_history: {9: false}}], NOW)
    assert.deepEqual(plain(log.outcomes), [], 'nothing to compare yet')
    assert.deepEqual(plain(log.league), {1: {expected: 20, win: 0.8, done: 0}, 2: {expected: 20, win: 0.8, done: 1}})

    log = recordLeague(log, [opponent(1, [match(true, 23), match(false, 9), null], 18, 0.6), opponent(2, [match(true, 25), null, null])], NOW + 60)
    assert.deepEqual(plain(log.outcomes), [
        {mode: 'league', at: NOW + 60, expected: 20, win: 0.8, points: 23, won: true},
        {mode: 'league', at: NOW + 60, expected: 20, win: 0.8, points: 9, won: false}
    ], 'both fights since the last visit use the old prediction')
    assert.deepEqual(plain(log.league[1]), {expected: 18, win: 0.6, done: 2})

    assert.equal(recordLeague(log, [opponent(1, [null, null, null])], NOW + 120).outcomes.length, 2, 'a new week adds nothing')

    log = predictSeason(log, [{player: {id_fighter: 5}, expected: 30, sim: {win: 0.95}}, {player: {id_fighter: 6}, expected: Number.NaN, sim: {win: 0.5}}])
    assert.deepEqual(Object.keys(log.season), ['5'])
    assert.equal(recordSeason(log, '6', 30, NOW).outcomes.length, 2, 'no prediction, no outcome')
    log = recordSeason(log, '5', -10, NOW)
    assert.deepEqual(plain(log.outcomes[2]), {mode: 'season', at: NOW, expected: 30, win: 0.95, points: -10, won: false})
    assert.deepEqual(plain(log.season), {}, 'a prediction is used once')

    const {brier, ...league} = plain(summarize(log.outcomes, 'league'))
    assert.deepEqual(league, {fights: 2, wins: 1, predictedWins: 1.6, points: 32, expectedPoints: 40, surprises: 0})
    assert.ok(Math.abs(brier - 0.34) < 1e-9)
    assert.equal(summarize(log.outcomes, 'season').surprises, 1)
    assert.equal(summarize([], 'league'), undefined)
})

test('the focus puts first what is about to be lost and alerts each plan once', t => {
    const {window, exports: {buildFocus, focusAlerts, fightsUntil}} = loadSource('export * from "./modules/DashboardModule/focus"')
    t.after(() => window.close())
    const HOUR = 3600
    const energy = (type, amount, max, fullIn, secondsPerPoint = 1800) => ({type, amount, max, fullIn, secondsPerPoint})

    assert.equal(fightsUntil(energy('challenge', 5, 15, 100, 2100), NOW, NOW + 4 * HOUR), 5 + 6, 'what there is plus what regenerates')

    const items = buildFocus({
        now: NOW,
        energies: [energy('challenge', 2, 15, 9000, 2100), energy('worship', 10, 10, 0), energy('drill', 9, 10, 1200), energy('kiss', 3, 10, 5000)],
        league: {endsAt: NOW + 2 * HOUR, fightsLeft: 12, updatedAt: NOW - 60},
        seasonEndsAt: NOW + 30 * HOUR,
        entries: [
            {id: 'pop', endsAt: NOW - 5, kind: 'ready', lead: 0},
            {id: 'market', endsAt: NOW + 600, kind: 'ready', lead: 0},
            {id: 'event_sm_event', name: 'Misterios', endsAt: NOW + 2 * HOUR, kind: 'deadline', lead: HOUR},
            {id: 'league', endsAt: NOW + 2 * HOUR, kind: 'deadline', lead: HOUR},
            {id: 'pathOfValor', endsAt: NOW + 3 * 24 * HOUR, kind: 'deadline', lead: HOUR}
        ],
        flags: {updatedAt: NOW - 60, values: {'pvp-arena': 'action', shop: 'expired', 'god-path': 'new'}}
    })
    assert.deepEqual(plain(items.map(({id, key}) => [id, key])), [
        ['leaguePlan', 'focusLeagueShort'],
        ['energy_worship', 'focusFull'],
        ['event_sm_event', 'focusEnding'],
        ['energy_drill', 'focusFillsSoon'],
        ['pop', 'focusReady'],
        ['flag_pvp-arena', 'focusFlag']
    ], 'the league ending replaces its timer; the season ends in more than a day; the market isn\'t ready')
    assert.deepEqual(plain(items[0].data), {fights: 12, energy: 2, regen: 3, possible: 2 + 3, updatedAt: NOW - 60})
    assert.equal(items[0].alert, true)
    assert.equal(items[2].name, 'Misterios')

    const old = buildFocus({now: NOW, energies: [], entries: [], flags: {updatedAt: NOW - 3 * HOUR, values: {'pvp-arena': 'action'}}})
    assert.deepEqual(plain(old), [], 'the menu marks are only trusted for a while')

    const first = focusAlerts(items, {gone: NOW - 1}, NOW)
    assert.deepEqual(plain(first.due.map(({id}) => id)), ['leaguePlan'])
    assert.deepEqual(plain(first.notified), {leaguePlan: NOW + 2 * HOUR}, 'until the league ends; expired ones are dropped')
    assert.deepEqual(plain(focusAlerts(items, first.notified, NOW + 60).due), [], 'only once')
})

test('the home screen gives the end of every event, the menu marks and the market restock', async t => {
    const {window, exports: {Collector, Helpers}} = loadSource('export {default as Collector} from "./collectors/HomeCollector"; export {default as Helpers} from "./common/Helpers"')
    t.after(() => window.close())
    window.notificationData = {'pvp-arena': 'action', shop: 'expired'}
    window.dom_element_timers = [{dom_element: 'market', time_remaining: 1937}, {dom_element: 'club', time_remaining: null}]
    window.$('body').append(`
        <a href="/event.html?tab=sm_event_52"><div><span>Misterios Sensuales</span></div><div class="timer-box" data-time="95843"><span>1d 2h</span></div></a>
        <a href="/event.html?tab=event_560"><span>Días de orgías</span><div class="timer-box" data-time="182243"></div></a>
        <a href="/event.html?tab=event_560"><div class="timer-box" data-time="182243"></div></a>
        <a href="/shop.html"><div class="timer-box" data-time="50"></div></a>`)
    Collector.collect()
    Helpers.runDeferred()
    assert.deepEqual(await stored(window, 'HHPlusPlusHomeSnapshot'), {
        updatedAt: NOW,
        events: [
            {tab: 'sm_event_52', type: 'sm_event', name: 'Misterios Sensuales', endsAt: NOW + 95843},
            {tab: 'event_560', type: 'event', name: 'Días de orgías', endsAt: NOW + 182243}
        ],
        flags: {'pvp-arena': 'action', shop: 'expired'},
        marketAt: NOW + 1937
    })
})

test('the activities give the daily goals, missions and contests of the day, and a plan before the goals start again', async t => {
    const {window, exports: {Collector, Helpers, collectEntries, buildFocus, goalsReach}} = loadSource(
        'export {default as Collector} from "./collectors/ActivitiesCollector"; export {default as Helpers} from "./common/Helpers"; export * from "./modules/DashboardModule/entries"; export * from "./modules/DashboardModule/focus"',
        createPage({page: '/activities.html'}))
    t.after(() => window.close())
    const goal = (objective_name, current, max, potions_reward) => ({objective_name, potions_reward, progress_data: {current, max}, anchor: '/pachinko.html'})
    Object.assign(window, {
        next_update: 3600,
        daily_goals_list: [goal('Pachinko\n', 1, 1, 10), goal('Villanos', 12, 40, 25)],
        daily_goals_tiers: {1: {potions_required: 20}, 2: {potions_required: 40}},
        player_missions: [{state: 'not_started', remaining_time: null}, {state: 'in_progress', remaining_time: 120}, {state: 'done', remaining_time: null}],
        contests: {finished: [{}, {}], active: []},
        contests_timer: {next_contest: 900},
        pop_data: [{status: 'can_start', locked: false}, {status: 'in_progress', locked: false}, {status: 'can_start', locked: true}]
    })
    window.$('body').append('<div id="daily_goals"><div class="potions-total"><div><p>10</p></div></div></div>')
    Collector.collect()
    Helpers.runDeferred()
    const activities = await stored(window, 'HHPlusPlusActivities')
    assert.deepEqual(activities, {
        updatedAt: NOW, resetAt: NOW + 3600, potions: 10, tiers: [20, 40],
        goals: [{name: 'Pachinko', current: 1, max: 1, potions: 10, href: '/pachinko.html'}, {name: 'Villanos', current: 12, max: 40, potions: 25, href: '/pachinko.html'}],
        missions: {total: 3, notStarted: 1, endsAt: [NOW + 120]},
        contests: {finished: 2, nextAt: NOW + 900},
        pop: {ready: 1, total: 2}
    })

    const entries = plain(collectEntries(key => key === 'HHPlusPlusActivities' ? activities : null, [], NOW))
    assert.deepEqual(entries.map(({id, endsAt}) => [id, endsAt]), [['contests', 0], ['missions', NOW + 120], ['dailyGoals', NOW + 3600]])
    assert.deepEqual(plain(collectEntries(key => key === 'HHPlusPlusActivities' ? activities : null, [], NOW + 3600)), [], 'from an earlier day')

    const items = buildFocus({now: NOW, energies: [], entries, goals: {resetAt: NOW + 3600, potions: 10, nextTier: 20, left: 1}})
    assert.deepEqual(plain(items.map(({id, key}) => [id, key])), [['goalsPlan', 'focusGoals'], ['contests', 'focusReady']], 'the plan replaces the deadline')
    assert.deepEqual(plain(items[0].data), {potions: 10, missing: 10, count: 1})
    assert.equal(items[0].alert, true)

    // 10 potions now and 25 left in the villains goal: 35 reach the chest of 20, not the one of 40
    assert.deepEqual(plain(goalsReach(activities)), {left: 1, potionsLeft: 25, reach: 20})
    assert.deepEqual(plain(goalsReach({...activities, potions: 0, goals: []})), {left: 0, potionsLeft: 0, reach: 0})
})

test('economy: resources by day, salaries per hour, raids of girls not owned and an alert before they start', t => {
    const {window, exports: {recordResources, changeSince, incomePerHour, splitRaids, buildFocus}} = loadSource('export * from "./modules/DashboardModule/economy"; export * from "./modules/DashboardModule/focus"')
    t.after(() => window.close())
    let history = recordResources([], '2026-12-15', {soft_currency: 100, hard_currency: 5, unknown: 9, ticket: null})
    history = recordResources(history, '2026-12-16', {soft_currency: 150, hard_currency: 5})
    history = recordResources(history, '2026-12-16', {soft_currency: 170, hard_currency: 4})
    assert.deepEqual(plain(history), [{day: '2026-12-15', values: {soft_currency: 100, hard_currency: 5}}, {day: '2026-12-16', values: {soft_currency: 170, hard_currency: 4}}], 'the last amounts of each day, only known currencies')
    assert.equal(recordResources(history, '2026-12-17', {}), history, 'nothing to record')
    assert.equal(changeSince(history, 'soft_currency', 200, 1, '2026-12-17'), 30)
    assert.equal(changeSince(history, 'soft_currency', 200, 1, '2026-12-16'), 100, 'today doesn\'t count as yesterday')
    assert.equal(changeSince(history, 'frames', 1, 1, '2026-12-17'), undefined)

    assert.deepEqual(plain(incomePerHour([{shards: 100, salary: 600, graded: 0}, {shards: 100, salary: 700, graded: 3}, {shards: 40, salary: 999}])), {perHour: 1200 + 100, girls: 2})

    const raid = (id_raid, start, end, owned) => ({id_raid, id_girl: id_raid, start, end, type: 'troll', subtype: 1, name: `Girl ${id_raid}`, owned})
    const raids = [raid(1, NOW - 10, NOW + 50, false), raid(2, NOW - 10, NOW + 20, false), raid(3, NOW - 10, NOW + 90, true), raid(4, NOW + 600, NOW + 9000, false), raid(5, NOW - 99, NOW - 1, false)]
    const {ongoing, upcoming, owned} = splitRaids(raids, NOW)
    assert.deepEqual([ongoing.map(({id_raid}) => id_raid), upcoming.map(({id_raid}) => id_raid), owned], [[2, 1], [4], 1])

    const items = buildFocus({now: NOW, energies: [], entries: [], raids})
    assert.deepEqual(plain(items.map(({id, name, alert}) => [id, name, alert])), [['raidStart_4', 'Girl 4', true]])
})

test('harem table: owned girls with what is left to upgrade, filtered, sorted and summed up', t => {
    const {window, exports: {toRows, filterRows, sortRows, summarize, recommend}} = loadSource('export * from "./modules/HaremListModule/rows"')
    t.after(() => window.close())
    const girl = (name, rarity, level, level_cap, graded, grade, extra = {}) => ({name, shards: 100, rarity, element: 'fire', class: 1, level, level_cap, graded, grade, xp: 0, affection: 0, salary: 600, base_caracs: [10, 4, 5], ...extra})
    const dictionary = new Map([
        ['1', girl('Ana', 'common', 100, 250, 1, 3, {caracs: {carac1: 100.4, carac2: 40, carac3: 50}})],
        ['2', girl('Bea', 'legendary', 750, 750, 5, 5, {element: 'water', class: 2, pay_time: 3600})],
        ['3', girl('Cleo', 'epic', 300, 300, 3, 3, {salary_per_hour: 1234.4, role: 4})],
        ['4', girl('Dora', 'mythic', 40, 250, 0, 6, {shards: 40})],
        ['5', {name: 'Eva', shards: 100, rarity: 'rare'}],
    ])
    const rows = toRows(dictionary, 750, {'epic:1': 450})
    assert.deepEqual([rows[2].awakenGems, summarize(rows).awakenGems.fire, toRows(dictionary, 750)[2].awakenGems, summarize(toRows(dictionary, 750)).awakenUnknown], [450, 450, null, 1], 'gems for her next awakening when the game gave that cost, else unknown')
    assert.equal(rows[2].perHour, 1234, 'the game\'s own income per hour first')
    assert.deepEqual(plain(rows.map(({name, pending}) => [name, pending])), [['Ana', ['level', 'stars']], ['Bea', []], ['Cleo', ['awaken']]], 'only owned girls with a level; what each one still needs')
    assert.ok(rows[0].xpToCap > 0 && rows[0].affToMax > 0, 'XP to her cap and affection to her last star')
    assert.equal(rows[1].xpToCap + rows[1].affToMax, 0)
    assert.deepEqual([rows[0].mainStat, rows[0].power, rows[1].mainStat, rows[1].power, rows[0].perHour, rows[1].perHour], [100, 190, 0, 0, 400, 600], 'stats the game shows; income from her payment time when known')

    assert.deepEqual(plain(filterRows(rows, {search: 'b'}).map(({name}) => name)), ['Bea'], 'search by name, any case')
    assert.deepEqual(plain(filterRows(rows, {element: 'fire', pending: 'awaken'}).map(({name}) => name)), ['Cleo'])
    assert.deepEqual(plain(filterRows(rows, {pending: 'max'}).map(({name}) => name)), ['Bea'])
    assert.deepEqual(plain(filterRows(rows, {carac: '2'}).map(({name}) => name)), ['Bea'])
    assert.deepEqual(plain(filterRows(rows, {role: '4'}).map(({name}) => name)), ['Cleo'], 'by role')
    assert.deepEqual(plain(sortRows(rows, 'rarity').map(({name}) => name)), ['Bea', 'Cleo', 'Ana'], 'rarity in the game\'s order')
    assert.deepEqual(plain(sortRows(rows, 'level', 'asc').map(({name}) => name)), ['Ana', 'Cleo', 'Bea'])
    assert.deepEqual(plain(sortRows(rows, 'name', 'asc').map(({name}) => name)), ['Ana', 'Bea', 'Cleo'])
    const sum = summarize(rows)
    assert.deepEqual([sum.count, sum.averageLevel, sum.canLevel, sum.toAwaken, sum.missingStars, sum.maxed], [3, 383, 1, 1, 1, 1])

    // Fia: 1 200 + 600 + 600 shown with a +20 % blessing -> 2 000 without it, 300 of it from equipment
    const fia = girl('Fia', 'common', 100, 250, 1, 3, {caracs: {carac1: 1200, carac2: 600, carac3: 600}, blessings: {classic: [20], roles: [20, 25]},
        equips: [{caracs: {carac1: 100, carac2: 100, carac3: 100}}]})
    const [split] = toRows(new Map([['6', fia]]), 750)
    assert.deepEqual([split.power, split.permanent, split.blessed, split.equipment, split.own, split.rolesPower], [2400, 2000, 400, 300, 1700, 3000], 'blessing and equipment told apart, never counted twice')
    assert.equal(split.levelGain, Math.round(1700 * 1.5), 'level 100 -> 250: her own part x 2.5')
    assert.equal(split.starsGain, Math.round(1700 * (1.9 / 1.3 - 1)), 'stars 1 -> 3')
    assert.equal(split.goldToStars, 180000 + 450000, 'the game\'s gold for stars 2 and 3')
    const [ready] = toRows(new Map([['7', girl('Gia', 'common', 100, 250, 1, 3, {affection: 700})]]), 750)
    assert.deepEqual([plain(ready.pending), ready.nextStarGold], [['level', 'stars', 'starReady'], 180000], 'her affection pays star 2: only its gold is missing')
    assert.equal(rows[0].pending.includes('starReady'), false)
    const picks = recommend([...rows, split], 'xp')
    assert.deepEqual(plain(picks.map(({row}) => row.name)), ['Fia', 'Ana'], 'most power per XP first, maxed girls left out')
    assert.equal(recommend(rows, 'gold', 5).every(({ratio}) => ratio > 0), true)

    // awakening: 50 more levels, from 250 to 300, with her own part; the gems are the game's cost
    const [wake] = toRows(new Map([['8', girl('Hel', 'epic', 250, 250, 3, 3, {caracs: {carac1: 2000, carac2: 500, carac3: 500}})]]), 750, {'epic:0': 450})
    assert.deepEqual([wake.awakenGems, wake.awakenGain], [450, Math.round(3000 * (300 / 250 - 1))], 'power the 50 levels give')
    assert.ok(wake.awakenXp > 0, 'and the XP they cost')
    assert.deepEqual(plain(recommend([wake, split], 'gems').map(({row, ratio}) => [row.name, Math.round(ratio)])), [['Hel', Math.round(600 / 450 * 100)]], 'per 100 gems, only girls that can awaken')
})

test('teams: the strongest team, by synergy, and what changes from the saved one', t => {
    const {window, exports: {planTeams, savedTeam, difference, synergiesOf}} = loadSource('export * from "./modules/HaremListModule/teams"')
    t.after(() => window.close())
    const plan = {size: 2, elements: [{type: 'fire', name: 'crit', perGirl: 0.1, max: 0.7, harem: 0.1}, {type: 'water', name: 'heal', perGirl: 0.03, max: 0.21, harem: 0.04}]}
    const girl = (id, element, power, rolesPower = power) => ({id, name: `G${id}`, element, power, rolesPower})
    const rows = [girl('1', 'fire', 900), girl('2', 'water', 800, 2000), girl('3', 'water', 700), girl('4', 'fire', 100)]
    assert.deepEqual(plain(synergiesOf(rows.slice(0, 2), plan.elements).map(({count, value}) => [count, +value.toFixed(3)])), [[1, 0.2], [1, 0.07]], 'harem part + girls x bonus per girl')
    const {best, byElement} = planTeams(rows, plan)
    assert.deepEqual([plain(best.girls.map(({id}) => id)), best.power], [['1', '2'], 1700])
    assert.deepEqual(plain(byElement.map(({element, power}) => [element, power])), [['fire', 1000], ['water', 1500]], 'as many girls of the element as fit')
    assert.deepEqual(plain(planTeams(rows, plan, 'roles').best.girls.map(({id}) => id)), ['2', '1'], 'role blessings count in the modes with roles')
    const saved = savedTeam({id: 9, girls: ['3', '4', '99'], power: 800, modes: ['leagues']}, rows, plan)
    assert.deepEqual([saved.power, saved.missing, saved.gamePower], [800, 1, 800], 'a girl HH++ has not seen is counted as missing')
    const change = difference(best, saved)
    assert.equal(change.power, 900)
    assert.deepEqual(plain(change.synergies.map(({type}) => type)), [], 'one fire and one water in both: no synergy moves')
})

test('teams: fight stats estimated from the hero, the power and the synergy, calibrated on saved teams', t => {
    const {window, exports: {calibrate, estimateStats}} = loadSource('export * from "./modules/HaremListModule/teams"')
    t.after(() => window.close())
    const hero = {carac1: 1000, endurance: 5000, secondary_caracs_sum: 800, chance: 300}
    // made with the rule and constants 100 (damage), 50 (ego), 10 (defence), 0 (harmony)
    const team = (power, darkness) => ({power, synergies: {darkness, nature: 0.1, light: 0, psychic: 0.05},
        caracs: {damage: (1000 + power / 4 + 100) * (1 + darkness), ego: (5000 + 2 * power + 50) * 1.1, defense: 200 + power / 8 + 10, chance: 300 * 1.05}})
    const plan = {hero, teams: [team(4000, 0.1), team(8000, 0.2)]}
    const calibration = calibrate(plan)
    assert.deepEqual(Object.values(calibration).map(({constant, error}) => [Math.round(constant), +error.toFixed(9)]), [[100, 0], [50, 0], [10, 0], [0, 0]], 'the constants found and no error when the rule holds')
    const stats = estimateStats({power: 6000, synergies: [{type: 'darkness', value: 0.3}, {type: 'nature', value: 0}]}, plan, calibration)
    assert.deepEqual(plain(stats), {damage: Math.round(2600 * 1.3), ego: 17050, defense: 960, chance: 300})
    assert.equal(calibrate({teams: []}), null, 'nothing to calibrate on')
})

test('dashboard: events still on, first to end first, with the progress of the opened ones', t => {
    const {window, exports: {listEvents}} = loadSource('export * from "./modules/DashboardModule/economy"')
    t.after(() => window.close())
    const events = [{tab: 'event_1', name: 'Main', endsAt: 300}, {tab: 'sm_event_2', name: 'Side', endsAt: 200}, {tab: 'old_3', name: 'Old', endsAt: 50}]
    const progress = {event_1: {end: 300, total: 10, owned: 4, shards: 120}, mythic_event_9: {name: 'Mythic', end: 250, total: 3, owned: 0, shards: 0}, gone: {end: 10, total: 1, owned: 0, shards: 0}}
    const list = plain(listEvents(events, progress, 100))
    assert.deepEqual(list.map(({tab}) => tab), ['sm_event_2', 'mythic_event_9', 'event_1'], 'ended ones left out, sorted by end')
    assert.equal(list[2].progress.owned, 4)
    assert.equal(list[0].progress, undefined)
    assert.equal(list[1].name, 'Mythic', 'an event only its page told about keeps its name')
})

test('dashboard: what to keep for the harem and what is free, gems short first', t => {
    const {window, exports: {planResources}} = loadSource('export * from "./modules/DashboardModule/economy"')
    t.after(() => window.close())
    const plan = plain(planResources(1000, {fire: {amount: 50, name: 'Fire gem'}, water: {amount: 900}}, {gold: 400, gems: {fire: 200, water: 100, stone: 0}, gemsUnknown: 2}))
    assert.deepEqual(plan.map(({key, free}) => [key, free]), [['gold', 600], ['fire', -150], ['water', 800]])
    assert.equal(plan[1].name, 'Fire gem')
    assert.deepEqual(plain(planResources(undefined, {}, {gold: 5, gems: {}, gemsUnknown: 0})), [], 'no gold known, nothing needed')
})

test('rewards: the game\'s "reward" marks from any page become an alert until they are old', t => {
    const {window, exports: {mergeFlags, buildFocus}} = loadSource('export * from "./collectors/RewardFlagsCollector"; export * from "./modules/DashboardModule/focus"')
    t.after(() => window.close())
    const stored = mergeFlags({}, {leaderboard: 'reward', season: 'action'}, 1000)
    const merged = mergeFlags(stored, {season: 'reward', 'shop-popup': 'reward'}, 2000)
    assert.deepEqual(plain(merged), {leaderboard: {state: 'reward', at: 1000}, season: {state: 'reward', at: 2000}, 'shop-popup': {state: 'reward', at: 2000}}, 'each page updates only its own buttons')
    const ids = now => plain(buildFocus({now, energies: [], entries: [], rewards: merged}).map(({id, alert}) => [id, alert]))
    assert.deepEqual(ids(3000), [['reward_leaderboard', true], ['reward_season', true]], 'shop bundles are left out')
    assert.deepEqual(ids(1000 + 12 * 3600 + 1), [['reward_season', true]], 'a mark older than 12 h may be claimed already')
})

test('strategy: one plan shares out every resource, the scarce ones cost more, nothing is spent twice', t => {
    const {window, exports: {buildActions, planActions, goalMultiplier}} = loadSource('export * from "./modules/DashboardModule/strategy"')
    t.after(() => window.close())
    const row = (id, extra) => ({id, name: `G${id}`, element: 'fire', level: 100, levelCap: 250, levelGain: 0, xpToCap: 0, starsGain: 0, affToMax: 0, goldToStars: 0, awakenGain: 0, awakenXp: 0, awakenGems: 0, ...extra})
    const actions = buildActions([
        row('1', {levelGain: 1000, xpToCap: 1000}),
        row('2', {starsGain: 900, goldToStars: 100, affToMax: 500}),
        row('3', {level: 250, awakenGain: 600, awakenXp: 200, awakenGems: 100}),
        row('4', {level: 250, awakenGain: 5000, awakenXp: 10, awakenGems: null}),
        row('5', {levelGain: 800, xpToCap: 900}),
    ])
    assert.deepEqual(plain(actions.map(({id, kind, cost}) => [id, kind, cost])), [
        ['1', 'level', {xp: 1000}], ['2', 'stars', {gold: 100, affection: 500}], ['3', 'awaken', {gems_fire: 100, xp: 200}], ['5', 'level', {xp: 900}],
    ], 'the game\'s costs; an awakening of unknown cost is left out')
    const plan = planActions(actions, {xp: 1500, gold: 1000, affection: 1000, gems_fire: 100})
    // shares: G1 1000/1500 = 0.67 -> 1500; G2 0.1 + 0.5 = 0.6 -> 1500; G5 0.6 -> 1333 (500 XP left: 400 short); G3 1 + 0.13 -> 529
    assert.deepEqual(plain(plan.actions.map(({id}) => id)), ['1', '2'], 'best deals first while the resources last')
    assert.deepEqual(plain([plan.saveFor.action.id, plan.saveFor.missing, plan.saveFor.reserve]), ['5', {xp: 400}, ['xp']], 'the best deal still unpaid, and what it lacks')
    assert.deepEqual(plain([plan.left, plan.waiting]), [{xp: 500, gold: 900, affection: 500, gems_fire: 100}, 1], 'G5 has more than half its XP: G3, a worse deal, waits instead of eating it')
    const far = planActions(actions, {xp: 1300, gold: 1000, affection: 1000, gems_fire: 100})
    assert.deepEqual(plain([far.saveFor.reserve, far.actions.map(({id}) => id)]), [[], ['2', '1', '3']], 'too far away (300 of 900 XP): nothing is kept for it')
    assert.equal(plan.actions[1].main, 'affection', 'the resource that weighs the most')
    assert.equal(planActions(actions, {}).count, 0, 'no resources known, nothing planned')

    // blessings: the same upgrades weighed for a goal
    const bless = (now, next, rolesNow = now, rolesNext = next) => ({now, next, rolesNow, rolesNext})
    const pair = [
        {id: 'a', name: 'A', element: 'fire', kind: 'level', gain: 1000, cost: {xp: 100}, bless: bless(1, 1.4, 1, 1.4)},
        {id: 'b', name: 'B', element: 'fire', kind: 'level', gain: 1200, cost: {xp: 100}, bless: bless(1, 1, 1.25, 1)},
    ]
    const first = goal => planActions(pair, {xp: 1000}, 10, goal).actions.map(({id, value}) => [id, value])
    assert.deepEqual(plain(first('power')), [['b', 1200], ['a', 1000]], 'power: no blessings')
    assert.deepEqual(plain(first('next')), [['a', 1400], ['b', 1200]], 'next week A is blessed (+40 %)')
    assert.deepEqual(plain(first('roles')), [['b', 1500], ['a', 1000]], 'with roles, B has the role blessing')
    assert.deepEqual(plain(planActions(pair, {xp: 1000}, 10, 'week', ({id}, own) => id === 'a' ? own / 2 : 0).actions.map(({id, own, value}) => [id, own, value])), [['a', 1000, 500]], 'measured by a team: what it gains, girls that do not help it are left out')
    assert.equal(goalMultiplier({now: 1.2, next: null, rolesNow: 1, rolesNext: null}, 'next'), 1, 'next week unknown: no bonus assumed')
})

test('strategy: an upgrade counts for what it does to a team', t => {
    const {window, exports: {teamImpact, bestTeam, girlScore}} = loadSource('export * from "./modules/DashboardModule/strategy"')
    t.after(() => window.close())
    const girl = (id, element, permanent, now = 1, next = 1) => ({id, name: `G${id}`, element, permanent, bless: {now, next, rolesNow: now, rolesNext: next}})
    const girls = [girl('1', 'fire', 1000), girl('2', 'fire', 900), girl('3', 'water', 800), girl('4', 'water', 700, 1, 1.5), girl('5', 'water', 300)]
    assert.deepEqual(plain(bestTeam(girls, 'week', 3)), ['1', '2', '3'])
    assert.deepEqual(plain(bestTeam(girls, 'next', 3)), ['4', '1', '2'], 'next week G4 is blessed (+50 %)')
    assert.equal(girlScore(girls[3], 'next'), 1050)
    const team = ['1', '2', '3']
    assert.deepEqual(plain(teamImpact(girls, team, '2', 100, 'week')), {power: 100, percent: 100 / 2700, inTeam: true}, 'a girl of the team adds all her gain')
    const enters = teamImpact(girls, team, '4', 300, 'week')
    assert.deepEqual(plain([enters.power, enters.replaces.id, enters.inTeam]), [200, '3', false], '700 + 300 replaces the weakest (800): the team gains 200')
    assert.deepEqual(plain(teamImpact(girls, team, '5', 100, 'week')), {power: 0, percent: 0, inTeam: false, gap: 400}, 'still too weak: no gain, and what she lacks')
    assert.deepEqual(plain(teamImpact(girls, [], '1', 100, 'week')), {power: 0, percent: 0, inTeam: false}, 'no team known')
    // fight stats: the calibrated estimate, here ego = (endurance + 2 x power + c) x (1 + nature synergy)
    const plan = {elements: [{type: 'nature', name: 'ego', perGirl: 0.03, max: 0.21, harem: 0}, {type: 'fire', name: 'crit', perGirl: 0.1, max: 0.7, harem: 0}],
        hero: {carac1: 0, endurance: 0, secondary_caracs_sum: 0, chance: 100}}
    const calibration = {damage: {constant: 0}, ego: {constant: 0}, defense: {constant: 0}, chance: {constant: 0}}
    const withStats = teamImpact(girls, team, '2', 270, 'week', plan, calibration)
    assert.equal(+withStats.stats.ego.toFixed(4), 0.1, 'power +10 % -> ego +10 %')
    assert.equal(withStats.stats.chance, 0, 'harmony does not depend on power')
})
test('strategy: upgrades combined on the whole team, never counted twice', t => {
    const {window, exports: {planTeam, lineupOf, describeLineup, teamImpact}} = loadSource('export * from "./modules/DashboardModule/strategy"')
    t.after(() => window.close())
    const girl = (id, element, permanent) => ({id, name: `G${id}`, element, permanent, bless: {now: 1, next: 1, rolesNow: 1, rolesNext: 1}})
    const girls = [girl('A', 'fire', 100), girl('B', 'fire', 90), girl('C', 'water', 80), girl('D', 'water', 80)]
    const up = (id, gain, xp) => ({id, name: `G${id}`, element: 'water', kind: 'level', gain, cost: {xp}})
    const actions = [up('C', 50, 10), up('D', 50, 10)]
    // measured alone, each would add 130 - 90 = 40: 80 together, which the team never gets
    assert.equal(teamImpact(girls, ['A', 'B'], 'C', 50, 'week').power + teamImpact(girls, ['A', 'B'], 'D', 50, 'week').power, 80)
    const plan = planTeam(actions, girls, {xp: 100}, 'week', {size: 2})
    assert.deepEqual(plain([plan.before.power, plan.after.power, plan.steps.map(({team}) => team)]), [190, 260, [40, 30]], 'the second one only beats A: +30, not +40')
    assert.deepEqual(plain([plan.after.ids.sort(), plan.steps.map(({replaces}) => replaces?.id)]), [['C', 'D'], ['B', 'A']], 'who leaves at each step')
    const short = planTeam(actions, girls, {xp: 15}, 'week', {size: 2})
    assert.deepEqual(plain([short.steps.length, short.left, short.missing]), [1, {xp: 5}, {}], 'what you can pay')
    const saving = planTeam(actions, girls, {xp: 15}, 'week', {size: 2, saving: true})
    assert.deepEqual(plain([saving.after.power, saving.missing]), [260, {xp: 5}], 'saving: how far the team goes and what it lacks')
    assert.deepEqual(plain(planTeam([up('C', 5, 10)], girls, {xp: 100}, 'week', {size: 2}).steps), [], 'an upgrade that leaves her out of the team is not taken')
    assert.equal(describeLineup(plan.after.ids, girls, 'week', undefined, null, plan.scores).power, 260, 'the lineup after the upgrades, with them')
    assert.equal(plan.steps[0].action.main, 'xp', 'the resource it weighs on')
    assert.deepEqual(plain(lineupOf(new Map([['x', 3], ['y', 5], ['z', 4]]), 2)), {ids: ['y', 'z'], power: 9})
    const described = describeLineup(['A', 'Q'], girls, 'week')
    assert.deepEqual(plain([described.power, described.missing, described.stats]), [100, 1, null], 'a girl HH++ does not know is missing; no stats without a calibration')
})
test('simulation: lineups ranked by the fight simulator, synergies counted once', async t => {
    const {window, exports: {toSimTeam, simulateLineups, neighbours, League, describeCandidate}} = loadSource(
        'export * from "./modules/DashboardModule/simulation"; export {describeCandidate} from "./modules/DashboardModule/lineups"; export {default as League} from "./modules/BattleSimulatorModule/League"')
    t.after(() => window.close())
    const girl = (id, element, permanent) => ({id, name: `G${id}`, element, permanent, bless: {now: 1, next: 1, rolesNow: 1, rolesNext: 1}})
    const rule = (type, perGirl) => ({type, name: type, perGirl, max: 7 * perGirl, harem: 0})
    const plan = {size: 3, elements: [rule('darkness', 0.02), rule('fire', 0.1), rule('nature', 0.03), rule('stone', 0.02), rule('water', 0.03), rule('sun', 0.02)],
        hero: {carac1: 100, endurance: 1000, secondary_caracs_sum: 100, chance: 100}}
    const calibration = {damage: {constant: 0}, ego: {constant: 0}, defense: {constant: 0}, chance: {constant: 0}}

    // darkness is in the attack, once; fire is read by the fight from the synergies, once
    const plainTeam = describeCandidate('x', [girl(1, 'nature', 100), girl(2, 'nature', 100), girl(3, 'nature', 100)], 'week', plan, calibration)
    const darkTeam = describeCandidate('x', [girl(1, 'darkness', 100), girl(2, 'darkness', 100), girl(3, 'fire', 100)], 'week', plan, calibration)
    const rival = {chance: 100, damage: 100, defense: 50, total_ego: 1000, team: {theme_elements: [], girls: [], synergies: plan.elements.map(({type}) => ({element: {type}, bonus_multiplier: 0, team_bonus_per_girl: 0, team_girls_count: 1}))}}
    const fight = candidate => new League(true, {team: toSimTeam(candidate, plan, -1)}, {player: rival}).extract().player
    const [a, b] = [fight(plainTeam), fight(darkTeam)]
    assert.equal(b.atk / a.atk, Math.round(darkTeam.stats.damage) / Math.round(plainTeam.stats.damage))
    assert.equal(+(darkTeam.stats.damage / plainTeam.stats.damage).toFixed(4), 1.04, 'attack x (1 + 2 darkness girls x 0.02), not squared')
    assert.equal(b.bonuses.critDamage, 0.1, 'critical damage = the fire synergy of the lineup')
    assert.equal(a.bonuses.critDamage, 0)
    assert.deepEqual(plain(fight(plainTeam).theme), ['nature'], 'three girls of an element: the theme the dominance uses')

    // a fake fight: fire is worth a lot, so the simulator must prefer a lineup that is not the strongest
    const girls = [girl('a', 'fire', 100), girl('b', 'nature', 95), girl('c', 'nature', 90), girl('d', 'fire', 50), girl('e', 'fire', 40), girl('f', 'nature', 30)]
    const seen = []
    const evaluate = async candidates => {
        candidates.forEach(({aim, ids}) => aim.startsWith('upgrade') || aim === 'margin' || seen.push([...ids].sort().join()))
        const points = candidates.map(({power, synergies}) => power + 1000 * synergies.fire)
        return {points, wins: points.map(value => Math.min(value / 1000, 1)), fights: 1, rivals: [{index: 0, theme: ['water'], remaining: 1, points, wins: points.map(value => Math.min(value / 1000, 1))}]}
    }
    const actions = [{id: 'd', name: 'Gd', kind: 'level', gain: 50, cost: {xp: 10}}, {id: 'e', name: 'Ge', kind: 'level', gain: 500, cost: {xp: 1e9}}]
    const result = await simulateLineups({girls, goal: 'week', plan, calibration, current: [girls[1], girls[2], girls[5]], actions, budget: {xp: 100}, evaluate})
    assert.equal(new Set(seen).size, seen.length, 'no lineup simulated twice')
    assert.deepEqual(plain([result.byPower.ids, result.bySynergy.aim, [...result.simulator.ids].sort()]), [['a', 'b', 'c'], 'fire', ['a', 'd', 'e']])
    assert.ok(result.simulator.points >= result.byPower.points && result.simulator.points >= result.current.points, 'the simulator best is never worse')
    assert.equal(result.current.points, 215)
    assert.deepEqual(plain(result.swaps[0]), {out: 'Gf', in: 'Ga', points: 170, win: 0.17, robust: true}, 'the best change: A for F, +100 power and +10 % critical damage')
    assert.ok(result.swaps.every(({points}, i) => points > 0 && (!i || points <= result.swaps[i - 1].points)))
    assert.deepEqual(plain(result.upgrades.map(({name, points}) => [name, Math.round(points)])), [['Gd', 50]], 'only what you can pay, simulated on the whole lineup')
    assert.deepEqual(plain(Object.keys(result.simulator.groups)), ['water'])
    assert.ok(neighbours(girls.slice(0, 3), girls, 'week').every(({members}) => new Set(members.map(({id}) => id)).size === 3), 'a change never repeats a girl')
    assert.equal(await simulateLineups({girls, goal: 'week', plan, calibration, current: null, actions: [], budget: {}, evaluate: async () => ({points: [], wins: [], fights: 0, rivals: []})}), null, 'no opponents: no ranking')
})
test('simulation audit: several starts, estimates scaled to the real team, gains beyond the margin, stale results', async t => {
    const {window, exports: {simulateLineups, consistency, simState, compareState, mergeRows, describeCandidate}} = loadSource(
        'export * from "./modules/DashboardModule/simulation"; export {describeCandidate} from "./modules/DashboardModule/lineups"')
    t.after(() => window.close())
    const girl = (id, element, permanent) => ({id, name: `G${id}`, element, permanent, bless: {now: 1, next: 1, rolesNow: 1, rolesNext: 1}})
    const rule = (type, perGirl) => ({type, name: type, perGirl, max: 7 * perGirl, harem: 0})
    const plan = {size: 3, elements: [rule('fire', 0.1), rule('nature', 0.03)], hero: {carac1: 100, endurance: 1000, secondary_caracs_sum: 100, chance: 100}}
    const calibration = {damage: {constant: 0}, ego: {constant: 0}, defense: {constant: 0}, chance: {constant: 0}}
    const girls = [girl('a', 'fire', 100), girl('b', 'nature', 95), girl('c', 'nature', 90), girl('d', 'fire', 50), girl('e', 'fire', 40), girl('f', 'nature', 30), girl('g', 'nature', 20)]
    const fake = value => async candidates => {
        const points = candidates.map(value)
        return {points, wins: points.map(p => p / 1000), fights: 1, rivals: [{index: 0, theme: [], remaining: 1, points, wins: points.map(p => p / 1000)}]}
    }

    // E and G together are worth a lot, G without E costs: from the strongest lineup no change of one girl gets there
    const pair = fake(({power, ids}) => power + (ids.includes('g') ? (ids.includes('e') ? 300 : -200) : 0))
    const input = {girls, goal: 'week', plan, calibration, current: null, actions: [], budget: {}, evaluate: pair}
    const oneStart = await simulateLineups({...input, starts: 1})
    const several = await simulateLineups(input)
    assert.deepEqual(plain([...oneStart.simulator.ids].sort()), ['a', 'b', 'c'], 'one start: stuck on the strongest lineup')
    assert.deepEqual(plain([...several.simulator.ids].sort()), ['a', 'e', 'g'], 'from the fire lineup, which has E, one change reaches E + G')
    assert.equal(several.simulator.points, 460)

    // the estimate scaled to the game's stats of your team: your team gets exactly them, every lineup the same factors
    const current = [girls[1], girls[2], girls[5]]
    const raw = describeCandidate('x', current, 'week', plan, calibration)
    const anchor = {damage: raw.stats.damage * 1.01, ego: raw.stats.ego * 0.98, defense: raw.stats.defense, chance: raw.stats.chance * 1.02}
    const byEgo = fake(({stats}) => stats.ego / 100)
    const anchored = await simulateLineups({...input, current, anchor, evaluate: byEgo})
    assert.equal(Math.round(anchored.current.stats.ego), Math.round(anchor.ego), 'your team: the game\'s own stats')
    assert.equal(+anchored.check.estimateError.ego.toFixed(4), +(1 / 0.98 - 1).toFixed(4), 'how far the estimate was')
    const strongest = describeCandidate('x', girls.slice(0, 3), 'week', plan, calibration)
    assert.equal(Math.round(anchored.byPower.stats.ego), Math.round(strongest.stats.ego * 0.98), 'the other lineups, scaled by the same factor')

    // a gain smaller than the estimate's error is not presented as a sure one
    const close = [girls[0], girls[1], girls[3]]
    const exactish = {...input, current: close, evaluate: byEgo}
    const sure = await simulateLineups({...exactish, calibration: {...calibration, ego: {constant: 0, error: 0.01}}})
    const doubtful = await simulateLineups({...exactish, calibration: {...calibration, ego: {constant: 0, error: 0.5}}})
    assert.ok(sure.simulator.points > sure.current.points, 'a better lineup exists')
    assert.equal(sure.check.robust, true, 'its gain holds with the stats 1 % lower')
    assert.equal(doubtful.check.robust, false, 'not with them 50 % lower')
    assert.ok(doubtful.swaps.every(({robust}) => robust === false))
    assert.equal(sure.simulator.byRival, undefined, 'the per-opponent chances are not stored')

    // better and worse, fight by fight, only where both were simulated
    const rivals = [{remaining: 3}, {remaining: 2}, {remaining: 1}]
    assert.deepEqual(plain(consistency({byRival: {0: 0.6, 1: 0.2, 2: 0.5}}, {byRival: {0: 0.5, 1: 0.3}}, rivals)), {better: 3, worse: 2})

    // one row per lineup and result: your team and the strongest are the same, the same girls after upgrades are not
    const team = (ids, points) => ({ids, points})
    assert.deepEqual(plain(mergeRows([{key: 'current', team: team(['a', 'b'], 9)}, {key: 'power', team: team(['b', 'a'], 9)}, {key: 'upgrades', team: team(['a', 'b'], 10)}]).map(({keys}) => keys)),
        [['current', 'power'], ['upgrades']])

    // stale: any part that changed; a part this page can't see is unknown, not taken as unchanged
    const rivalList = [{player: {damage: 1, defense: 2, total_ego: 3}, remaining: 3}]
    const then = simState({girls, team: ['a', 'b', 'c'], plan, rivals: rivalList})
    assert.deepEqual(plain(compareState(then, simState({girls, team: ['c', 'b', 'a'], plan, rivals: rivalList}))), {changed: [], unknown: [], rivals: {changed: 0, total: 1}}, 'the order of the team doesn\'t matter')
    assert.deepEqual(plain(compareState(then, simState({girls, team: ['a', 'b', 'c'], plan, rivals: [{...rivalList[0], remaining: 2}]}))).changed, ['rivals'], 'a fight done since')
    assert.deepEqual(plain(compareState(then, simState({girls: [{...girls[0], permanent: 101}, ...girls.slice(1)], team: ['a', 'b', 'c'], plan}))), {changed: ['girls'], unknown: ['rivals'], rivals: null})
    // other players change their teams all the time: one of twenty is told, not a reason to drop the result; three are
    const many = Array.from({length: 20}, (_, i) => ({player: {damage: i, defense: 1, total_ego: 1}, remaining: 3}))
    const before = simState({rivals: many})
    const drift = n => compareState(before, simState({rivals: many.map((rival, i) => i < n ? {...rival, player: {...rival.player, defense: 2}} : rival)}))
    assert.deepEqual(plain(drift(1)), {changed: [], unknown: [], rivals: {changed: 1, total: 20}})
    assert.deepEqual(plain(drift(3)).changed, ['rivals'])
    assert.deepEqual(plain(compareState({rivals: 'abc'}, before)).changed, ['rivals'], 'a stored value of another shape: changed, not a crash')
})
test('lineups: teams that aim at each synergy, what they gain and what they give up', t => {
    const {window, exports: {buildCandidates, synergyOf, themeOf, compareCandidates, contributions, describeCandidate}} = loadSource('export * from "./modules/DashboardModule/lineups"')
    t.after(() => window.close())
    // the game's own figures of a saved team: psychic harem part 0.0245 + 2 girls x 0.02 = 0.0645, fire 0.1085 + 2 x 0.1 = 0.3085
    assert.equal(+synergyOf({perGirl: 0.02, max: 0.14, harem: 0.0245}, 2).toFixed(4), 0.0645)
    assert.equal(+synergyOf({perGirl: 0.1, max: 0.7, harem: 0.1085}, 2).toFixed(4), 0.3085)
    assert.equal(+synergyOf({perGirl: 0.1, max: 0.7, harem: 0.1085}, 9).toFixed(4), 0.8085, 'the team part is capped')
    const girl = (id, element, permanent) => ({id, name: `G${id}`, element, permanent, bless: {now: 1, next: 1, rolesNow: 1, rolesNext: 1}})
    assert.deepEqual(plain(themeOf([girl(1, 'water', 1), girl(2, 'water', 1), girl(3, 'water', 1), girl(4, 'fire', 1)])), ['water'], '3 girls of an element: its theme')
    assert.deepEqual(plain(themeOf([girl(1, 'water', 1), girl(2, 'water', 1), girl(3, 'fire', 1)])), [])
    const plan = {size: 3, elements: [{type: 'fire', name: 'crit', perGirl: 0.1, max: 0.7, harem: 0}, {type: 'nature', name: 'ego', perGirl: 0.03, max: 0.21, harem: 0}],
        hero: {carac1: 0, endurance: 0, secondary_caracs_sum: 0, chance: 100}}
    const girls = [girl('a', 'fire', 100), girl('b', 'nature', 95), girl('c', 'nature', 90), girl('d', 'fire', 50), girl('e', 'fire', 40), girl('f', 'nature', 30)]
    const candidates = buildCandidates(girls, 'week', plan)
    assert.deepEqual(plain(candidates.map(({aim, ids}) => [aim, ids])), [['power', ['a', 'b', 'c']], ['fire', ['a', 'd', 'e']], ['nature', ['b', 'c', 'f']]],
        'the strongest team, then the strongest with 3 girls of each element; duplicates dropped')
    const [best, fire] = candidates
    const change = compareCandidates(fire, best)
    assert.deepEqual(plain([+change.power.toFixed(4), change.themeGained, change.synergies.map(({type, change}) => [type, +change.toFixed(2)])]),
        [+(190 / 285 - 1).toFixed(4), ['fire'], [['fire', 0.2], ['nature', -0.06]]], 'gives up a third of the power for +20 % critical damage and the fire theme')
    const calibration = {damage: {constant: 0}, ego: {constant: 0}, defense: {constant: 0}, chance: {constant: 0}}
    const withStats = describeCandidate('power', best.members, 'week', plan, calibration)
    assert.equal(withStats.stats.ego, Math.round(2 * 285 * 1.06), 'ego = 2 x power x (1 + nature synergy), the calibrated estimate')
    const parts = contributions(withStats, girls, 'week', plan, calibration)
    assert.deepEqual(plain(parts.map(({girl, replacement}) => [girl.id, replacement.id])), [['a', 'd'], ['b', 'd'], ['c', 'd']], 'each girl against the best one left out')
    assert.deepEqual(plain(parts[1].synergies.map(({type, change}) => [type, +change.toFixed(2)])), [['fire', -0.1], ['nature', 0.03]], 'B brings her nature synergy; without her a fire girl would come')
})
test('blessings: which of a week\'s blessings a girl gets, the role one only with roles', t => {
    const {window, exports: {blessingBonuses, blessingMultiplier}} = loadSource('export * from "./common/blessings"')
    t.after(() => window.close())
    const week = [{key: 'element', value: 'psychic', bonus: 20}, {key: 'eye_colors', value: 'F0F', bonus: 35}, {key: 'role', value: 10, bonus: 25}, {key: 'rarity', value: 'common', bonus: 30}]
    const girl = {element: 'psychic', eye_colors: ['F0F', '000'], role: 10, rarity: 'starting'}
    assert.deepEqual(plain(blessingBonuses(girl, week)), [20, 35, 25, 30], 'colours are lists; a starting girl counts as common')
    assert.deepEqual(plain(blessingBonuses(girl, week, false)), [20, 35, 30])
    assert.equal(+blessingMultiplier({element: 'fire'}, week, false).toFixed(4), 1)
    assert.equal(+blessingMultiplier({element: 'psychic', role: 10}, week).toFixed(4), 1.5)
})

test('drops: what the game gives after each fight, summed by type and by girl', t => {
    const {window, exports: {toDrop, recordDrop, summarizeDrops, MAX_DROPS}} = loadSource('export * from "./modules/DashboardModule/economy"')
    t.after(() => window.close())
    const answer = {data: {rewards: [{type: 'soft_currency', value: '12,345'}, {type: 'item', value: {id: 3}}, {type: 'soft_currency', value: 5}],
        shards: [{id_girl: 7, name: 'Ana', previous_value: 10, value: 14}, {id_girl: 8, previous_value: 100, value: 100}]}}
    const drop = toDrop(answer, 'troll', '12', 1, 100)
    assert.deepEqual(plain(drop), {at: 100, source: 'troll', opponent: '12', battles: 1, rewards: {soft_currency: 12350, item: 1}, shards: [{id: '7', name: 'Ana', gained: 4}]}, 'separators read, an item counts 1, no gain no shard')
    assert.equal(toDrop({data: {}}, 'troll', null, 1, 100), null, 'nothing given, nothing kept')
    assert.equal(toDrop(undefined, 'troll', null, 1, 100), null)
    let log = recordDrop([], drop)
    log = recordDrop(log, toDrop({data: {rewards: [{type: 'soft_currency', value: 50}], shards: [{id_girl: 7, previous_value: 14, value: 16}]}}, 'troll', '12', 10, 200))
    const sum = summarizeDrops(log, 150)
    assert.deepEqual(plain([sum.fights, sum.rewards, sum.shards]), [10, [['soft_currency', 50]], [{id: '7', gained: 2}]], 'only since the date, x10 counts 10 fights')
    assert.deepEqual(plain(summarizeDrops(log, 0).shards), [{id: '7', name: 'Ana', gained: 6}])
    assert.equal(Array.from({length: MAX_DROPS + 5}).reduce(list => recordDrop(list, drop), []).length, MAX_DROPS, 'the log stays small')
})

test('club: points gained each day by the club and by you, and the last day you gave', t => {
    const {window, exports: {clubEvolution}} = loadSource('export * from "./modules/ClubStatsModule/stats"')
    t.after(() => window.close())
    const history = [
        {day: '2026-01-01', points: {1: 100, 2: 50}},
        {day: '2026-01-02', points: {1: 130, 2: 50, 3: 10}},
        {day: '2026-01-04', points: {1: 130, 2: 90, 3: 15}},
    ]
    const {days, lastGiven} = clubEvolution(history, '1')
    assert.deepEqual(plain(days), [{day: '2026-01-02', club: 30, hero: 30}, {day: '2026-01-04', club: 45, hero: 0}], 'a member who joins counts from the next day')
    assert.equal(lastGiven, '2026-01-02')
    assert.deepEqual(plain(clubEvolution(history, '9').days.map(({hero}) => hero)), [null, null], 'not in the club')
    assert.deepEqual(plain(clubEvolution([], '1')), {days: [], lastGiven: null})
})

test('i18n: every language has every text, except the game\'s villain and world names', t => {
    const {window, exports} = loadSource(['En', 'Es', 'Fr', 'De', 'It', 'Ru'].map(lang => `export * as ${lang} from "./i18n/labels/${lang}"`).join('; '))
    t.after(() => window.close())
    const {En, ...others} = exports
    assert.ok(Object.keys(En.dashboard ?? {}).length > 100 && Object.keys(others).length === 5, 'the labels were loaded')
    for (const [lang, labels] of Object.entries(others)) {
        const missing = Object.entries(En).filter(([group]) => !/^villain/.test(group))
            .flatMap(([group, keys]) => typeof keys === 'object' ? Object.keys(keys).filter(key => labels[group]?.[key] === undefined).map(key => `${group}.${key}`) : [])
        assert.deepEqual(missing, [], `${lang} is missing texts`)
    }
})

test('blessings: the condition line names the category in any language', t => {
    const {window, exports: {splitCondition}} = loadSource('export * from "./collectors/BlessingsCollector"')
    t.after(() => window.close())
    const labels = [['eye_colors', 'Color de Ojos\r\n'], ['element', 'Elemento'], ['role', 'Rol'], ['figure', 'Posición favorita']]
    assert.deepEqual(plain(splitCondition('Color de Ojos\n Lila', labels)), ['eye_colors', 'Lila'])
    assert.deepEqual(plain(splitCondition(' Rol Sexomante ', labels)), ['role', 'Sexomante'])
    assert.deepEqual(plain(splitCondition('Posición favorita Amante tierno', labels)), ['figure', 'Amante tierno'])
    assert.deepEqual(plain(splitCondition('Rolando', labels)), [], 'a word that only starts like a category is not one')
})

test('club: how contributions are shared, your place, and what each member gave since an earlier day', t => {
    const {window, exports: {clubSummary, recordClub, changesSince, upgradesSummary}} = loadSource('export * from "./modules/ClubStatsModule/stats"')
    t.after(() => window.close())
    const upgrade = (level, contribution, next_level_contribution_amount) => ({level, contribution, next_level_contribution_amount, bonus: 0.05, next_level_bonus: 0.055, next_level_contribution_type: 'hard_currency'})
    const ups = upgradesSummary({member_cap: upgrade(10, 120, 50), charm_stats: upgrade(10, 0, 50), endurance_stats: upgrade(12, 30, 150)})
    assert.deepEqual([ups.missing, ups.cheapest.key, plain(ups.stuck.map(({key}) => key))], [170, 'charm_stats', ['member_cap']], 'what is missing leaves out the upgrade that holds more than its cost')
    const member = (id_member, contribution_points, level = 100) => ({id_member, contribution_points, level})
    const members = [member(1, 600), member(2, 300), member(3, 0, 200), member(4, 100), member(5, 0)]
    assert.deepEqual(plain(clubSummary(members, 4)), {members: 5, total: 1000, average: 200, median: 100, top3Share: 1, idle: 2, averageLevel: 120, heroRank: 3, heroShare: 0.1})
    assert.equal(clubSummary(members.slice(0, 4), 9).median, 200, 'even count: middle two averaged')
    assert.equal(clubSummary(members, 9).heroRank, 0, 'not in the club')
    assert.equal(clubSummary([], 1).total, 0)

    let history = recordClub([], '2026-12-15', members)
    history = recordClub(history, '2026-12-16', [member(1, 650), member(2, 300)])
    history = recordClub(history, '2026-12-16', [member(1, 700), member(2, 310)])
    assert.deepEqual(plain(history.map(({day}) => day)), ['2026-12-15', '2026-12-16'], 'one entry a day, the last one wins')
    const now = [member(1, 760), member(2, 310), member(6, 50)]
    assert.deepEqual(plain(changesSince(history, '2026-12-17', now)), {since: '2026-12-16', byId: {1: 60, 2: 0}, total: 60}, 'new members have no earlier figure')
    assert.deepEqual(plain(changesSince(history, '2026-12-16', now)).since, '2026-12-15', 'today does not count')
    assert.equal(changesSince([], '2026-12-17', now), null)
    let long = []
    for (let day = 1; day <= 35; day++) {long = recordClub(long, `2026-11-${`${day}`.padStart(2, '0')}`, members)}
    assert.equal(long.length, 30, 'only the last 30 days are kept')
})

test('every game word a translation uses exists in that language, so no text says "undefined"', () => {
    const fs = require('node:fs')
    const path = require('node:path')
    const dir = path.join(__dirname, '..', 'src', 'i18n', 'labels')
    fs.readdirSync(dir).filter(file => file.endsWith('.js')).forEach(file => {
        const text = fs.readFileSync(path.join(dir, file), 'utf8')
        const words = text.match(/HH:\s*\{([^}]*)\}/)
        if (!words) {return}
        const keys = new Set([...words[1].matchAll(/([\p{L}\w]+)\s*:/gu)].map(match => match[1]))
        const used = [...text.matchAll(/gameConfig\.([\p{L}\w]+)/gu)].map(match => match[1])
        assert.deepEqual(used.filter(key => !keys.has(key)), [], file)
    })
})

test('the panel says which pages it still needs, and forgets an old home screen', t => {
    const {window, exports: {findMissingData}} = loadSource('export * from "./modules/DashboardModule/entries"')
    t.after(() => window.close())
    const ids = storage => plain(findMissingData(key => storage[key.replace('HHPlusPlus', '')] ?? null, NOW).map(({id}) => id))
    assert.deepEqual(ids({}), ['missing_home', 'missing_league', 'missing_season', 'missing_activities', 'missing_raids', 'missing_pop', 'missing_pachinko', 'missing_champions', 'missing_market'])
    assert.deepEqual(ids({
        HomeSnapshot: {updatedAt: NOW - 60, events: [], flags: {}, marketAt: NOW + 60},
        Activities: {resetAt: NOW + 60},
        Raids: [{end: NOW + 60}],
        LeagueTips: {endsAt: NOW + 60, tips: [], fightsLeft: 3},
        SeasonEndTime: NOW + 60,
        TrackedTimes: {pop: NOW, pachinko: [{type: 'great', time: NOW}], champs: {1: {available: true}}}
    }), [])
    assert.deepEqual(ids({HomeSnapshot: {updatedAt: NOW - 13 * 3600, events: [], flags: {}}, LeagueTips: {endsAt: NOW + 60, tips: []}, SeasonEndTime: NOW - 1}).slice(0, 3),
        ['missing_home', 'missing_league', 'missing_season'], 'stale, from before 3.3.0 and over')
})
