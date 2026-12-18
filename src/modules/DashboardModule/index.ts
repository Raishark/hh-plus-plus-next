import { predictSeason, recordLeague, recordSeason, type AccuracyLog } from './accuracy'
import { summarize, toRows } from '../HaremListModule/rows'
import { colors, lsKeys } from '../../common/Constants'
import { buildDiagnostic, describeShape, reportError } from '../../common/diagnostics'
import Helpers from '../../common/Helpers'
import Sheet from '../../common/Sheet'
import VILLAINS from '../../data/Villains'
import I18n from '../../i18n'
import { compareTeams, type Team } from '../BattleSimulatorModule/compareTeams'
import CoreModule from '../CoreModule'
import { buildCards } from './cards'
import {
    diagnoseComparison, getAccuracyLog, getSimRivals, getAmounts, getCardOrder, getComparison, getCurrencies, getEnergies, getFocus, getLeagueTips, getRivals, getSeasonTips, getStats, getTeamStats,
    loadState, TABS, updateState, type StoredTips, type TeamComparison
} from './data'
import { incomePerHour, recordDrop, recordResources, toDrop, type SalaryGirl } from './economy'
import { buildActions, planTeam, type Action, type TeamGirl } from './strategy'
import { simState, simulateLineups, toSimTeam, type SimMode } from './simulation'
import { calibrate } from '../HaremListModule/teams'
import { buildEditor } from './editor'
import { checkAlerts, collectEntries, findMissingData, isReady, type DashboardEntry } from './entries'
import { focusAlerts, type FocusItem } from './focus'
import { countFightsLeft, rankOpponents, rankVillains, recordDay, type KnownGirl, type Villain, type VillainTip } from './recommendations'
import { buildButton, buildLink, el, entryName, label } from './ui'
import { focusText, planBudget } from './cards'

import styles from './styles.lazy.scss'

const MODULE_KEY = 'dashboard'
const REFRESH_SECONDS = 15
const MAX_TIPS = 5
const TOAST_SECONDS = 12
const DAY = 24 * 60 * 60
const CANCELLED = 'cancelled'

const CLOCK_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="13.5" r="8"/><path d="M12 9.5v4l2.6 1.8M9.5 2.5h5M12 2.5v3"/></svg>'

/** The window of HH++: its tabs, the button that opens it and the alerts */
let seasonResultsHooked = false
let dropsHooked = false

class DashboardModule extends CoreModule {
    private clockOffset = 0
    private notifications = true
    private timer?: number
    private entries: DashboardEntry[] = []
    private focus: FocusItem[] = []
    private villainTips?: VillainTip[]
    private income?: {perHour: number, girls: number}
    private lastCurrencies?: string
    private tab = 'home'
    private view: 'cards' | 'editor' | 'diagnostic' = 'cards'
    private signature = ''
    // the click that ends a drag doesn't open the window
    private dragged = false
    /** 0 to 1 while the teams are being compared */
    private progress?: number
    /** 0 to 1 while the lineups are being simulated */
    private simProgress?: number
    private simCancel = false
    private timeElements = new Map<string, HTMLElement>()
    private root?: HTMLElement
    private button?: HTMLButtonElement
    private editButton?: HTMLButtonElement
    private panel?: HTMLElement
    private summary?: HTMLElement
    private badge?: HTMLElement
    private tabs?: HTMLElement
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
            this.injectCSSVars()
            this.clockOffset = window.server_now_ts - Date.now() / 1000
            this.build()
            this.refresh()
            this.updateVillainTips()
            this.collectSeasonResults()
            this.collectDrops()
            // the plan is built from what HH++ already knows of the harem, without requests
            this.collectStarsReady()

            window.$(document)
                .on('league:sim-done.dashboard', () => this.collectLeague())
                .on('girl-dictionary:updated.dashboard', () => this.collectStarsReady())
                .on('season:sim-done.dashboard', () => {
                    this.saveAccuracy(log => predictSeason(log, Object.values(window.opponents ?? {})))
                    this.refresh()
                })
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

    private injectCSSVars () {
        const {panelBackground, panelBorderGradient, homeBorder} = (colors as Record<string, typeof colors.HH>)[Helpers.getGameKey() ?? ''] ?? colors.HH
        // the same ones that the settings use on the home screen
        Sheet.registerVar('config-panel-background', panelBackground)
        Sheet.registerVar('config-border-image-source', panelBorderGradient)
        Sheet.registerVar('config-setting-border', homeBorder)
    }

