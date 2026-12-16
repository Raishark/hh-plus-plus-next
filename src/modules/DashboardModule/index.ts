import { lsKeys } from '../../common/Constants'
import { buildDiagnostic, reportError } from '../../common/diagnostics'
import Helpers from '../../common/Helpers'
import VILLAINS from '../../data/Villains'
import I18n from '../../i18n'
import CoreModule from '../CoreModule'
import { checkAlerts, collectEntries, isReady, type DashboardEntry, type EnergyState, type PendingAlerts } from './entries'
import { rankOpponents, rankSeasonOpponents, rankVillains, recordDay, type HistoryDay, type KnownGirl, type OpponentTip, type Villain, type VillainTip } from './recommendations'

import styles from './styles.lazy.scss'

const MODULE_KEY = 'dashboard'
const REFRESH_SECONDS = 15
const CARDS = ['recommended', 'ready', 'waiting', 'ending', 'stats']
const MAX_TIPS = 5

interface DashboardState {
    open?: boolean
    /** ids of entries and `card_<id>` of cards */
    hidden?: string[]
    order?: string[]
    pending?: PendingAlerts
}

interface StoredTips {
    updatedAt: number
    endsAt: number
    tips: OpponentTip[]
}

const label = (key: string, data?: Record<string, unknown>): string => I18n.getModuleLabel(MODULE_KEY, key, data)

const loadState = (): DashboardState => Helpers.lsGet(lsKeys.DASHBOARD) ?? {}
const updateState = (changes: DashboardState) => Helpers.lsSet(lsKeys.DASHBOARD, {...loadState(), ...changes})
const getCardOrder = () => {
    const order = (loadState().order ?? []).filter(id => CARDS.includes(id))
    return [...order, ...CARDS.filter(id => !order.includes(id))]
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') => {
    const element = document.createElement(tag)
    element.className = className
    element.textContent = text
    return element
}

const buildButton = (className: string, text: string, onClick: () => void) => {
    const button = el('button', className, text)
    button.type = 'button'
    button.addEventListener('click', onClick)
    return button
}

const buildLink = (text: string, href?: string) => {
    if (!href) {return el('span', '', text)}
    const link = el('a', '', text)
    link.href = Helpers.getHref(href)
    return link
}

const buildRow = (name: HTMLElement, value: HTMLElement | string, detail = '') => {
    const row = el('li')
    const main = el('div')
    main.append(name)
    if (detail) {
        main.append(el('small', '', detail))
    }
    row.append(main, typeof value === 'string' ? el('span', 'script-dashboard-value', value) : value)
    return row
}

const buildList = (rows: HTMLElement[]) => {
    const list = el('ul')
    list.append(...rows)
    return list
}

const formatTime = (timestamp: number) =>
    new Date(timestamp * 1000).toLocaleString(I18n.getLang(), {weekday: 'short', hour: '2-digit', minute: '2-digit'})

const getEnergies = (): EnergyState[] => {
    const {Hero} = window.shared ?? window
    return Object.keys(Hero?.energies ?? {}).flatMap(type => {
        try {
            return [{type, fullIn: Helpers.getEnergyFullIn(type)}]
        } catch {
            return [] // no running timer for this energy on this page
        }
    })
}

class DashboardModule extends CoreModule {
    private clockOffset = 0
    private notifications = true
    private timer?: number
    private entries: DashboardEntry[] = []
    private villainTips?: VillainTip[]
    private view: 'cards' | 'editor' | 'diagnostic' = 'cards'
    private signature = ''
    private timeElements = new Map<string, HTMLElement>()
    private root?: HTMLElement
    private button?: HTMLButtonElement
    private editButton?: HTMLButtonElement
    private panel?: HTMLElement
    private content?: HTMLElement
    private toasts?: HTMLElement

    constructor () {
        super({
            baseKey: MODULE_KEY,
            label: I18n.getModuleLabel('config', MODULE_KEY),
            default: true,
            subSettings: [
                {
                    key: 'notifications',
                    label: I18n.getModuleLabel('config', `${MODULE_KEY}_notifications`),
                    default: true
                }
            ]
        })
    }

    shouldRun () {
        return !Helpers.isCurrentPage('messenger')
    }

