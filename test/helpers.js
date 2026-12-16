const fs = require('fs')
const path = require('path')
const esbuild = require('esbuild')
const {JSDOM, VirtualConsole} = require('jsdom')

const root = path.resolve(__dirname, '..')
const jquery = fs.readFileSync(require.resolve('jquery/dist/jquery.js'), 'utf8')

const NOW = 1_700_000_000

/** A page with the minimum the game provides. Nothing is ever requested from the game's servers. */
const createPage = ({page = '/home.html', storage = {}} = {}) => {
    const errors = []
    const virtualConsole = new VirtualConsole()
    virtualConsole.on('error', (...args) => errors.push(args))
    virtualConsole.on('jsdomError', error => errors.push([error]))

    const {window} = new JSDOM(`<!DOCTYPE html><html lang="en"><body><div id="contains_all">
        <header><div class="currency"></div></header><nav></nav>
        <div class="hh_logo" title="Game"><img src="logo.png"></div>
        <span hero="xp"></span><span hero="soft_currency"></span>
    </div></body></html>`, {url: `https://www.hentaiheroes.com${page}`, runScripts: 'outside-only', virtualConsole})

    const energy = (amount) => ({amount, max_amount: 20, max_regen_amount: 20, seconds_per_point: 60, next_refresh_ts: 30})
    const words = new Proxy({}, {get: (_, key) => String(key)})
    const shared = {
        Hero: {
            infos: {level: 100, questing: {id_world: 5, id_quest: 500, current_url: '/quest/500'}, Xp: {level: 100, left: 1, cur: 1, max: 2}},
            currencies: {soft_currency: 1000},
            energies: {quest: energy(20), fight: energy(10)},
            c: {fight: {getTotalRemainingTime: () => 600}},
            update: () => {}
        },
        timer: {format_time_short: seconds => `${seconds}s`},
        general: {is_mobile_size: () => false},
        animations: {glitter_me: () => {}}
    }
    Object.assign(window, {
        shared,
        GT: {design: words, colors: {}, zodiac: {}, figures: []},
        server_now_ts: NOW,
        HH_MAX_LEVEL: 500,
        notificationData: {},
        waifu: {id_girl: 1, display: '1'},
        GM_info: {script: {name: 'HH++ Next', author: 'test', version: '0'}}
    })
    Object.entries(storage).forEach(([key, value]) => window.localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value)))
    window.eval(jquery)

    return {window, errors}
}

const runUserscript = (options = {}) => {
    const page = createPage(options)
    page.window.eval(fs.readFileSync(options.script || path.join(root, 'dist/hh-plus-plus-next.dev.user.js'), 'utf8'))
    return page
}

/** Bundles source modules and evaluates them in a page */
const loadSource = (source, page = createPage()) => {
    const {outputFiles: [{text}]} = esbuild.buildSync({
        stdin: {contents: source, resolveDir: path.join(root, 'src')},
        bundle: true,
        write: false,
        format: 'iife',
        loader: {'.scss': 'empty', '.svg': 'dataurl'},
        logLevel: 'error',
        globalName: 'testExports'
    })
    page.window.HHPlusPlus = {}
    page.window.eval(`${text};window.testExports = testExports`)
    return {...page, exports: page.window.testExports}
}

module.exports = {NOW, createPage, runUserscript, loadSource, root}
