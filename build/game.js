// Development tool: opens the game in Brave, with a profile of its own and a debugging port on this computer only,
// loads the latest dev build into it on every page load (no Tampermonkey needed) and reads the page from here.
//   npm run game -- open [url]       starts Brave (or opens the url in it) and keeps loading the script, until it's stopped
//   npm run game -- eval "<expr>"  evaluates an expression in the game frame and prints the result (or eval @file.js)
//   npm run game -- shot <file>    saves a screenshot of the tab with the game
//   npm run game -- size 1024x700  resizes the Brave window
// Only reads: nothing here clicks, fights or sends anything to the game.
const fs = require('fs')
const os = require('os')
const path = require('path')
const {spawn} = require('child_process')

const PORT = Number(process.env.HH_DEBUG_PORT || 9222)
const PROFILE = path.join(os.homedir(), '.hh-plus-plus-browser')
const BRAVE = process.env.HH_BROWSER || 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe'
const SCRIPT = path.join(__dirname, '..', 'dist', 'hh-plus-plus-next.dev.user.js')
const START_URL = 'https://www.nutaku.net/games/harem-heroes/play/'

const metadata = () => {
    const header = fs.readFileSync(SCRIPT, 'utf8').split('// ==/UserScript==')[0]
    const values = key => [...header.matchAll(new RegExp(`^// @${key}\\s+(.+)$`, 'gm'))].map(match => match[1].trim())
    // only the hosts of the @match, so that a test page can be added with HH_MATCH
    const hosts = [...values('match'), ...(process.env.HH_MATCH ? [process.env.HH_MATCH] : [])]
        .map(match => match.replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/[.]/g, '\\.').replace('*\\.', '([^/]+\\.)?'))
    return {name: values('name')[0], version: values('version')[0], author: values('author')[0], match: `^https?://(${hosts.join('|')})(:\\d+)?/`}
}

/** What Tampermonkey does with @run-at document-body and @grant none */
const buildInjection = () => {
    const {name, version, author, match} = metadata()
    return `(() => {
    if (!new RegExp(${JSON.stringify(match)}).test(location.href)) {return}
    window.GM_info = {script: ${JSON.stringify({name, version, author})}}
    const run = () => {
${fs.readFileSync(SCRIPT, 'utf8')}
    }
    if (document.body) {run(); return}
    new MutationObserver((changes, observer) => {
        if (document.body) {observer.disconnect(); run()}
    }).observe(document, {childList: true, subtree: true})
})()`
}

const json = async url => (await fetch(`http://127.0.0.1:${PORT}${url}`)).json()

/** A connection to the browser, or to one of its targets */
const connect = url => new Promise((resolve, reject) => {
    const socket = new WebSocket(url)
    const pending = new Map()
    const listeners = []
    let id = 0
    socket.addEventListener('message', ({data}) => {
        const message = JSON.parse(data)
        if (message.id && pending.has(message.id)) {
            const {ok, fail} = pending.get(message.id)
            pending.delete(message.id)
            message.error ? fail(new Error(message.error.message)) : ok(message.result)
        } else {
            listeners.forEach(listener => listener(message))
        }
    })
    socket.addEventListener('error', () => reject(new Error(`no connection to ${url}`)))
    socket.addEventListener('open', () => resolve({
        send: (method, params = {}, sessionId) => new Promise((ok, fail) => {
            pending.set(++id, {ok, fail})
            socket.send(JSON.stringify({id, method, params, sessionId}))
        }),
        on: listener => listeners.push(listener),
        close: () => socket.close()
    }))
})

const isRunning = () => json('/json/version').then(() => true, () => false)

const open = async url => {
    if (!await isRunning()) {
        spawn(BRAVE, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, '--no-first-run', '--no-default-browser-check', url], {detached: true, stdio: 'ignore'}).unref()
        for (let i = 0; i < 50 && !await isRunning(); i++) {
            await new Promise(resolve => setTimeout(resolve, 200))
        }
    } else {
        await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURI(url)}`, {method: 'PUT'})
    }
    const browser = await connect((await json('/json/version')).webSocketDebuggerUrl)
    const injected = new Map() // session -> id of the injected script
    const autoAttach = {autoAttach: true, waitForDebuggerOnStart: true, flatten: true}

    const inject = async sessionId => {
        const previous = injected.get(sessionId)
        if (previous) {
            await browser.send('Page.removeScriptToEvaluateOnNewDocument', {identifier: previous}, sessionId).catch(() => {})
        } else {
            // without it the script is accepted but never run
            await browser.send('Page.enable', {}, sessionId)
        }
        const {identifier} = await browser.send('Page.addScriptToEvaluateOnNewDocument', {source: buildInjection()}, sessionId)
        injected.set(sessionId, identifier)
    }

    browser.on(async ({method, params}) => {
        if (method === 'Target.attachedToTarget') {
            const {sessionId, targetInfo: {type, url}} = params
            try {
                if (['page', 'iframe'].includes(type)) {
                    // the game is in a frame of another site, which is a target of its own
                    await browser.send('Target.setAutoAttach', autoAttach, sessionId)
                    await inject(sessionId)
                    console.log(`ready: ${type} ${url || '(new)'}`)
                }
            } catch (e) {
                console.log(`skipped ${type}: ${e.message}`)
            }
            await browser.send('Runtime.runIfWaitingForDebugger', {}, sessionId).catch(() => {})
        } else if (method === 'Target.detachedFromTarget') {
            injected.delete(params.sessionId)
        }
    })
    await browser.send('Target.setAutoAttach', autoAttach)

    // a new build is used from the next page load
    let timer
    fs.watch(SCRIPT, () => {
        clearTimeout(timer)
        timer = setTimeout(async () => {
            for (const sessionId of injected.keys()) {
                await inject(sessionId).catch(() => injected.delete(sessionId))
            }
            console.log(`new build loaded: ${metadata().version}`)
        }, 500)
    })
    console.log(`Brave is open with the profile ${PROFILE}. Pages that were already open get the script when they're reloaded.`)
}