    private now () {
        return Math.floor(Date.now() / 1000 + this.clockOffset)
    }

    /** Each prediction and the result of the fight, to see how good the simulator is */
    /** The girls whose affection already pays their next star: only gold is missing (read from what HH++ knows of the harem) */
    private async collectStarsReady () {
        try {
            const next = Helpers.lsGet(lsKeys.BLESSINGS)?.next
            const rows = toRows(await Helpers.getGirlDictionary(), window.GIRL_MAX_LEVEL || 750, Helpers.lsGet(lsKeys.AWAKEN_COSTS) ?? {},
                next?.ends_at > window.server_now_ts && next.blessings?.length ? next.blessings : null)
            const ready = rows.filter(row => row.pending.includes('starReady'))
            Helpers.lsSet(lsKeys.STARS_READY, {at: window.server_now_ts, count: ready.length, gold: ready.reduce((sum, row) => sum + row.nextStarGold, 0), first: ready[0]?.id})
            // what the harem still needs, for the resource plan
            const {goldToStars, awakenGems, awakenUnknown} = summarize(rows)
            Helpers.lsSet(lsKeys.HAREM_NEEDS, {at: window.server_now_ts, gold: goldToStars, gems: awakenGems, gemsUnknown: awakenUnknown})
            // every open upgrade, for the account plan (the `plan` card)
            Helpers.lsSet(lsKeys.STRATEGY_ACTIONS, {at: window.server_now_ts, actions: buildActions(rows),
                // every girl's strength, to measure an upgrade by what it does to a team
                girls: rows.map(({id, name, element, permanent, bless}) => ({id, name, element, permanent, bless}))})
            this.refresh()
        } catch (e) {
            reportError('stars ready', e)
        }
    }

    private saveAccuracy (update: (log: AccuracyLog) => AccuracyLog) {
        try {
            Helpers.lsSet(lsKeys.SIM_ACCURACY, update(getAccuracyLog()))
        } catch (e) {
            reportError('simulator accuracy', e)
        }
    }

    /** what your fights give, from the game's own answer to them: HH++ never fights */
    private collectDrops () {
        if (dropsHooked) {return}
        dropsHooked = true
        Helpers.onAjaxResponse(/action=do_battles_(troll|pantheon|leagues|seasons)/i, (response: {success?: boolean, rewards?: Parameters<typeof toDrop>[0]}, opt: {data: string}) => {
            if (response?.success === false) {return}
            const params = new URLSearchParams(opt.data)
            const source = (params.get('action') ?? '').replace(/^do_battles_/, '') || 'troll'
            const drop = toDrop(response?.rewards, source, params.get('id_opponent') ?? params.get('id_troll') ?? params.get('pantheon_id'), Number(params.get('number_of_battles') ?? 1), this.now())
            Helpers.lsSet(lsKeys.DROP_LOG, recordDrop(Helpers.lsGet(lsKeys.DROP_LOG) ?? [], drop))
        })
    }

    private collectSeasonResults () {
        // the game's ajax handlers can't be removed: only once, even if the module is turned off and on
        if (seasonResultsHooked) {return}
        seasonResultsHooked = true
        Helpers.onAjaxResponse(/action=do_battles_seasons/i, ({rewards}: {rewards?: {data?: {rewards?: {type: string, value: string}[]}}}, opt: {data: string}) => {
            const mojo = rewards?.data?.rewards?.find(({type}) => type === 'victory_points')
            const param = (name: string) => new URLSearchParams(opt.data).get(name) ?? new URLSearchParams(location.search).get(name)
            const id = param('id_opponent')
            // x10 gives the mojo of all the fights together, which can't be split into wins and losses
            if (mojo && id && Number(param('number_of_battles') ?? 1) === 1) {
                this.saveAccuracy(log => recordSeason(log, id, Number.parseInt(mojo.value, 10), this.now()))
            }
        })
    }

    private collectLeague () {
        try {
            const {opponents_list = [], season_end_at} = window
            const now = this.now()
            const endsAt = window.server_now_ts + Number(season_end_at)
            const tips = rankOpponents(opponents_list, now, endsAt).slice(0, MAX_TIPS)
            Helpers.lsSet(lsKeys.LEAGUE_TIPS, {updatedAt: now, endsAt, tips, fightsLeft: countFightsLeft(opponents_list)} satisfies StoredTips)
            this.saveAccuracy(log => recordLeague(log, opponents_list, now))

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
            const income = incomePerHour(girls.values() as Iterable<SalaryGirl>)
            this.income = income.perHour ? income : undefined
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
            if (this.view === 'cards') {
                this.view = 'editor'
                this.renderNow()
            } else {
                this.selectTab(this.tab)
            }
        })
        const close = buildButton('script-dashboard-close', '×', () => this.setOpen(false))
        close.setAttribute('aria-label', label('close'))
        this.summary = el('small')
        const title = el('div')
        title.append(el('h3', '', label('title')), this.summary)
        header.append(title, this.editButton, close)

