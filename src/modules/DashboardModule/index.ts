import { colors, lsKeys } from '../../common/Constants'
import { buildDiagnostic, describeShape, reportError } from '../../common/diagnostics'
import Helpers from '../../common/Helpers'
import Sheet from '../../common/Sheet'
import VILLAINS from '../../data/Villains'
import I18n from '../../i18n'
import { adjustRival, compareTeams, type Rival, type Team } from '../BattleSimulatorModule/compareTeams'
import CoreModule from '../CoreModule'
import { checkAlerts, collectEntries, ENERGY_LINKS, isReady, type DashboardEntry, type EnergyState, type PendingAlerts } from './entries'
import { rankOpponents, rankSeasonOpponents, rankVillains, recordDay, type HistoryDay, type KnownGirl, type OpponentTip, type Villain, type VillainTip } from './recommendations'

import styles from './styles.lazy.scss'

const MODULE_KEY = 'dashboard'
const REFRESH_SECONDS = 15
const CARDS = ['energies', 'season', 'league', 'teams', 'villains', 'ready', 'waiting', 'ending', 'stats']
const MAX_TIPS = 5
const DAY = 24 * 60 * 60

// classes of the game, in the order of its own bars
const ENERGY_ICONS: Record<string, string> = {
    quest: '', // an image, see buildEnergies
    fight: 'hudBattlePts_mix_icn',
    kiss: 'hudKiss_mix_icn',
    challenge: 'hudChallenge_mix_icn',
    worship: 'hudWorship_mix_icn',
    drill: 'hudPenta_drill_mix_icn',
    reply: 'energy_reply_icn',
}

const CLOCK_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="13.5" r="8"/><path d="M12 9.5v4l2.6 1.8M9.5 2.5h5M12 2.5v3"/></svg>'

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

interface TeamStats {
    updatedAt: number
    teams: Team[]
}

