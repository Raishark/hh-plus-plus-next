const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const {setTimeout: wait} = require('node:timers/promises')
const test = require('node:test')
const {NOW, createPage, runUserscript, root} = require('./helpers')

const ready = (window) => new Promise(resolve => window.$(resolve)).then(() => wait(20))

test('the release starts with a metadata block that cannot be replaced by the original script', () => {
    const script = fs.readFileSync(path.join(root, 'dist/hh-plus-plus-next.user.js'), 'utf8')
    const meta = script.slice(0, script.indexOf('// ==/UserScript=='))
    assert.ok(meta.startsWith('// ==UserScript=='))
    assert.match(meta, new RegExp(`@version +${require('../package.json').version.replaceAll('.', '\\.')}`))
    assert.doesNotMatch(meta, /\{\{|updateURL|downloadURL/)
})

test('every module is registered, configurable and the config pane opens', async t => {
    const {window} = runUserscript()
    t.after(() => window.close())
    await ready(window)

    window.$('.hh-plus-plus-config-button').trigger('click')
    // 86 settings from HH++ 1.41.7 on Hentai Heroes + 2 from the dashboard; update it when adding settings
    assert.equal(window.$('.hh-plus-plus-config-panel input[type=checkbox]').length, 88)

    const visible = () => window.$('.config-setting').filter((i, setting) => !setting.hidden).length
    const total = visible()
    const search = text => window.$('.config-search').val(text).trigger('input')
    search('VILLAIN')
    assert.ok(visible() > 0 && visible() < total)
    search('no such setting')
    assert.equal(visible(), 0)
    assert.match(window.$('.no-results').text(), /No settings/)
    window.$('.config-tab[rel=st]').trigger('click')
    assert.equal(visible(), total)
    assert.ok(window.$('.group-panel[rel=st]').hasClass('shown'))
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
    assert.match($panel.text(), /Ready now.*Places of Power✓/)
    assert.match($panel.text(), /In progress.*Great Pachinko\d+s/)
    assert.equal(JSON.parse(window.localStorage.HHPlusPlusDashboard).open, true)

    window.$('.hh-plus-plus-config-button').trigger('click')
    window.$('input[name=core_dashboard]').prop('checked', false).trigger('change')
    assert.equal(window.$('.script-dashboard').length, 0)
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
    assert.match(text(), /<b>Rival<\/b>98% win · 3 left24\.1 pts/)
    assert.equal(JSON.parse(window.localStorage.HHPlusPlusLeagueHistory).at(-1).points, 500)
    assert.equal($('.script-dashboard-chart button').length, 2)

    const cards = () => Array.from($('.script-dashboard-card h4'), ({textContent}) => textContent)
    const customise = () => $('.script-dashboard-header button').first().trigger('click')
    assert.equal(cards()[0], 'Recommended')
    customise()
    $('[data-card=ready] button').first().trigger('click')
    $('[data-card=stats] input').prop('checked', false)[0].dispatchEvent(new window.Event('change'))
    customise()
    assert.deepEqual(cards(), ['Ready now', 'Recommended', 'In progress', 'Ending'])

    window.document.elementsFromPoint = () => [] // not in jsdom
    $('.script-dashboard-footer button').last().trigger('click')
    const diagnostic = $('.script-dashboard-panel textarea').val()
    assert.equal(JSON.parse(diagnostic).leagueTips.length, 1)
    assert.doesNotMatch(diagnostic, /Rival|22/)
    customise()
    assert.equal(cards().length, 4)
})

test('season recommendations appear only on the season arena', async t => {
    for (const [page, expected] of [['/season-arena.html', true], ['/home.html', false]]) {
        const {window} = runUserscript({page, storage: {HHPlusPlusDashboard: {open: true}}})
        t.after(() => window.close())
        window.opponents = [{player: {nickname: 'Rival'}, expected: 12.34, sim: {win: 0.8}}]
        await ready(window)
        window.$(window.document).trigger('season:sim-done')
        assert.equal(/Rival80% win12\.3 mojo/.test(window.$('.script-dashboard-panel').text()), expected)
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