        this.tabs = el('div', 'script-dashboard-tabs')
        this.tabs.setAttribute('role', 'navigation')
        this.tabs.setAttribute('aria-label', label('title'))
        this.tabs.append(...Object.keys(TABS).map(tab => {
            const button = buildButton('', label(`tab_${tab}`), () => this.selectTab(tab))
            button.dataset.tab = tab
            return button
        }))

        this.content = el('div', 'script-dashboard-content')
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
        this.panel.append(header, this.tabs, this.content, footer)

        this.button = buildButton('script-dashboard-toggle', '', () => {
            if (this.dragged) {
                this.dragged = false
            } else {
                this.setOpen(!!this.panel!.hidden)
            }
        })
        this.button.title = label('dragHint')
        this.button.addEventListener('pointerdown', start => this.drag(start))
        this.placeButton(loadState().button)
        this.button.innerHTML = CLOCK_ICON
        this.badge = el('span')
        this.button.append(this.badge)
        this.button.setAttribute('aria-controls', this.panel.id)

        this.root.append(this.toasts, this.panel, this.button)
        document.body.append(this.root)

        const {open, tab = ''} = loadState()
        this.selectTab(tab in TABS ? tab : 'home')
        this.setOpen(!!open)
    }

    private selectTab (tab: string) {
        this.tab = tab
        this.view = 'cards'
        // the settings are built only when they're asked for, not on every page
        if (tab !== 'settings') {
            updateState({tab})
        }
        this.tabs!.querySelectorAll('button').forEach(button => {
            button.setAttribute('aria-current', `${button.dataset.tab === tab}`)
        })
        this.editButton!.hidden = tab === 'settings'
        this.content!.scrollTop = 0
        this.renderNow()
    }

    /** Called by the button of the settings on the home screen */
    openSettings () {
        this.selectTab('settings')
        this.setOpen(true)
    }

    // in fractions of the window, so that it keeps its place at any size
    private placeButton (position?: {x: number, y: number}) {
        if (position) {
            Object.assign(this.button!.style, {
                left: `clamp(0px, calc(${position.x * 100}vw - 24px), calc(100vw - 48px))`,
                top: `clamp(0px, calc(${position.y * 100}vh - 24px), calc(100vh - 48px))`,
                right: 'auto'
            })
        }
    }

    private drag (start: PointerEvent) {
        if (start.button !== 0) {
            return
        }
        this.dragged = false
        const at = (event: PointerEvent) => ({x: Math.min(Math.max(event.clientX / innerWidth, 0), 1), y: Math.min(Math.max(event.clientY / innerHeight, 0), 1)})
        const move = (event: PointerEvent) => {
            if (this.dragged || Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) > 5) {
                this.dragged = true
                this.placeButton(at(event))
            }
        }
        const end = (event: PointerEvent) => {
            removeEventListener('pointermove', move)
            removeEventListener('pointerup', end)
            if (this.dragged) {
                updateState({button: at(event)})
            }
        }
        addEventListener('pointermove', move)
        addEventListener('pointerup', end)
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
        const {hidden = [], pending = {}, notified = {}} = loadState()
        this.entries = collectEntries(Helpers.lsGet, getEnergies(), now)

        this.recordResources(now)
        const visible = this.entries.filter(({id}) => !hidden.includes(id))
        this.focus = getFocus(now, visible)
        const alerts = checkAlerts(visible, pending, now)
        const plans = focusAlerts(this.focus, notified, now)
        updateState({pending: alerts.pending, notified: plans.notified})
        if (this.notifications) {
            alerts.due.forEach(entry => this.notify(entry.id, label(entry.kind === 'ready' ? 'alertReady' : 'alertEnding', {name: entryName(entry)}), entry.href))
            plans.due.forEach(item => this.notify(item.id, focusText(item, now), item.href))
        }

        const readyCount = visible.filter(entry => isReady(entry, now)).length
        this.badge!.textContent = readyCount ? `${readyCount}` : ''
        this.summary!.textContent = label('readyCount', {count: readyCount})
        this.button!.setAttribute('aria-label', `${label('title')}: ${this.summary!.textContent}`)

        // rebuild only when the layout changes, so that focus and clicks aren't lost
        const signature = JSON.stringify([
            this.entries.map(entry => [entry.id, isReady(entry, now)]), this.focus.map(({id, key, data}) => [id, key, data]), findMissingData(Helpers.lsGet, now), getAmounts(), getStats(), getLeagueTips(now), getSeasonTips(), this.villainTips,
            getTeamStats()?.updatedAt, getComparison(now), getRivals(now).length, this.progress !== undefined, this.simProgress !== undefined, Helpers.lsGet(lsKeys.LINEUP_SIM)?.updatedAt, Helpers.lsGet(lsKeys.ACTIVITIES),
            this.income, this.lastCurrencies, Helpers.lsGet(lsKeys.RAIDS)?.length, Helpers.lsGet(lsKeys.HOME_SNAPSHOT)?.updatedAt
        ])
        if (this.view !== 'diagnostic' && signature !== this.signature) {
            this.signature = signature
            this.timeElements.clear()
            this.editButton!.textContent = label(this.view === 'editor' ? 'done' : 'customise')
            this.content!.classList.toggle('settings', this.tab === 'settings')
            if (this.tab === 'settings') {
                // it stays as it is while the rest changes, so that the search and the scroll aren't lost
                if (!this.content!.querySelector('.hh-plus-plus-config-panel')) {
                    this.content!.replaceChildren()
                    window.hhPlusPlusConfig.mountSettings(this.content!)
                }
            } else if (this.view === 'editor') {
                this.content!.replaceChildren(buildEditor(this.tab, this.entries, () => this.refresh(), id => {
                    this.renderNow()
                    // the list was rebuilt, keep the keyboard on the card that moved
                    this.content!.querySelector<HTMLElement>(`[data-card="${id}"] button:enabled`)?.focus()
                }))
            } else {
                const ids = getCardOrder().filter(id => TABS[this.tab]!.includes(id) && !hidden.includes(`card_${id}`))
                this.content!.replaceChildren(buildCards(ids, {
                    now, visible, focus: this.focus, income: this.income, villainTips: this.villainTips, progress: this.progress, compare: () => this.compare(), simProgress: this.simProgress, simulate: mode => this.simulate(mode), cancelSimulation: () => {this.simCancel = true}, timeElements: this.timeElements
                }))
            }
        }
        this.updateTimes()
    }

    /** The amounts of every currency each day, written only when they change */
    private recordResources (now: number) {
        const currencies = getCurrencies()
        const seen = JSON.stringify(currencies)
        if (seen === this.lastCurrencies) {return}
        this.lastCurrencies = seen
        try {
            const day = new Date(now * 1000).toLocaleDateString('sv')
            Helpers.lsSet(lsKeys.RESOURCE_HISTORY, recordResources(Helpers.lsGet(lsKeys.RESOURCE_HISTORY) ?? [], day, currencies))
        } catch (e) {
            reportError('resource history', e)
        }
    }

    private async compare () {
        try {
            const {teams} = getTeamStats()!
            const player: {team: Team, hasAME?: boolean} = Helpers.lsGet(lsKeys.PLAYER_DATA)
            const endsAt = window.server_now_ts + Number(window.season_end_at)
            this.progress = 0
            this.renderNow()

            const {points, fights} = await compareTeams(teams, player, getRivals(this.now()), (done, total) => {
                this.progress = done / total
                this.content!.querySelector<HTMLElement>('.script-dashboard-progress .script-dashboard-meter span')?.style.setProperty('width', `${100 * this.progress}%`)
            })
            Helpers.lsSet(lsKeys.TEAM_COMPARISON, {
                updatedAt: this.now(),
                endsAt,
                fights,
                current: teams.find(({id_team}) => id_team === Number(player.team.id_team))?.id_team,
                results: teams.map(({id_team}, i) => ({id: id_team, points: points[i]!})).sort((a, b) => b.points - a.points)
            } satisfies TeamComparison)
        } catch (e) {
            reportError('team comparison', e)
        }
        this.progress = undefined
        this.renderNow()
    }

    /** the lineups ranked by the simulator against the opponents this page has loaded; nothing is saved in the game */
    private async simulate (mode: SimMode) {
        const source = getSimRivals(mode, this.now())
        const stored: {actions: Action[], girls?: TeamGirl[]} | null = Helpers.lsGet(lsKeys.STRATEGY_ACTIONS)
        const plan = Helpers.lsGet(lsKeys.TEAM_PLAN)
        const calibration = plan ? calibrate(plan) : null
        if (!source || !stored?.girls?.length || !plan?.hero || !calibration || this.simProgress !== undefined) {return}
        try {
            this.simProgress = 0
            this.renderNow()
            const {player, rivals} = source
            const girls = stored.girls
            const size = Number(plan.size) || 7
            const teamIds = (player.team as {girls_ids?: (string | number)[]}).girls_ids
            const current = teamIds?.map(id => girls.find(girl => girl.id === String(id))).filter((girl): girl is TeamGirl => !!girl) ?? null
            const {budget} = planBudget()
            const paid = planTeam(stored.actions, girls, budget, 'week', {size})
            const phases = 12
            this.simCancel = false
            // what the result is computed from, read before simulating
            const state = simState({girls, team: teamIds, plan, rivals})
            const result = await simulateLineups({
                girls, goal: 'week', plan, calibration, current, actions: stored.actions, budget, anchor: player.team.caracs,
                upgraded: paid.steps.length ? {members: paid.after.ids.map(id => girls.find(girl => girl.id === id)!), scores: paid.scores} : null,
                // in the season a fight is won or lost: the lineups are ranked by the chance of winning
                evaluate: async (candidates, phase) => (({points, wins, ...rest}) => ({...rest, wins, points: mode === 'seasons' ? wins : points}))(await compareTeams(candidates.map((candidate, i) => toSimTeam(candidate, plan, -1 - i)), player, rivals, (done, total) => {
                    if (this.simCancel) {throw new Error(CANCELLED)}
                    this.simProgress = Math.min(0.99, (phase + done / total) / phases)
                    this.content!.querySelector<HTMLElement>('.script-dashboard-sim-progress .script-dashboard-meter span')?.style.setProperty('width', `${100 * this.simProgress}%`)
                })),
            })
            // your team with the game's own stats, to show how far the estimate is from them
            const exact = await compareTeams([player.team], player, rivals, () => {})
            Helpers.lsSet(lsKeys.LINEUP_SIM, {
                ...Helpers.lsGet(lsKeys.LINEUP_SIM),
                updatedAt: this.now(),
                [mode]: result && {
                    ...result, at: this.now(), exact: exact.fights ? {points: exact.points[0]! / exact.fights, win: exact.wins[0]! / exact.fights} : null,
                    state,
                    endsAt: mode === 'leagues' && window.season_end_at ? window.server_now_ts + Number(window.season_end_at) : null,
                },
            })
        } catch (e) {
            if (!(e instanceof Error && e.message === CANCELLED)) {reportError('lineup simulation', e)}
        }
        this.simProgress = undefined
        this.renderNow()
    }

    private updateTimes () {
        if (this.panel!.hidden) {return}
        const now = this.now()
        const {format_time_short} = window.shared ? window.shared.timer : window as unknown as GameTimer
        this.entries.forEach(entry => {
            const element = this.timeElements.get(entry.id)
            if (element) {
                element.textContent = entry.endsAt > now ? format_time_short(entry.endsAt - now) : entry.id.startsWith('energy_') ? label('full') : '✓'
                element.classList.toggle('soon', entry.kind === 'deadline' && entry.endsAt - now < DAY)
            }
        })
        this.focus.forEach(({id, at}) => {
            const element = this.timeElements.get(`focus:${id}`)
            if (element && at) {
                element.textContent = at > now ? format_time_short(at - now) : '✓'
            }
        })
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
            leagueTips: getLeagueTips(this.now())?.tips.map(({expected, win, remaining, waitUntil}) => [expected, win, remaining, !!waitUntil]),
            seasonTips: getSeasonTips().map(({expected, win}) => [expected, win]),
            villainTips: this.villainTips?.map(({id, limited, missing}) => [id, limited, missing.length]),
            notifications: 'Notification' in window ? Notification.permission : 'unsupported',
            teams: window.teams_data && describeShape(window.teams_data),
            comparison: diagnoseComparison(this.now()),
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
        this.content!.classList.remove('settings')
        this.editButton!.hidden = false
        this.editButton!.textContent = label('done')
    }

    private notify (id: string, text: string, href?: string) {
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
        // it is in the list of the panel too: it doesn't need to stay over the game
        setTimeout(() => toast.remove(), TOAST_SECONDS * 1000)
    }
}

export default DashboardModule