interface TeamComparison {
    updatedAt: number
    endsAt: number
    fights: number
    /** the team in use when comparing, if it was one of the saved ones */
    current?: number
    results: {id: number, points: number}[]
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
    const main = el('div', 'script-dashboard-main')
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

/** The value is always written next to it, so it's only decoration */
const buildMeter = (percentage: number, level = '') => {
    const meter = el('div', `script-dashboard-meter ${level}`)
    const fill = el('span')
    fill.style.width = `${Math.min(100, Math.max(0, percentage))}%`
    meter.append(fill)
    return meter
}

const buildScore = (value: string, unit: string) => {
    const score = el('div', 'script-dashboard-score')
    score.append(el('b', '', value), el('small', '', unit))
    return score
}

const buildHint = (text: string, href?: string) => {
    const hint = el('p')
    hint.append(buildLink(text, href))
    return hint
}

const buildOpponent = (index: number, name: HTMLElement, score: HTMLElement, win: number, details: string[] = []) => {
    const row = buildRow(name, score, [label('winChance', {chance: I18n.nRounding(100 * win, 0, -1)}), ...details].join(' · '))
    name.classList.add('script-dashboard-name')
    row.querySelector('.script-dashboard-main')!.append(buildMeter(100 * win, win >= 0.9 ? 'good' : win >= 0.5 ? 'close' : 'bad'))
    row.prepend(el('span', 'script-dashboard-rank', `${index + 1}`))
    return row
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
    /** 0 to 1 while the teams are being compared */
    private progress?: number
    private timeElements = new Map<string, HTMLElement>()
    private root?: HTMLElement
    private button?: HTMLButtonElement
    private editButton?: HTMLButtonElement
    private panel?: HTMLElement
    private summary?: HTMLElement
    private badge?: HTMLElement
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
        const close = buildButton('script-dashboard-close', '×', () => this.setOpen(false))
        close.setAttribute('aria-label', label('close'))
        this.summary = el('small')
        const title = el('div')
        title.append(el('h3', '', label('title')), this.summary)
        header.append(title, this.editButton, close)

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

        this.button = buildButton('script-dashboard-toggle', '', () => this.setOpen(!!this.panel!.hidden))
        this.button.innerHTML = CLOCK_ICON
        this.badge = el('span')
        this.button.append(this.badge)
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
        this.badge!.textContent = readyCount ? `${readyCount}` : ''
        this.summary!.textContent = label('readyCount', {count: readyCount})
        this.button!.setAttribute('aria-label', `${label('title')}: ${this.summary!.textContent}`)

        // rebuild only when the layout changes, so that focus and clicks aren't lost
        const signature = JSON.stringify([
            this.entries.map(entry => [entry.id, isReady(entry, now)]), this.getAmounts(), this.getStats(), this.getLeagueTips(now), this.getSeasonTips(), this.villainTips,
            this.getTeamStats()?.updatedAt, this.getComparison(now), this.getRivals(now).length, this.progress !== undefined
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

        // the energies have their own card
        const activities = visible.filter(({id}) => !id.startsWith('energy_'))

        const contents: Record<string, () => HTMLElement[]> = {
            energies: () => this.buildEnergies(visible),
            season: () => this.buildSeason(),
            league: () => this.buildLeague(now),
            teams: () => this.buildTeams(now),
            villains: () => this.buildVillains(now),
            ready: () => listOrEmpty(entryRows(activities.filter(entry => isReady(entry, now)))),
            waiting: () => listOrEmpty(entryRows(activities.filter(entry => entry.kind === 'ready' && !isReady(entry, now)))),
            ending: () => listOrEmpty(entryRows(activities.filter(({kind}) => kind === 'deadline'))),
            stats: () => this.buildStats()
        }

        const grid = el('div', 'script-dashboard-cards')
        getCardOrder().filter(id => !hidden.includes(`card_${id}`)).forEach(id => {
            const elements = contents[id]!()
            if (!elements.length) {return}
            const card = el('div', `script-dashboard-card ${id}`)
            card.append(el('h4', '', label(`card_${id}`)), ...elements)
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

    private getAmounts () {
        const {Hero} = window.shared ?? window
        return Object.keys(ENERGY_ICONS).flatMap(type => {
            const energy = Hero?.energies?.[type]
            return energy ? [{type, amount: Number(energy.amount), max: Number(energy.max_regen_amount)}] : []
        })
    }

    private buildEnergies (visible: DashboardEntry[]) {
        const tiles = this.getAmounts().flatMap(({type, amount, max}) => {
            const id = `energy_${type}`
            if (!visible.some(entry => entry.id === id)) {return []}

            const tile = el(ENERGY_LINKS[type] ? 'a' : 'div', `script-dashboard-energy ${amount >= max ? 'full' : ''}`)
            if (tile instanceof HTMLAnchorElement) {
                tile.href = Helpers.getHref(ENERGY_LINKS[type]!)
            }
            tile.title = label(id)

            const ring = el('span', 'script-dashboard-ring')
            ring.style.setProperty('--fill', `${Math.min(100, 100 * amount / max)}`)
            const icon = el(ENERGY_ICONS[type] ? 'span' : 'img', ENERGY_ICONS[type])
            if (icon instanceof HTMLImageElement) {
                icon.src = `${Helpers.getCDNHost()}/pictures/design/ic_energy_quest.png`
                icon.alt = ''
                icon.addEventListener('error', () => icon.remove())
            }
            ring.append(icon)

            const time = el('small')
            this.timeElements.set(id, time)
            tile.append(ring, el('b', '', `${amount}/${max}`), el('span', '', label(`short_${type}`)), time)
            return [tile]
        })
        if (!tiles.length) {return []}
        const grid = el('div', 'script-dashboard-energies')
        grid.append(...tiles)
        return [grid]
    }

    private buildSeason () {
        const tips = this.getSeasonTips()
        return tips.length ? [buildList(tips.map(({name, expected, win}, i) =>
            buildOpponent(i, el('span', '', name), buildScore(I18n.nRounding(expected, 1, 0) ?? '', label('mojo')), win)
        ))] : []
    }

    private buildLeague (now: number) {
        const league = this.getLeagueTips(now)
        if (!league?.tips.length) {
            return [buildHint(label(league ? 'leagueDone' : 'visitLeague'), '/leagues.html')]
        }
        return [
            buildList(league.tips.map(({id, name, expected, win, remaining, waitUntil}, i) => buildOpponent(
                i,
                buildLink(name, `/leagues-pre-battle.html?id_opponent=${id}`),
                buildScore(I18n.nRounding(expected, 1, 0) ?? '', label('points')),
                win,
                [label('fightsLeft', {count: remaining}), ...waitUntil && waitUntil > now ? [label('waitUntil', {time: formatTime(waitUntil)})] : []]
            ))),
            el('small', '', label('updatedAt', {time: formatTime(league.updatedAt)}))
        ]
    }

    private getTeamStats (): TeamStats | null {
        return Helpers.lsGet(lsKeys.TEAM_STATS)
    }

    private getComparison (now: number): TeamComparison | undefined {
        const stored: TeamComparison | null = Helpers.lsGet(lsKeys.TEAM_COMPARISON)
        return stored && stored.endsAt > now ? stored : undefined
    }

    /** Opponents with fights left, only on the league page and once they have been simulated */
    private getRivals (now: number): Rival[] {
        const opponents = window.opponents_list ?? []
        return rankOpponents(opponents, now, 0).map(({id, remaining}) => ({
            player: opponents.find(({player}) => `${player.id_fighter}` === id)!.player as unknown as Rival['player'],
            remaining
        }))
    }

    private async compare () {
        try {
            const {teams} = this.getTeamStats()!
            const player: {team: Team, hasAME?: boolean} = Helpers.lsGet(lsKeys.PLAYER_DATA)
            const endsAt = window.server_now_ts + Number(window.season_end_at)
            this.progress = 0
            this.renderNow()

            const {points, fights} = await compareTeams(teams, player, this.getRivals(this.now()), (done, total) => {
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

    private buildTeams (now: number) {
        const stats = this.getTeamStats()
        if (!stats || stats.teams.length < 2) {
            return [buildHint(label('visitTeams'), '/teams.html')]
        }
        if (this.progress !== undefined) {
            const box = el('div', 'script-dashboard-progress')
            box.append(el('p', '', label('comparing')), buildMeter(100 * this.progress))
            return [box]
        }

        const elements: HTMLElement[] = []
        const comparison = this.getComparison(now)
        if (comparison?.fights) {
            const {results, current, fights, updatedAt} = comparison
            const own = results.find(({id}) => id === current)
            const best = results[0]!.points
            elements.push(buildList(results.slice(0, MAX_TIPS).flatMap(({id, points}) => {
                const index = stats.teams.findIndex(({id_team}) => id_team === id)
                const team = stats.teams[index]
                if (!team) {return []} // deleted since then

                const name = el('span', 'script-dashboard-name', label('team', {number: index + 1}))
                const difference = own && Math.round(points - own.points)
                const row = buildRow(
                    name,
                    buildScore(I18n.nThousand(Math.round(points)), label('points')),
                    difference === undefined || id === current ? '' : label('versusCurrent', {points: `${difference > 0 ? '+' : ''}${I18n.nThousand(difference)}`})
                )
                if (id === current) {
                    name.after(el('span', 'script-dashboard-tag', label('current')))
                }
                row.querySelector('.script-dashboard-main')!.append(buildMeter(100 * points / best))

                const portrait = el('div', 'script-dashboard-portrait')
                if (team.girls[0]?.ico) {
                    const image = el('img')
                    image.alt = ''
                    image.addEventListener('error', () => image.remove())
                    image.src = team.girls[0].ico
                    portrait.append(image)
                }
                row.prepend(portrait)
                return [row]
            })))
            elements.push(el('small', '', label('comparedAt', {fights, time: formatTime(updatedAt), teamsTime: formatTime(stats.updatedAt)})))
        }

        if (this.getRivals(now).length && Helpers.lsGet(lsKeys.PLAYER_DATA)) {
            elements.push(buildButton('script-dashboard-compare', label(elements.length ? 'compareAgain' : 'compare', {count: stats.teams.length}), () => this.compare()))
        } else if (!elements.length) {
            elements.push(buildHint(label('visitLeagueTeams'), '/leagues.html'))
        }
        return elements
    }

    private buildVillains (now: number) {
        const elements: HTMLElement[] = []
        if (this.villainTips?.length) {
            elements.push(buildList(this.villainTips.map(({id, key, world, limited, missing}) => {
                const [prize] = missing
                const name = buildLink(key ? I18n.getModuleLabel('villain', key) : I18n.getModuleLabel('villain', 'fallback', {world}), `/troll-pre-battle.html?id_opponent=${id}`)
                name.classList.add('script-dashboard-name')
                const row = buildRow(name, buildScore(`${prize!.shards}`, '/100'), [prize!.name ?? '', label('missingCount', {count: missing.length})].filter(Boolean).join(' · '))
                if (limited) {
                    name.after(el('span', 'script-dashboard-tag', label('limited')))
                }
                row.querySelector('.script-dashboard-main')!.append(buildMeter(prize!.shards))

                const portrait = el('div', 'script-dashboard-portrait')
                portrait.setAttribute('rarity', prize!.rarity ?? '')
                const image = el('img')
                image.alt = ''
                image.addEventListener('error', () => image.remove())
                image.src = `${Helpers.getCDNHost()}/pictures/girls/${prize!.id}/ico0-300x.webp`
                portrait.append(image)
                row.prepend(portrait)
                return row
            })))
        } else {
            elements.push(this.villainTips ? buildHint(label('villainsDone')) : buildHint(label('visitHarem'), '/characters.html'))
        }

        const raids: {end: number}[] = Helpers.lsGet(lsKeys.RAIDS) ?? []
        if (!raids.some(({end}) => end > now)) {
            elements.push(buildHint(label('visitRaids'), '/love-raids.html'))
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
                element.textContent = entry.endsAt > now ? format_time_short(entry.endsAt - now) : entry.id.startsWith('energy_') ? label('full') : '✓'
                element.classList.toggle('soon', entry.kind === 'deadline' && entry.endsAt - now < DAY)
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
        const tiles = el('div', 'script-dashboard-tiles')
        tiles.append(...stats.map(([key, value]) => {
            const tile = el('div')
            tile.append(el('b', '', value), el('small', '', label(key)))
            return tile
        }))
        return [
            tiles,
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
        chart.setAttribute('role', 'group')
        chart.setAttribute('aria-label', label('leagueHistory'))
        return [chart, el('small', '', label('leagueHistory')), readout]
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
                button.setAttribute('aria-label', `${label(key)}: ${label(`card_${id}`)}`)
                controls.append(button)
            })
            const row = buildRow(buildToggle(`card_${id}`, label(`card_${id}`)), controls)
            row.dataset.card = id
            return row
        })

        const timers = el('div', 'script-dashboard-toggles')
        timers.append(...this.entries.map(({id}) => buildToggle(id, label(id))))
        ;[['cards', buildList(cards)], ['timers', timers]].forEach(([key, content]) => {
            const card = el('div', 'script-dashboard-card')
            card.append(el('h4', '', label(key as string)), content as HTMLElement)
            editor.append(card)
        })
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
            teams: window.teams_data && describeShape(window.teams_data),
            comparison: this.diagnoseComparison(),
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

    /** The current team must get the same points in the comparison as in the league; undoing what the game changes in the opponents must give the stats of their teams (only 1 in the lists) */
    private diagnoseComparison () {
        const now = this.now()
        const comparison = this.getComparison(now)
        const current: Team | undefined = Helpers.lsGet(lsKeys.PLAYER_DATA)?.team
        const neutral = current && {...current, theme_elements: [], synergies: current.synergies.map(synergy => ({...synergy, bonus_multiplier: 0}))}
        const ratios: Record<'damage' | 'defense', Set<number>> = {damage: new Set(), defense: new Set()}
        let dominating = 0
        this.getRivals(now).filter(({player}) => current && player.team?.caracs).forEach(({player}) => {
            const original = adjustRival(player, current!, neutral!)
            if (original.damage !== player.damage) {
                dominating++
                ratios.damage.add(Math.round(100 * original.damage / player.team.caracs.damage) / 100)
            }
            ratios.defense.add(Math.round(100 * original.defense / player.team.caracs.defense) / 100)
        })
        return {
            savedTeams: this.getTeamStats()?.teams.length,
            fights: comparison?.fights,
            points: comparison?.results.map(({id, points}) => [Math.round(points), id === comparison.current]),
            leaguePoints: Math.round(rankOpponents(window.opponents_list ?? [], now, 0).reduce((sum, {expected, remaining}) => sum + expected * remaining, 0)),
            dominating,
            attackRatios: [...ratios.damage].slice(0, 8),
            defenceRatios: [...ratios.defense].slice(0, 8)
        }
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