/** The frame (or tab) with the game */
const findGame = async () => {
    const {match} = metadata()
    const targets = await json('/json/list')
    const game = targets.find(({type, url}) => type === 'iframe' && new RegExp(match).test(url))
        ?? targets.find(({url}) => new RegExp(match).test(url))
    if (!game) {
        throw new Error(`the game isn't open. Open: ${targets.filter(({type}) => type === 'page').map(({url}) => url).join(', ') || 'nothing'}`)
    }
    return game
}

const evaluate = async expression => {
    const target = await connect((await findGame()).webSocketDebuggerUrl)
    const {result, exceptionDetails} = await target.send('Runtime.evaluate', {expression, returnByValue: true, awaitPromise: true})
    target.close()
    if (exceptionDetails) {throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)}
    return result.value
}

const screenshot = async file => {
    const targets = await json('/json/list')
    // also before the game is open, for example to see the login
    const game = await findGame().catch(() => targets.find(({type}) => type === 'page'))
    // a frame can't be captured on its own: the tab that has it, Nutaku has a frame between them
    let tab = game
    while (tab && tab.type !== 'page') {
        tab = targets.find(({id}) => id === tab.parentId)
    }
    tab ??= targets.find(({type}) => type === 'page')
    const target = await connect(tab.webSocketDebuggerUrl)
    // the game is at the top of Nutaku's page, which may have been scrolled
    await target.send('Runtime.evaluate', {expression: 'scrollTo(0, 0)'})
    // the game frame is painted again after the scroll, a capture right away can come out blank
    await new Promise(resolve => setTimeout(resolve, 800))
    // a frame that has just loaded can still be blank: a second capture later, the one with more detail (bigger) wins
    const first = (await target.send('Page.captureScreenshot', {format: 'png'})).data
    await new Promise(resolve => setTimeout(resolve, 1500))
    const second = (await target.send('Page.captureScreenshot', {format: 'png'})).data
    const data = second.length >= first.length ? second : first
    target.close()
    fs.writeFileSync(file, Buffer.from(data, 'base64'))
    return file
}

/** Resizes the Brave window, to see the pages at other sizes */
const resize = async size => {
    const [width, height] = size.split('x').map(Number)
    if (!width || !height) {throw new Error('size: WIDTHxHEIGHT, for example 1024x700')}
    const tab = (await json('/json/list')).find(({type}) => type === 'page')
    const browser = await connect((await json('/json/version')).webSocketDebuggerUrl)
    const {windowId} = await browser.send('Browser.getWindowForTarget', {targetId: tab.id})
    await browser.send('Browser.setWindowBounds', {windowId, bounds: {windowState: 'normal'}})
    await browser.send('Browser.setWindowBounds', {windowId, bounds: {width, height}})
    browser.close()
    return `${width}x${height}`
}

/** Reloads the game and lists the errors of the console and the uncaught ones while it loads, without the links' query (it has the session) */
const errors = async seconds => {
    const target = await connect((await findGame()).webSocketDebuggerUrl)
    const found = []
    const clean = text => String(text).replace(/\?[^\s"')]*/g, '?…').split('\n').slice(0, 3).join(' | ')
    target.on(({method, params}) => {
        if (method === 'Runtime.exceptionThrown') {
            found.push(`uncaught: ${clean(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text)}`)
        } else if (method === 'Runtime.consoleAPICalled' && ['error', 'assert'].includes(params.type)) {
            found.push(`console: ${clean(params.args.map(({value, description}) => value ?? description).join(' '))}`)
        }
    })
    await target.send('Runtime.enable')
    await target.send('Runtime.evaluate', {expression: 'setTimeout(() => location.reload(), 50)'})
    await new Promise(resolve => setTimeout(resolve, (Number(seconds) || 15) * 1000))
    target.close()
    return [...new Set(found)]
}

const [command, argument] = process.argv.slice(2)
const commands = {
    open: () => open(argument || START_URL),
    // "@file.js" evaluates the contents of a file, for expressions too long for the command line
    eval: async () => console.log(JSON.stringify(await evaluate(argument.startsWith('@') ? fs.readFileSync(argument.slice(1), 'utf8') : argument), null, 1)),
    shot: async () => console.log(await screenshot(argument || path.join(os.tmpdir(), 'hh-plus-plus-game.png'))),
    size: async () => console.log(await resize(argument || '')),
    errors: async () => console.log(JSON.stringify(await errors(argument), null, 1))
}
if (!commands[command]) {
    console.log('Usage: node build/game.js open [url] | eval "<expression>" | shot <file> | size <width>x<height> | errors [seconds]')
    process.exitCode = 1
} else {
    commands[command]().catch(error => {
        console.error(error.message)
        process.exit(1)
    })
}