    run ({notifications}: {notifications: boolean}) {
        if (this.hasRun || !this.shouldRun()) {return}

        this.notifications = notifications
        styles.use()

        Helpers.defer(() => {
            this.clockOffset = window.server_now_ts - Date.now() / 1000
            this.build()
            this.refresh()
            this.updateVillainTips()

            window.$(document)
                .on('league:sim-done.dashboard', () => this.collectLeague())
                .on('season:sim-done.dashboard', () => this.refresh())
                .on('girl-dictionary:updated.dashboard', () => this.updateVillainTips())

            let ticks = 0
            this.timer = window.setInterval(() => {
                if (++ticks % REFRESH_SECONDS === 0) {
                    this.refresh()
                } else {
                    this.updateTimes()
                }
            }, 1000)
        })

        this.hasRun = true
    }

    tearDown () {
        if (!this.hasRun) {return}
        window.clearInterval(this.timer)
        window.$(document).off('.dashboard')
        this.root?.remove()
        styles.unuse()
        this.hasRun = false
    }

    updateSubSetting (key: string, value: boolean) {
        if (key === 'notifications') {
            this.notifications = value
        }
    }

    private now () {
        return Math.floor(Date.now() / 1000 + this.clockOffset)
    }

    private collectLeague () {
        try {
            const {opponents_list = [], season_end_at} = window
            const now = this.now()
            const endsAt = window.server_now_ts + Number(season_end_at)
            const tips = rankOpponents(opponents_list, now, endsAt).slice(0, MAX_TIPS)
            Helpers.lsSet(lsKeys.LEAGUE_TIPS, {updatedAt: now, endsAt, tips} satisfies StoredTips)

            const self = opponents_list.find(({match_history}) => !Array.isArray(Object.values(match_history)[0]))
            if (self?.player_league_points !== undefined) {
                const day = new Date(now * 1000).toLocaleDateString('sv') // yyyy-mm-dd in local time
                Helpers.lsSet(lsKeys.LEAGUE_HISTORY, recordDay(Helpers.lsGet(lsKeys.LEAGUE_HISTORY) ?? [], day, Number(self.player_league_points)))
            }
            this.refresh()
        } catch (e) {
            reportError('league recommendations', e)
        }
    }

    private async updateVillainTips () {
        try {
            const girls: Map<string, KnownGirl> = await Helpers.getGirlDictionary()
            const now = this.now()
            const adventures = Helpers.lsGet(lsKeys.QUEST_STATUS)?.adventures
            const raids: {type: string, subtype: unknown, id_girl: unknown, start: number, end: number}[] = Helpers.lsGet(lsKeys.RAIDS) ?? []
            const limited = [
                ...(Helpers.lsGet(lsKeys.EVENT_VILLAINS) ?? []),
                ...(Helpers.lsGet(lsKeys.MYTHIC_EVENT_VILLAINS) ?? []),
                ...raids.filter(({type, start, end}) => type === 'troll' && start <= now && end > now)
                    .map(({subtype, id_girl}) => ({troll: `${subtype}`, id: `${id_girl}`}))
            ]
            const villains = (VILLAINS as Record<string, Villain[]>)[Helpers.getGameKey() ?? ''] ?? []
            // without the harem everything would look as missing
            this.villainTips = girls.size
                ? rankVillains(villains, adventure => adventures?.[adventure]?.questing?.id_world ?? 2, limited, girls).slice(0, 3)
                : undefined
            this.refresh()
        } catch (e) {
            reportError('villain recommendations', e)
        }
    }

    private build () {
        this.root = el('div', 'script-dashboard')
        this.toasts = el('div', 'script-dashboard-toasts')
        this.toasts.setAttribute('role', 'status')

        // only divs: the game positions <section>, which took the panel off the screen
        this.panel = el('div', 'script-dashboard-panel')
        this.panel.setAttribute('role', 'region')
        this.panel.id = 'script-dashboard-panel'
        this.panel.setAttribute('aria-label', label('title'))

        const header = el('div', 'script-dashboard-header')
        this.editButton = buildButton('', label('customise'), () => {
            this.view = this.view === 'cards' ? 'editor' : 'cards'
            this.renderNow()
        })
        const close = buildButton('', '×', () => this.setOpen(false))
        close.setAttribute('aria-label', label('close'))
        header.append(el('h3', '', label('title')), this.editButton, close)

        this.content = el('div')
        const footer = el('div', 'script-dashboard-footer')
        if ('Notification' in window && Notification.permission === 'default') {
            const allow = buildButton('', label('allowNotifications'), async () => {
                if (await Notification.requestPermission() !== 'default') {
                    allow.remove()
                }
            })
            footer.append(allow)
        }
        footer.append(buildButton('', label('diagnostic'), () => this.showDiagnostic()))
        this.panel.append(header, this.content, footer)

        this.button = buildButton('script-dashboard-toggle', '⏱', () => this.setOpen(!!this.panel!.hidden))
        this.button.setAttribute('aria-controls', this.panel.id)

        this.root.append(this.toasts, this.panel, this.button)
        document.body.append(this.root)

        this.signature = ''
        this.view = 'cards'
        this.setOpen(!!loadState().open)
    }

