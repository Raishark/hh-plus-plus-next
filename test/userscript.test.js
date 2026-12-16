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
    assert.equal(window.$('.hh-plus-plus-config-panel input').length, 88)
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
