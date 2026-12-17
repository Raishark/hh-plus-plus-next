const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const {setTimeout: wait} = require('node:timers/promises')
const test = require('node:test')
const {NOW, createPage, runUserscript, root} = require('./helpers')

const ready = (window) => new Promise(resolve => window.$(resolve)).then(() => wait(20))

test('the release updates itself from this repository only, and the dev build never does', () => {
    const read = file => fs.readFileSync(path.join(root, 'dist', file), 'utf8')
    const header = script => script.slice(0, script.indexOf('// ==/UserScript==') + 19)
    const meta = read('hh-plus-plus-next.meta.js')
    const raw = 'https://raw.githubusercontent.com/Raishark/hh-plus-plus-next/main/dist/'
    assert.ok(meta.startsWith('// ==UserScript=='))
    // Tampermonkey compares this @version with the installed one
    assert.equal(meta, header(read('hh-plus-plus-next.user.js')))
    assert.match(meta, new RegExp(`@version +${require('../package.json').version.replaceAll('.', '\\.')}\n`))
    assert.match(meta, new RegExp(`@updateURL +${raw}hh-plus-plus-next\\.meta\\.js\n`))
    assert.match(meta, new RegExp(`@downloadURL +${raw}hh-plus-plus-next\\.user\\.js\n`))
    assert.doesNotMatch(meta, /\{\{|zoop0kemon\/hh-plus-plus/)
    assert.doesNotMatch(header(read('hh-plus-plus-next.dev.user.js')), /updateURL|downloadURL/)
})

test('every module is registered, configurable and the config pane opens', async t => {
    const {window} = runUserscript()
    t.after(() => window.close())
    await ready(window)

    window.$('.hh-plus-plus-config-button').trigger('click')
    // 86 settings from HH++ 1.41.7 on Hentai Heroes + 2 from the dashboard; update it when adding settings
    assert.equal(window.$('.hh-plus-plus-config-panel input[type=checkbox]').length, 90)

    const visible = () => window.$('.config-setting').filter((i, setting) => !setting.hidden).length
    const onTab = visible()
    assert.ok(onTab > 0 && onTab < 20, 'only the first tab')
    const search = text => window.$('.config-search').val(text).trigger('input')
    search('VILLAIN')
    assert.ok(visible() > 0 && visible() < 10)
    search('no such setting')
    assert.equal(visible(), 0)
    assert.match(window.$('.no-results').text(), /No settings/)
    window.$('.config-tab[rel=st]').trigger('click')
    assert.equal(visible(), window.$('.config-setting[data-tab=st]').length)
    assert.equal(window.$('.config-tab.selected').attr('rel'), 'st')
    assert.equal(window.$('.config-search').val(), '')
    window.$('.toggle-credits').trigger('click')
    assert.equal(visible(), 0)
    assert.ok(window.$('.credits-panel').hasClass('shown'))
    const tabs = window.$('.config-tab').toArray().map(tab => tab.getAttribute('rel'))
    assert.ok(window.$('.config-setting').toArray().every(({dataset}) => tabs.includes(dataset.tab)), 'every setting is on a tab')
})

test('the settings are in the window of every page, and say when a change needs a reload', async t => {
    const {window} = runUserscript({page: '/leagues.html', storage: {HHPlusPlusDashboard: {open: true, order: ['ending', 'waiting']}}})
    t.after(() => window.close())
    await ready(window)
    const {$} = window
    assert.equal($('.hh-plus-plus-config-panel').length, 0, 'not built until it is opened')
    $('[data-tab=settings]').trigger('click')
    assert.equal($('.script-dashboard-content .hh-plus-plus-config-panel.shown.embedded').length, 1)

    const change = (key, value) => {
        $(`input[name=${key}]`).prop('checked', value).trigger('change')
        return !$('.config-reload').prop('hidden')
    }
    assert.equal(change('core_dashboard_notifications', false), false, 'applied at once')
    assert.equal(change('core_resourceBars', false), true)
    assert.equal(change('core_resourceBars', true), false, 'as it was')

    $('[data-tab=home]').trigger('click')
    assert.equal($('.hh-plus-plus-config-panel').length, 0)
    const ids = Array.from($('.script-dashboard-card'), card => card.className.split(' ')[1])
    assert.deepEqual(ids, ['focus', 'plan', 'energies', 'next', 'ready', 'ending', 'missing', 'waiting'], 'new cards go to their place in a saved order')
    $('[data-tab=settings]').trigger('click')
    assert.equal($('input[name=core_resourceBars]').prop('checked'), true)
})

test('the dashboard shows tracked times, remembers being open and can be disabled', async t => {
    const {window} = runUserscript({storage: {
        HHPlusPlusTrackedTimes: {pop: NOW - 5, popDuration: 1, champs: {}, clubChamp: 0, pachinko: [{type: 'great', time: NOW + 500}]}
    }})
    t.after(() => window.close())
    await ready(window)

    const $panel = window.$('.script-dashboard-panel')
    assert.equal($panel.prop('hidden'), true)
    window.$('.script-dashboard-toggle').trigger('click')
    assert.equal($panel.prop('hidden'), false)
    assert.match($panel.text(), /What to do now.*Villain10available.*Ready now.*Places of Power✓/)
    assert.match($panel.text(), /In progress.*Great Pachinko\d+s/)
    assert.equal(JSON.parse(window.localStorage.HHPlusPlusDashboard).open, true)

    window.$('.hh-plus-plus-config-button').trigger('click')
    window.$('input[name=core_dashboard]').prop('checked', false).trigger('change')
    assert.equal(window.$('.script-dashboard').length, 0)
    assert.equal(window.$('#contains_all > .hh-plus-plus-config-panel.shown').length, 1, 'the settings are still reachable')
    window.$('input[name=core_dashboard]').prop('checked', true).trigger('change')
    await ready(window)
    assert.equal(window.$('.script-dashboard').length, 1)
})

test('the dashboard alerts when something finishes between page loads', async t => {
    const {window} = runUserscript({storage: {
        HHPlusPlusTrackedTimes: {pop: NOW - 5, champs: {}, pachinko: []},
        HHPlusPlusDashboard: {pending: {pop: NOW - 5}}
    }})
    t.after(() => window.close())
    await ready(window)
    assert.match(window.$('.script-dashboard-toast').text(), /Places of Power: ready/)
})

test('league recommendations, customisation and diagnostic', async t => {
    const {window} = runUserscript({storage: {HHPlusPlusDashboard: {open: true}, HHPlusPlusLeagueHistory: [{day: '2020-01-01', points: 10}]}})
    t.after(() => window.close())
    await ready(window)
    const {$} = window
    const text = () => $('.script-dashboard-panel').text()
    const open = tab => $(`.script-dashboard-tabs [data-tab=${tab}]`).trigger('click')
    open('combat')
    assert.equal($('.script-dashboard').find('section, header, footer').length, 0, 'the game restyles these tags')
    assert.match(text(), /Open the league to calculate them/)
    assert.match(text(), /Open the Love Raids/)

    const row = (id, name, history, power) => ({
        player: {id_fighter: id, nickname: name}, match_history: {[id]: history}, boosters: [], power, sim: {win: 0.987}, player_league_points: 500
    })
    window.localStorage.HHPlusPlusRaids = JSON.stringify([{type: 'troll', subtype: 1, id_girl: 1, start: NOW, end: NOW + 9000}])
    window.season_end_at = 5000
    window.opponents_list = [row(1, 'Me', false, 0), row(22, '<b>Rival</b>', [null, null, null], 24.14)]
    $(window.document).trigger('league:sim-done')
    assert.doesNotMatch(text(), /Open the Love Raids/)
    assert.match(text(), /<b>Rival<\/b>98% win · 3 left24\.1points/)
    assert.equal(JSON.parse(window.localStorage.HHPlusPlusLeagueHistory).at(-1).points, 500)
    open('stats')
    assert.equal($('.script-dashboard-chart button').length, 2)
    open('teams')
    assert.match(text(), /Open your teams/)
    open('combat')

    const cards = () => Array.from($('.script-dashboard-card h4'), ({textContent}) => textContent)
    const customise = () => $('.script-dashboard-header button').first().trigger('click')
    assert.deepEqual(cards(), ['League: best opponents', 'Villains with missing drops'])
    customise()
    $('[data-card=villains] button').first().trigger('click')
    $('[data-card=season] input').prop('checked', false)[0].dispatchEvent(new window.Event('change'))
    customise()
    assert.deepEqual(cards(), ['Villains with missing drops', 'League: best opponents'])
    open('home')
    assert.deepEqual(cards(), ['What matters most now', 'Plan: what to upgrade with what you have', 'Energies', 'What to do now', 'Ready now', 'In progress', 'Ending', 'Missing data'])

    window.teams_data = {0: {id_team: '77', caracs: {damage: 5}, girls_ids: ['123', '456'], name: 'Secret'}, 1: {}}
    window.document.elementsFromPoint = () => [] // not in jsdom
    const theme = types => types.map(type => ({type}))
    const synergies = [{element: {type: 'sun'}, bonus_multiplier: 0.2}]
    window.localStorage.HHPlusPlusPlayerData = JSON.stringify({team: {theme_elements: theme(['nature']), synergies}})
    Object.assign(window.opponents_list[1].player, {damage: 110, defense: 80, total_ego: 10, team: {theme_elements: theme(['fire']), synergies, caracs: {damage: 100, defense: 100}}})
    $('.script-dashboard-footer button').last().trigger('click')
    const diagnostic = $('.script-dashboard-panel textarea').val()
    const {dominating, attackRatios, defenceRatios} = JSON.parse(diagnostic).comparison
    assert.deepEqual({dominating, attackRatios, defenceRatios}, {dominating: 1, attackRatios: [1], defenceRatios: [1]})
    assert.equal(JSON.parse(diagnostic).leagueTips.length, 1)
    assert.doesNotMatch(diagnostic, /Rival|22|77|123|Secret/)
    assert.deepEqual(JSON.parse(diagnostic).teams, {N: {id_team: 'numeric string', caracs: {damage: 'number'}, girls_ids: ['numeric string', 2], name: 'string'}})
    customise()
    assert.equal(cards().length, 8)
})

test('season recommendations appear only on the season arena', async t => {
    for (const [page, expected] of [['/season-arena.html', true], ['/home.html', false]]) {
        const {window} = runUserscript({page, storage: {HHPlusPlusDashboard: {open: true, tab: 'combat'}}})
        t.after(() => window.close())
        window.opponents = [{player: {nickname: 'Rival'}, expected: 12.34, sim: {win: 0.8}}]
        await ready(window)
        window.$(window.document).trigger('season:sim-done')
        assert.equal(/Rival80% win12\.3mojo/.test(window.$('.script-dashboard-panel').text()), expected)
    }
})

test('corrupt stored data does not stop the script', async t => {
    const {window} = runUserscript({storage: {HHPlusPlusConfig: '{broken', HHPlusPlusQuestStatus: 'undefined', HHPlusPlusTrackedTimes: '['}})
    t.after(() => window.close())
    await ready(window)
    assert.ok(window.hhPlusPlusConfig)
    assert.equal(window.$('.script-dashboard').length, 1)
})

test('does not run on top of another HH++', t => {
    const {window} = createPage()
    t.after(() => window.close())
    const other = {}
    window.hhPlusPlusConfig = other
    window.eval(fs.readFileSync(path.join(root, 'dist/hh-plus-plus-next.user.js'), 'utf8'))
    assert.equal(window.hhPlusPlusConfig, other)
})