    private setOpen (open: boolean) {
        this.panel!.hidden = !open
        this.button!.setAttribute('aria-expanded', `${open}`)
        updateState({open})
        this.updateTimes()
    }

    private renderNow () {
        this.signature = ''
        this.refresh()
    }

    private refresh () {
        const now = this.now()
        const {hidden = [], pending = {}} = loadState()
        this.entries = collectEntries(Helpers.lsGet, getEnergies(), now)

        const visible = this.entries.filter(({id}) => !hidden.includes(id))
        const alerts = checkAlerts(visible, pending, now)
        updateState({pending: alerts.pending})
        if (this.notifications) {
            alerts.due.forEach(entry => this.notify(entry))
        }

        const readyCount = visible.filter(entry => isReady(entry, now)).length
        this.button!.textContent = readyCount ? `⏱ ${readyCount}` : '⏱'
        this.button!.setAttribute('aria-label', `${label('title')}: ${label('readyCount', {count: readyCount})}`)

        // rebuild only when the layout changes, so that focus and clicks aren't lost
        const signature = JSON.stringify([
            this.entries.map(entry => [entry.id, isReady(entry, now)]), this.getStats(), this.getLeagueTips(now), this.getSeasonTips(), this.villainTips
        ])
        if (this.view !== 'diagnostic' && signature !== this.signature) {
            this.signature = signature
            this.timeElements.clear()
            this.editButton!.textContent = label(this.view === 'editor' ? 'done' : 'customise')
            this.content!.replaceChildren(this.view === 'editor' ? this.buildEditor(hidden) : this.buildCards(visible, hidden, now))
        }
        this.updateTimes()
    }

    private buildCards (visible: DashboardEntry[], hidden: string[], now: number) {
        const entryRows = (entries: DashboardEntry[]) => entries.map(({id, href}) => {
            const time = el('span', 'script-dashboard-value')
            this.timeElements.set(id, time)
            return buildRow(buildLink(label(id), href), time)
        })
        const listOrEmpty = (rows: HTMLElement[]) => rows.length ? [buildList(rows)] : [el('p', '', label('empty'))]

        const contents: Record<string, () => HTMLElement[]> = {
            recommended: () => this.buildRecommendations(now),
            ready: () => listOrEmpty(entryRows(visible.filter(entry => isReady(entry, now)))),
            waiting: () => listOrEmpty(entryRows(visible.filter(entry => entry.kind === 'ready' && !isReady(entry, now)))),
            ending: () => listOrEmpty(entryRows(visible.filter(({kind}) => kind === 'deadline'))),
            stats: () => this.buildStats()
        }

        const grid = el('div', 'script-dashboard-cards')
        getCardOrder().filter(id => !hidden.includes(`card_${id}`)).forEach(id => {
            const card = el('div', `script-dashboard-card ${id}`)
            card.append(el('h4', '', label(id)), ...contents[id]!())
            grid.append(card)
        })
        return grid
    }

    private getLeagueTips (now: number): StoredTips | undefined {
        const stored: StoredTips | null = Helpers.lsGet(lsKeys.LEAGUE_TIPS)
        return stored && stored.endsAt > now ? stored : undefined
    }

    // not stored: the opponents change after each fight
    private getSeasonTips () {
        return Helpers.isCurrentPage('season-arena') ? rankSeasonOpponents(Object.values(window.opponents ?? {})) : []
    }

    private buildRecommendations (now: number) {
        const elements: HTMLElement[] = []
        const season = this.getSeasonTips()
        if (season.length) {
            elements.push(el('h5', '', label('seasonTips')), buildList(season.map(({name, expected, win}) => buildRow(
                el('span', '', name),
                label('expectedMojo', {points: I18n.nRounding(expected, 1, 0)}),
                label('winChance', {chance: I18n.nRounding(100 * win, 0, -1)})
            ))))
        }

        const league = this.getLeagueTips(now)
        elements.push(el('h5', '', label('leagueTips')))

        if (league?.tips.length) {
            elements.push(buildList(league.tips.map(({id, name, expected, win, remaining, waitUntil}) => buildRow(
                buildLink(name, `/leagues-pre-battle.html?id_opponent=${id}`),
                label('expectedPoints', {points: I18n.nRounding(expected, 1, 0)}),
                [
                    label('winChance', {chance: I18n.nRounding(100 * win, 0, -1)}),
                    label('fightsLeft', {count: remaining}),
                    waitUntil && waitUntil > now ? label('waitUntil', {time: formatTime(waitUntil)}) : ''
                ].filter(Boolean).join(' · ')
            ))), el('small', '', label('updatedAt', {time: formatTime(league.updatedAt)})))
        } else {
            const hint = el('p')
            hint.append(buildLink(label(league ? 'leagueDone' : 'visitLeague'), '/leagues.html'))
            elements.push(hint)
        }

        elements.push(el('h5', '', label('villainTips')))
        if (this.villainTips?.length) {
            elements.push(buildList(this.villainTips.map(({id, key, world, limited, missing}) => buildRow(
                buildLink(key ? I18n.getModuleLabel('villain', key) : I18n.getModuleLabel('villain', 'fallback', {world}), `/troll-pre-battle.html?id_opponent=${id}`),
                `${missing[0]!.shards}/100`,
                [missing[0]!.name ?? '', limited ? label('limited') : '', label('missingCount', {count: missing.length})].filter(Boolean).join(' · ')
            ))))
        } else {
            const hint = el('p')
            hint.append(this.villainTips ? label('villainsDone') : buildLink(label('visitHarem'), '/characters.html'))
            elements.push(hint)
        }

        const raids: {end: number}[] = Helpers.lsGet(lsKeys.RAIDS) ?? []
        if (!raids.some(({end}) => end > now)) {
            const hint = el('p')
            hint.append(buildLink(label('visitRaids'), '/love-raids.html'))
            elements.push(hint)
        }
        return elements
    }

    private updateTimes () {
        if (this.panel!.hidden) {return}
        const now = this.now()
        const {format_time_short} = window.shared ? window.shared.timer : window as unknown as GameTimer
        this.entries.forEach(entry => {
            const element = this.timeElements.get(entry.id)
            if (element) {
                element.textContent = entry.endsAt > now ? format_time_short(entry.endsAt - now) : '✓'
            }
        })
    }

    private getStats (): [string, string][] {
        const stats: [string, string][] = []
        const league = Helpers.lsGet(lsKeys.LEAGUE_SCORE)
        if (league?.points) {
            stats.push(['leaguePoints', I18n.nThousand(league.points)], ['leagueAverage', I18n.nThousand(league.avg)])
        }
        const season = Helpers.lsGet(lsKeys.SEASON_STATS)
        if (season?.fights) {
            stats.push(
                ['seasonWinRate', `${I18n.nRounding(100 * season.victories / season.fights, 1, 0)}% (${season.victories}/${season.fights})`],
                ['seasonMojo', I18n.nThousand(season.won_mojo - season.lost_mojo)]
            )
        }
        return stats
    }

    private buildStats () {
        const stats = this.getStats()
        const history: HistoryDay[] = Helpers.lsGet(lsKeys.LEAGUE_HISTORY) ?? []
        if (!stats.length && !history.length) {return [el('p', '', label('empty'))]}
        return [
            buildList(stats.map(([key, value]) => buildRow(el('span', '', label(key)), value))),
            // a single bar says nothing that isn't in the list
            ...(history.length > 1 ? this.buildChart(history) : [])
        ]
    }

    private buildChart (history: HistoryDay[]) {
        const max = Math.max(1, ...history.map(({points}) => points))
        const formatDay = (day: string) => new Date(`${day}T12:00`).toLocaleDateString(I18n.getLang(), {day: 'numeric', month: 'short'})
        const describe = ({day, points}: HistoryDay) => `${formatDay(day)}: ${I18n.nThousand(points)}`

        const last = history[history.length - 1]!
        const readout = el('small', '', describe(last))
        const chart = el('div', 'script-dashboard-chart')
        history.forEach(entry => {
            // buttons, so that the values can also be read with the keyboard or by touch
            const bar = buildButton('', '', () => {readout.textContent = describe(entry)})
            bar.setAttribute('aria-label', describe(entry))
            bar.addEventListener('mouseenter', () => {readout.textContent = describe(entry)})
            bar.addEventListener('focus', () => {readout.textContent = describe(entry)})
            const fill = el('span')
            fill.style.height = `${100 * entry.points / max}%`
            bar.append(fill)
            chart.append(bar)
        })
        chart.addEventListener('mouseleave', () => {readout.textContent = describe(last)})
        return [el('h5', '', label('leagueHistory')), chart, readout]
    }

    private buildEditor (hidden: string[]) {
        const editor = el('div', 'script-dashboard-editor')

        const buildToggle = (id: string, text: string) => {
            const checkbox = el('input')
            checkbox.type = 'checkbox'
            checkbox.checked = !hidden.includes(id)
            checkbox.addEventListener('change', () => {
                const others = (loadState().hidden ?? []).filter(hiddenId => hiddenId !== id)
                updateState({hidden: checkbox.checked ? others : [...others, id]})
                this.refresh()
            })
            const row = el('label')
            row.append(checkbox, ` ${text}`)
            return row
        }

        const order = getCardOrder()
        const move = (index: number, by: number) => {
            const [id] = order.splice(index, 1)
            order.splice(index + by, 0, id!)
            updateState({order})
            this.renderNow()
            // the list was rebuilt, keep the keyboard on the card that moved
            this.content!.querySelector<HTMLElement>(`[data-card="${id}"] button:enabled`)?.focus()
        }
        const cards = order.map((id, index) => {
            const controls = el('span')
            ;[{by: -1, icon: '↑', key: 'moveUp'}, {by: 1, icon: '↓', key: 'moveDown'}].forEach(({by, icon, key}) => {
                const button = buildButton('', icon, () => move(index, by))
                button.disabled = index + by < 0 || index + by >= order.length
                button.setAttribute('aria-label', `${label(key)}: ${label(id)}`)
                controls.append(button)
            })
            const row = buildRow(buildToggle(`card_${id}`, label(id)), controls)
            row.dataset.card = id
            return row
        })

        const timers = el('div', 'script-dashboard-toggles')
        timers.append(...this.entries.map(({id}) => buildToggle(id, label(id))))
        editor.append(el('h4', '', label('cards')), buildList(cards), el('h4', '', label('timers')), timers)
        return editor
    }

    private showDiagnostic () {
        const {opponents_list, opponents} = window
        const rect = this.button!.getBoundingClientRect()
        const covered = document.elementsFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
            .filter(element => !this.root!.contains(element)).slice(0, 3)
            .map(element => `${element.tagName}.${element.className}`)
        const text = el('textarea')
        text.readOnly = true
        text.rows = 12
        text.setAttribute('aria-label', label('diagnostic'))
        text.value = buildDiagnostic({
            game: Helpers.getGameKey(),
            energies: getEnergies().map(({type, fullIn}) => `${type}:${fullIn}`),
            entries: this.entries.map(({id}) => id),
            league: opponents_list && {
                opponents: opponents_list.length,
                simulated: opponents_list.filter(({sim}) => sim).length,
                fields: Object.keys(opponents_list[0] ?? {})
            },
            seasonOpponents: opponents && Object.keys(opponents).length,
            leagueTips: this.getLeagueTips(this.now())?.tips.map(({expected, win, remaining, waitUntil}) => [expected, win, remaining, !!waitUntil]),
            seasonTips: this.getSeasonTips().map(({expected, win}) => [expected, win]),
            villainTips: this.villainTips?.map(({id, limited, missing}) => [id, limited, missing.length]),
            notifications: 'Notification' in window ? Notification.permission : 'unsupported',
            buttonCovers: covered
        })

        const copy = buildButton('', label('copy'), () => {
            // navigator.clipboard isn't available inside of Nutaku's frame
            text.select()
            copy.textContent = label(document.execCommand('copy') ? 'copied' : 'copyManually')
        })
        const box = el('div', 'script-dashboard-diagnostic')
        box.append(el('p', '', label('diagnosticInfo')), text, copy)
        this.view = 'diagnostic'
        this.content!.replaceChildren(box)
        this.editButton!.textContent = label('done')
    }

    private notify ({id, kind, href}: DashboardEntry) {
        const text = label(kind === 'ready' ? 'alertReady' : 'alertEnding', {name: label(id)})

        if ('Notification' in window && Notification.permission === 'granted' && !document.hasFocus()) {
            try {
                // the tag collapses the same alert coming from several tabs
                const notification = new Notification('HH++ Next', {body: text, tag: `hh-plus-plus-${id}`})
                notification.onclick = () => window.focus()
                return
            } catch {
                // not supported on this platform, show it on the page instead
            }
        }

        const toast = el('div', 'script-dashboard-toast')
        const close = buildButton('', '×', () => toast.remove())
        close.setAttribute('aria-label', label('close'))
        toast.append(buildLink(text, href), close)
        this.toasts!.append(toast)
    }
}

export default DashboardModule
