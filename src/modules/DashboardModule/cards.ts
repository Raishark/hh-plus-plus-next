import { lsKeys } from '../../common/Constants'
import Helpers from '../../common/Helpers'
import I18n from '../../i18n'
import { summarize } from './accuracy'
import { clubEvolution } from '../ClubStatsModule/stats'
import { bestTeam, describeLineup, GOALS, planActions, planTeam, teamImpact, type Action, type Budget, type Goal, type TeamGirl, type TeamImpact } from './strategy'
import { calibrate } from '../HaremListModule/teams'
import { buildCandidates, compareCandidates, contributions, describeCandidate, type Candidate, type TeamPlanData } from './lineups'
import { compareState, mergeRows, SIM_MODES, simState, type Scored, type SimMode, type SimState } from './simulation'
import type { HomeSnapshot } from '../../collectors/HomeCollector'
import { getAccuracyLog, getAmounts, getComparison, getCurrencies, getLeagueTips, getRivals, getSeasonTips, getSimRivals, getStats, getTeamStats } from './data'
import { changeSince, listEvents, planResources, RESOURCES, summarizeDrops, splitRaids, type HaremNeeds, type ResourceDay, type StoredRaid } from './economy'
import { ENERGY_LINKS, findMissingData, getActivities, goalsLeft, isReady, type DashboardEntry } from './entries'
import { URGENT, type FocusItem } from './focus'
import { nextSteps, type HistoryDay, type VillainTip } from './recommendations'
import { buildButton, buildHint, buildLink, buildList, buildMeter, buildOpponent, buildRow, buildScore, el, entryName, formatTime, label } from './ui'

const MAX_TEAMS = 5
const MAX_FOCUS = 6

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

export interface CardContext {
    now: number
    /** entries that aren't hidden */
    visible: DashboardEntry[]
    focus: FocusItem[]
    /** money per hour of the owned girls whose salary is known, once the girls are loaded */
    income?: {perHour: number, girls: number}
    villainTips?: VillainTip[]
    /** 0 to 1 while the teams are being compared */
    progress?: number
    compare: () => void
    /** 0 to 1 while the lineups are being simulated */
    simProgress?: number
    simulate: (mode: SimMode) => void
    cancelSimulation: () => void
    /** filled in by the cards, updated every second */
    timeElements: Map<string, HTMLElement>
}

const buildEnergies = ({visible, timeElements}: CardContext) => {
    const tiles = getAmounts().flatMap(({type, amount, max}) => {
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
        timeElements.set(id, time)
        tile.append(ring, el('b', '', `${amount}/${max}`), el('span', '', label(`short_${type}`)), time)
        return [tile]
    })
    if (!tiles.length) {return []}
    const grid = el('div', 'script-dashboard-energies')
    grid.append(...tiles)
    return [grid]
}

const buildSeason = () => {
    const tips = getSeasonTips()
    return tips.length ? [buildList(tips.map(({name, expected, win}, i) =>
        buildOpponent(i, el('span', '', name), buildScore(I18n.nRounding(expected, 1, 0) ?? '', label('mojo')), win)
    ))] : []
}

const buildLeague = ({now}: CardContext) => {
    const league = getLeagueTips(now)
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

const buildTeams = (context: CardContext) => {
    const {now} = context
    const stats = getTeamStats()
    if (!stats || stats.teams.length < 2) {
        return [buildHint(label('visitTeams'), '/teams.html')]
    }
    if (context.progress !== undefined) {
        const box = el('div', 'script-dashboard-progress')
        box.append(el('p', '', label('comparing')), buildMeter(100 * context.progress))
        return [box]
    }

    const elements: HTMLElement[] = []
    const comparison = getComparison(now)
    if (comparison?.fights) {
        const {results, current, fights, updatedAt} = comparison
        const own = results.find(({id}) => id === current)
        const best = results[0]!.points
        elements.push(buildList(results.slice(0, MAX_TEAMS).flatMap(({id, points}) => {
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

    if (getRivals(now).length && Helpers.lsGet(lsKeys.PLAYER_DATA)) {
        elements.push(buildButton('script-dashboard-compare', label(elements.length ? 'compareAgain' : 'compare', {count: stats.teams.length}), () => context.compare()))
    } else if (!elements.length) {
        elements.push(buildHint(label('visitLeagueTeams'), '/leagues.html'))
    }
    return elements
}

const buildVillains = ({now, villainTips}: CardContext) => {
    const elements: HTMLElement[] = []
    if (villainTips?.length) {
        elements.push(buildList(villainTips.map(tip => {
            const {id, limited, missing} = tip
            const [prize] = missing
            const name = buildLink(villainName(tip), `/troll-pre-battle.html?id_opponent=${id}`)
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
        elements.push(villainTips ? buildHint(label('villainsDone')) : buildHint(label('visitHarem'), '/characters.html'))
    }

    const raids: {end: number}[] = Helpers.lsGet(lsKeys.RAIDS) ?? []
    if (!raids.some(({end}) => end > now)) {
        elements.push(buildHint(label('visitRaids'), '/love-raids.html'))
    }
    return elements
}

const buildTiles = (stats: [string, string, string?][], compact = false) => {
    const tiles = el('div', `script-dashboard-tiles ${compact ? 'compact' : ''}`)
    tiles.append(...stats.map(([name, value, detail]) => {
        const tile = el('div')
        tile.append(el('b', '', value), el('small', '', name), ...detail ? [el('small', 'script-dashboard-change', detail)] : [])
        return tile
    }))
    return tiles
}

const buildStats = () => {
    const stats = getStats()
    const history: HistoryDay[] = Helpers.lsGet(lsKeys.LEAGUE_HISTORY) ?? []
    // one day of history draws no chart: without stats too, the card would be empty
    if (!stats.length && history.length < 2) {return [el('p', '', label('empty'))]}
    return [
        ...(stats.length ? [buildTiles(stats.map(([key, value]) => [label(key), value]))] : []),
        // a single bar says nothing that isn't in the list
        ...(history.length > 1 ? buildChart(history, label('leagueHistory')) : [])
    ]
}

const today = (now: number) => new Date(now * 1000).toLocaleDateString('sv')
const signed = (value: number) => `${value > 0 ? '+' : ''}${I18n.nThousand(Math.round(value))}`

const buildResources = ({now, income}: CardContext) => {
    const currencies = getCurrencies()
    const history: ResourceDay[] = Helpers.lsGet(lsKeys.RESOURCE_HISTORY) ?? []
    const elements: HTMLElement[] = []
    const shown = RESOURCES.filter(key => currencies[key] !== undefined)
    if (shown.length) {
        elements.push(buildTiles(shown.map(key => {
            const change = changeSince(history, key, currencies[key]!, 1, today(now))
            return [label(`res_${key}`), I18n.nThousand(currencies[key]!), change ? label('sinceYesterday', {change: signed(change)}) : undefined]
        }), true))
    }
    const home: HomeSnapshot | null = Helpers.lsGet(lsKeys.HOME_SNAPSHOT)
    const rows: HTMLElement[] = []
    // the harem loads its girls while scrolling: only the ones seen are known
    const owned = home?.girls
    const partial = !!income && !!owned && income.girls < owned
    if (income) {
        rows.push(buildRow(el('span', 'script-dashboard-name', label('income')), buildScore(I18n.nThousand(income.perHour), label('perHour')), [
            label('incomeDay', {amount: I18n.nThousand(income.perHour * 24)}),
            owned ? label('incomeGirls', {count: income.girls, total: owned}) : ''
        ].filter(Boolean).join(' · ')))
    }
    if (home?.salaryReady !== undefined) {
        const link = buildLink(label('salaryReady'), '/home.html')
        link.classList.add('script-dashboard-name')
        rows.push(buildRow(link, buildScore(I18n.nThousand(home.salaryReady), ''), label('seenAt', {time: formatTime(home.updatedAt)})))
    }
    if (rows.length) {
        elements.push(buildList(rows))
    }
    if (!income || partial) {
        elements.push(buildHint(label(partial ? 'scrollHaremIncome' : 'visitHaremIncome'), '/characters.html'))
    }
    return elements
}

const buildResourceHistory = ({now}: CardContext) => {
    const history: ResourceDay[] = Helpers.lsGet(lsKeys.RESOURCE_HISTORY) ?? []
    const keys = RESOURCES.filter(key => history.filter(({values}) => values[key] !== undefined).length > 1)
    if (!keys.length) {return [el('p', '', label('resourceHistoryEmpty'))]}

    const select = el('select', 'script-dashboard-select')
    select.setAttribute('aria-label', label('resource'))
    select.append(...keys.map(key => {
        const option = el('option', '', label(`res_${key}`))
        option.value = key
        return option
    }))
    const body = el('div')
    const show = (key: string) => {
        const days = history.filter(({values}) => values[key] !== undefined).map(({day, values}) => ({day, points: values[key]!}))
        const last = days[days.length - 1]!
        const week = days.filter(({day}) => day >= today(now - 7 * 86400))
        const change = last.points - week[0]!.points
        const summary = week.length > 1 ? label('resourceChange', {change: signed(change), days: week.length - 1, average: signed(change / (week.length - 1))}) : ''
        body.replaceChildren(...buildChart(days, label(`res_${key}`)), el('small', '', summary))
    }
    select.addEventListener('change', () => show(select.value))
    show(keys[0]!)
    return [select, body]
}

const RAID_FILTERS = ['wanted', 'all'] as const

const buildReserve = () => {
    const needs: HaremNeeds | null = Helpers.lsGet(lsKeys.HAREM_NEEDS)
    if (!needs) {return [buildHint(label('visitWaifu'), '/waifu.html')]}
    const gems = Helpers.lsGet(lsKeys.GEMS)?.gems ?? {}
    const plan = planResources(getCurrencies().soft_currency, gems, needs)
    const elements: HTMLElement[] = []
    if (plan.length) {
        elements.push(buildList(plan.map(({key, name, have, need, free}) => buildRow(
            el('span', 'script-dashboard-name', key === 'gold' ? label('res_soft_currency') : name ?? key),
            el('span', `script-dashboard-value ${free < 0 ? 'down' : 'up'}`, free < 0 ? label('reserveShort', {count: I18n.nRounding(-free, 1, 0)}) : label('reserveFree', {count: I18n.nRounding(free, 1, 0)})),
            label(key === 'gold' ? 'reserveGold' : 'reserveGems', {need: I18n.nRounding(need, 1, 0), have: I18n.nRounding(have, 1, 0)})
        ))))
    }
    if (!Object.keys(gems).length) {elements.push(buildHint(label('visitHaremGems'), '/characters.html'))}
    if (needs.gemsUnknown) {elements.push(buildHint(label('reserveUnknown', {count: needs.gemsUnknown}), '/teams.html?battle_type=leagues'))}
    elements.push(el('small', '', label('reserveNote')))
    return elements
}

/** what the plans can spend: gold, XP books, affection gifts and gems, as the game last showed them */
export const planBudget = () => {
    const market = Helpers.lsGet(lsKeys.MARKET_INFO)
    const gems: Record<string, {amount: number, name?: string}> = Helpers.lsGet(lsKeys.GEMS)?.gems ?? {}
    const budget: Budget = {
        gold: getCurrencies().soft_currency ?? 0,
        xp: Number(market?.sellableItems?.xp?.value) || 0,
        affection: Number(market?.sellableItems?.aff?.value) || 0,
        ...Object.fromEntries(Object.entries(gems).map(([element, {amount}]) => [`gems_${element}`, Number(amount) || 0])),
    }
    const resource = (key: string) => key === 'gold' ? label('res_soft_currency') : key === 'xp' ? label('planXp') : key === 'affection' ? label('planAffection')
        : gems[key.replace(/^gems_/, '')]?.name ?? key.replace(/^gems_/, '')
    const costs = (cost: Record<string, number>) => Object.entries(cost).map(([key, amount]) => `${I18n.nRounding(amount, 1, 0)} ${resource(key)}`).join(' · ')
    return {market, gems, budget, resource, costs}
}

/** lineups that aim at each synergy, compared with yours (or the strongest), and what each girl brings to it */
const buildSynergyLineups = (girls: TeamGirl[], goal: Goal, plan: TeamPlanData, calibration: Record<string, {constant: number}> | null, yours: TeamGirl[] | null) => {
    const candidates = buildCandidates(girls, goal, plan, calibration)
    const reference = yours ? describeCandidate('current', yours, goal, plan, calibration) : candidates[0]
    if (!reference) {return []}
    const names = Object.fromEntries(plan.elements.map(({type, name}) => [type, (name || type).trim()]))
    const percent = (value: number) => `${value >= 0 ? '+' : ''}${(100 * value).toLocaleString(I18n.getLang(), {maximumFractionDigits: 1})} %`
    const explain = (change: ReturnType<typeof compareCandidates>, aim?: string) => [
        ...change.synergies.filter(({type}) => !aim || type === aim || Math.abs(change.synergies.find(s => s.type === type)!.change) >= 0.02)
            .map(({type, value, change: moved}) => `${names[type]} ${percent(value)} (${moved > 0 ? '+' : ''}${(100 * moved).toLocaleString(I18n.getLang(), {maximumFractionDigits: 1})})`),
        ...change.themeGained.length ? [label('synergyTheme', {list: change.themeGained.map(type => names[type]).join(', ')})] : [],
        ...change.themeLost.length ? [label('synergyThemeLost', {list: change.themeLost.map(type => names[type]).join(', ')})] : [],
        ...change.stats ? [label('planStats', {damage: percent(change.stats.damage ?? 0), ego: percent(change.stats.ego ?? 0), defense: percent(change.stats.defense ?? 0)})
            + ` · ${label('synergyHarmony', {chance: percent(change.stats.chance ?? 0)})}`] : [],
    ].join(' · ')

    // shortcut: the closest 8 by power; ranking them by simulated fights would need the league opponents
    const alternatives = candidates.filter(candidate => candidate.ids.slice().sort().join() !== reference.ids.slice().sort().join())
        .sort((x, y) => y.power - x.power).slice(0, 8)
    const lineups = document.createElement('details')
    lineups.append(el('summary', '', label('synergyLineups', {count: alternatives.length})))
    lineups.append(el('p', 'script-dashboard-hint', label(yours ? 'synergyAgainstYours' : 'synergyAgainstBest')))
    lineups.append(buildList(alternatives.map(candidate => {
        const change = compareCandidates(candidate, reference)
        return buildRow(
            el('span', 'script-dashboard-name', candidate.aim === 'power' ? label('lineupBest') : label('synergyAim', {name: names[candidate.aim] ?? candidate.aim, count: candidate.counts[candidate.aim] ?? 0})),
            el('span', `script-dashboard-value ${change.power < 0 ? 'down' : 'up'}`, `${percent(change.power)}`),
            `${explain(change, candidate.aim === 'power' ? undefined : candidate.aim)} · ${candidate.members.map(({name}) => name).join(', ')}`
        )
    })))

    const parts = contributions(reference, girls, goal, plan, calibration)
    const girlsBox = document.createElement('details')
    girlsBox.append(el('summary', '', label(yours ? 'synergyGirlsYours' : 'synergyGirlsBest')))
    girlsBox.append(buildList(parts.map(part => buildRow(
        el('span', 'script-dashboard-name', part.girl.name),
        el('span', 'script-dashboard-value', percent(part.power)),
        // with her against without her (the best girl left out in her place): what she brings
        [label('synergyWithout', {name: part.replacement.name}), explain(part)].filter(Boolean).join(' · ')
    ))))
    return [lineups, girlsBox, el('small', '', label('synergyNote'))]
}

type StoredSimulation = {
    at: number, fights: number, rivals: number, simulated: number, current: Scored | null, byPower: Scored, bySynergy: Scored | null, simulator: Scored, afterUpgrades: Scored | null,
    swaps: {out: string, in: string, points: number, win: number, robust?: boolean}[], upgrades: {name: string, kind: string, points: number, win: number, cost?: Record<string, number>}[],
    exact: {points: number, win: number} | null
    /** since 3.22: how the simulator's best compares with your team, and how far the estimate was from the game's stats */
    check?: {better: number, worse: number, robust: boolean | null, margin: Record<string, number>, estimateError: Record<string, number> | null}
    state?: SimState
    endsAt?: number | null
}

/** the lineups as HH++'s fight simulator ranks them against the opponents the game has loaded, and why */
const buildSimulation = (context: CardContext, plan: TeamPlanData, rerender: () => void) => {
    const box = document.createElement('details')
    box.className = 'script-dashboard-sim'
    box.open = true
    box.append(el('summary', '', label('simTitle')))
    const choice: {simMode?: string} = Helpers.lsGet(lsKeys.PLAN_GOAL) ?? {}
    const mode = (SIM_MODES as readonly string[]).includes(choice.simMode ?? '') ? choice.simMode as typeof SIM_MODES[number] : 'leagues'
    const select = document.createElement('select')
    select.setAttribute('aria-label', label('simMode'))
    SIM_MODES.forEach(option => select.append(new Option(label(`simMode_${option}`), option, false, option === mode)))
    select.addEventListener('change', () => {Helpers.lsSet(lsKeys.PLAN_GOAL, {...Helpers.lsGet(lsKeys.PLAN_GOAL), simMode: select.value}); rerender()})
    const controls = el('div', 'script-dashboard-plan-controls')
    controls.append(el('span', '', label('simMode')), select)
    box.append(controls)
    if (mode === 'roles') {
        box.append(el('p', '', label('simRolesNone')))
        return box
    }
    if (context.simProgress !== undefined) {
        const progress = el('div', 'script-dashboard-sim-progress')
        progress.append(el('p', '', label('simRunning')), buildMeter(100 * context.simProgress), buildButton('script-dashboard-sim-cancel', label('simCancel'), () => context.cancelSimulation()))
        box.append(progress)
        return box
    }
    const source = getSimRivals(mode, context.now)
    if (source) {
        box.append(buildButton('script-dashboard-simulate', label('simRun', {count: source.rivals.length}), () => context.simulate(mode)))
    } else {
        box.append(buildHint(label(`simVisit_${mode}`), mode === 'leagues' ? '/leagues.html' : '/season-arena.html'))
    }
    const stored: StoredSimulation | null = Helpers.lsGet(lsKeys.LINEUP_SIM)?.[mode]
    if (!stored) {return box}

    // a result is only shown while what it was computed from is still the account's state
    const strategy: {girls?: TeamGirl[]} | null = Helpers.lsGet(lsKeys.STRATEGY_ACTIONS)
    const teamIds: (string | number)[] | undefined = (source?.player.team as {girls_ids?: (string | number)[]} | undefined)?.girls_ids
        ?? (mode === 'leagues' ? Helpers.lsGet(lsKeys.PLAYER_DATA)?.team?.girls_ids : undefined)
    const {changed, unknown, rivals: rivalChanges} = compareState(stored.state ?? {}, simState({girls: strategy?.girls, team: teamIds, plan: Helpers.lsGet(lsKeys.TEAM_PLAN) ?? undefined, rivals: source?.rivals}))
    const expired = !!stored.endsAt && context.now > stored.endsAt
    if (!stored.state || expired || changed.length) {
        box.append(el('p', 'script-dashboard-warning', label('simStale', {list: (stored.state ? [...expired ? ['rivals'] : [], ...changed] : ['version']).map(part => label(`simPart_${part}`)).join(', ')})))
        return box
    }
    if (unknown.length) {box.append(el('p', 'script-dashboard-hint', label('simUnverified', {list: unknown.map(part => label(`simPart_${part}`)).join(', ')})))}
    if (rivalChanges?.changed) {box.append(el('p', 'script-dashboard-hint', label('simRivalsChanged', {count: rivalChanges.changed, total: rivalChanges.total})))}

    const gems: Record<string, {name?: string}> = Helpers.lsGet(lsKeys.GEMS)?.gems ?? {}
    // the game's own name of each element, as the harem list shows it
    const design: Record<string, string> = (window as unknown as {GT?: {design?: Record<string, string>}}).GT?.design ?? {}
    const elementName = (type: string) => type ? type.split('+').map(one => `${design[`${one}_flavor_element`] ?? ''}`.split('<')[0]!.trim() || gems[one]?.name || one).join(' + ') : label('simNoTheme')
    const bonusName = Object.fromEntries(plan.elements.map(({type, name}) => [type, (name || type).trim()]))
    const percent = (value: number, digits = 1) => `${value >= 0 ? '+' : ''}${(100 * value).toLocaleString(I18n.getLang(), {maximumFractionDigits: digits})} %`
    const share = (value: number) => `${(100 * value).toLocaleString(I18n.getLang(), {maximumFractionDigits: 1})} %`
    const points = (value: number) => value.toLocaleString(I18n.getLang(), {maximumFractionDigits: 2})
    const leagues = mode === 'leagues'
    const reference = stored.current ?? stored.byPower
    box.append(el('p', 'script-dashboard-hint', label('simAt', {time: formatTime(stored.at), rivals: stored.rivals, fights: stored.fights, teams: stored.simulated})))
    // shortcut: 10 fights as the line between few and enough, a rule of thumb, not a measured margin
    if (stored.fights < 10) {box.append(el('p', 'script-dashboard-warning', label('simFew')))}

    const rows = [
        ...stored.current ? [{key: 'simCurrent', team: stored.current}] : [],
        {key: 'simByPower', team: stored.byPower},
        ...stored.bySynergy ? [{key: 'simBySynergy', team: stored.bySynergy}] : [],
        {key: 'simBest', team: stored.simulator},
        ...stored.afterUpgrades ? [{key: 'simAfterUpgrades', team: stored.afterUpgrades}] : [],
    ]
    const merged = mergeRows(rows)
    box.append(buildList(merged.map(({keys, team}) => buildRow(
        el('span', 'script-dashboard-name', keys.map(one => label(one)).join(' = ')),
        el('span', `script-dashboard-value ${team.win > reference.win + 1e-6 ? 'up' : team.win < reference.win - 1e-6 ? 'down' : ''}`, label('simWin', {win: share(team.win)})),
        [leagues ? label('simPoints', {points: points(team.points)}) : '', team === reference ? '' : label('simPower', {power: percent(team.power / (reference.power || 1) - 1)}),
            keys.includes('simBySynergy') && stored.bySynergy ? label('simAim', {name: bonusName[stored.bySynergy.aim] ?? stored.bySynergy.aim}) : '', team.names.join(', ')].filter(Boolean).join(' · ')
    ))))

    // why the simulator's best: what it uses and what it gives up, against your team (or the strongest)
    const best = stored.simulator
    const change = compareCandidates(best as unknown as Candidate, reference as unknown as Candidate)
    const why = el('div', 'script-dashboard-sim-why')
    why.append(el('p', '', best.ids.slice().sort().join() === reference.ids.slice().sort().join()
        ? label('simWhySame', {win: share(best.win)})
        : label('simWhy', {win: share(best.win), from: share(reference.win), points: leagues ? ` · ${label('simPoints', {points: `${best.points >= reference.points ? '+' : ''}${points(best.points - reference.points)}`})}` : ''})))
    // a gain is worth a change only if it holds against every opponent mix and beyond what the estimate can get wrong
    if (stored.check && stored.check.robust !== null) {
        // better on average but worse in more fights than better: the average rests on a few opponents
        const mixed = stored.check.worse > stored.check.better
        why.append(el('p', stored.check.robust && !mixed ? '' : 'script-dashboard-warning', [
            label('simConsistency', {better: stored.check.better, worse: stored.check.worse, fights: stored.fights}),
            label(stored.check.robust ? 'simRobust' : 'simWithinMargin'),
            mixed ? label('simMixed') : '',
        ].filter(Boolean).join(' ')))
    }
    const synergyText = change.synergies.map(({type, value, change: moved}) => `${bonusName[type]} ${percent(value)} (${moved > 0 ? '+' : ''}${(100 * moved).toLocaleString(I18n.getLang(), {maximumFractionDigits: 1})})`)
    if (synergyText.length || change.themeGained.length || change.themeLost.length) {
        why.append(el('p', '', label('simSynergies', {list: [...synergyText,
            ...change.themeGained.length ? [label('synergyTheme', {list: change.themeGained.map(elementName).join(', ')})] : [],
            ...change.themeLost.length ? [label('synergyThemeLost', {list: change.themeLost.map(elementName).join(', ')})] : []].join(' · ')})))
    }
    if (change.stats) {
        why.append(el('p', '', `${label('planStats', {damage: percent(change.stats.damage ?? 0), ego: percent(change.stats.ego ?? 0), defense: percent(change.stats.defense ?? 0)})} · ${label('synergyHarmony', {chance: percent(change.stats.chance ?? 0)})}`))
    }
    const groups = Object.entries(best.groups).filter(([, {fights}]) => fights >= 2).sort((a, b) => b[1].win - a[1].win)
    if (groups.length > 1) {
        const [strong, weak] = [groups[0]!, groups[groups.length - 1]!]
        why.append(el('p', '', label('simAgainst', {best: elementName(strong[0]), bestWin: share(strong[1].win), worst: elementName(weak[0]), worstWin: share(weak[1].win)})))
    }
    const drops = change.stats ? Object.entries(change.stats).filter(([, value]) => value < -0.005).map(([stat]) => label(`simStat_${stat}`)) : []
    if (drops.length || change.themeLost.length || (groups.length && groups[groups.length - 1]![1].win < 0.5)) {
        why.append(el('p', '', label('simWeak', {list: [...drops, ...groups.length && groups[groups.length - 1]![1].win < 0.5 ? [label('simWeakAgainst', {name: elementName(groups[groups.length - 1]![0])})] : []].join(', ') || '-'})))
    }
    box.append(why)

    box.append(el('p', '', label('simSwaps')))
    box.append(stored.swaps.length ? buildList(stored.swaps.map(swap => buildRow(
        el('span', 'script-dashboard-name', label('simSwap', {out: swap.out, in: swap.in})),
        el('span', `script-dashboard-value ${swap.robust === false ? '' : 'up'}`, label('simWin', {win: percent(swap.win)})),
        [leagues ? label('simPoints', {points: `+${points(swap.points)}`}) : '', swap.robust === false ? label('simSwapMargin') : ''].filter(Boolean).join(' · ')
    ))) : el('p', 'script-dashboard-hint', label('simNoSwaps')))
    box.append(el('p', '', label('simUpgrades')))
    // resources change all the time: an upgrade you can no longer pay is not offered
    const {budget} = planBudget()
    const payable = stored.upgrades.filter(({cost}) => !cost || Object.entries(cost).every(([resource, amount]) => amount <= (budget[resource] ?? 0)))
    box.append(payable.length ? buildList(payable.map(upgrade => buildRow(
        el('span', 'script-dashboard-name', `${upgrade.name}: ${label(`plan_${upgrade.kind}`)}`),
        el('span', 'script-dashboard-value up', label('simWin', {win: percent(upgrade.win, 2)})),
        leagues ? label('simPoints', {points: `+${points(upgrade.points)}`}) : ''
    ))) : el('p', 'script-dashboard-hint', label('simNoUpgrades')))
    const error = stored.check?.estimateError
    if (error) {
        box.append(el('small', '', label('simAnchor', {list: ['damage', 'ego', 'defense', 'chance'].map(stat => `${label(`simStatName_${stat}`)} ${percent(error[stat] ?? 0)}`).join(', ')})))
    } else if (stored.exact && stored.current) {
        box.append(el('small', '', label('simCheck', {exact: share(stored.exact.win), estimated: share(stored.current.win)})))
    }
    box.append(el('small', '', label('simNote')))
    return box
}

/** the four lineups side by side: yours, the best now, the best after the upgrades you can pay, the best if you save */
const buildLineups = (context: CardContext) => {
    const stored: {actions: Action[], girls?: TeamGirl[]} | null = Helpers.lsGet(lsKeys.STRATEGY_ACTIONS)
    const girls = stored?.girls ?? []
    if (!stored || !girls.length) {return [buildHint(label('visitHarem'), '/characters.html')]}
    const {budget, costs} = planBudget()
    const teamPlan = Helpers.lsGet(lsKeys.TEAM_PLAN)
    const calibration = teamPlan ? calibrate(teamPlan) : null
    const saved: {girls: (string | number)[]} | undefined = teamPlan?.teams?.find(({modes}: {modes: string[]}) => modes?.includes('leagues'))
    const nextKnown = girls.some(({bless}) => bless?.next != null)
    const choice = {goal: 'week' as Goal, ...Helpers.lsGet(lsKeys.PLAN_GOAL)}
    const wrapper = el('div', 'script-dashboard-plan')
    const render = () => {
        const goal: Goal = GOALS.includes(choice.goal) ? choice.goal : 'week'
        const select = document.createElement('select')
        select.setAttribute('aria-label', label('planGoal'))
        GOALS.filter(option => nextKnown || !/next|Next/.test(option)).forEach(option => select.append(new Option(label(`planGoal_${option}`), option, false, option === goal)))
        select.addEventListener('change', () => {choice.goal = select.value as Goal; Helpers.lsSet(lsKeys.PLAN_GOAL, {...Helpers.lsGet(lsKeys.PLAN_GOAL), goal: choice.goal}); render()})
        const controls = el('div', 'script-dashboard-plan-controls')
        controls.append(el('span', '', label('planGoal')), select)

        const size = Number(teamPlan?.size) || 7
        const paid = planTeam(stored.actions, girls, budget, goal, {size})
        const saving = planTeam(stored.actions, girls, budget, goal, {size, saving: true})
        // your saved team is the league and season one: it is not the team of the modes with roles
        const current = saved && !goal.startsWith('roles') ? describeLineup(saved.girls.map(String), girls, goal, teamPlan, calibration) : null
        const lines = [
            ...current ? [{key: 'lineupCurrent', lineup: current, detail: current.missing ? label('lineupMissing', {count: current.missing}) : ''}] : [],
            {key: 'lineupBest', lineup: describeLineup(paid.before.ids, girls, goal, teamPlan, calibration), detail: ''},
            {key: 'lineupPaid', lineup: describeLineup(paid.after.ids, girls, goal, teamPlan, calibration, paid.scores), detail: label('lineupSteps', {count: paid.steps.length})},
            {key: 'lineupSaving', lineup: describeLineup(saving.after.ids, girls, goal, teamPlan, calibration, saving.scores),
                detail: label('lineupSteps', {count: saving.steps.length}) + (Object.keys(saving.missing).length ? ` · ${label('lineupLacks', {list: costs(saving.missing)})}` : '')},
        ]
        const base = lines[0]!.lineup.power
        const percent = (value: number) => `${value >= 0 ? '+' : ''}${(100 * value).toLocaleString(I18n.getLang(), {maximumFractionDigits: 1})} %`
        const statsText = (stats: Record<string, number> | null, against: Record<string, number> | null) => stats
            ? ` · ${label('lineupStats', {damage: I18n.nThousand(stats.damage ?? 0), ego: I18n.nThousand(stats.ego ?? 0), defense: I18n.nThousand(stats.defense ?? 0)})}`
                + (against && ['damage', 'ego', 'defense'].some(stat => Math.round(stats[stat] ?? 0) !== Math.round(against[stat] ?? 0)) ? ` (${label('planStats', {damage: percent((stats.damage ?? 0) / (against.damage || 1) - 1), ego: percent((stats.ego ?? 0) / (against.ego || 1) - 1), defense: percent((stats.defense ?? 0) / (against.defense || 1) - 1)})})` : '')
            : ''
        const elements: HTMLElement[] = [controls, buildList(lines.map(({key, lineup, detail}) => buildRow(
            el('span', 'script-dashboard-name', label(key)),
            el('span', `script-dashboard-value ${lineup.power > base ? 'up' : ''}`, `${I18n.nThousand(Math.round(lineup.power))}${lineup.power !== base ? ` (${percent(lineup.power / base - 1)})` : ''}`),
            [detail, statsText(lineup.stats, lines[0]!.lineup.stats)].filter(Boolean).join('').replace(/^ · /, '')
        )))]
        const names = (ids: string[]) => ids.map(id => girls.find(girl => girl.id === id)?.name ?? `#${id}`).join(', ')
        const from = lines[0]!.lineup.ids
        const enter = paid.after.ids.filter(id => !from.includes(id))
        const leave = from.filter(id => !paid.after.ids.includes(id))
        if (enter.length) {elements.push(el('p', '', label('lineupChanges', {enter: names(enter), leave: names(leave)})))}
        if (paid.steps.length) {
            elements.push(el('p', '', label('lineupHow')))
            elements.push(buildList(paid.steps.slice(0, 6).map(({action, team, replaces}) => buildRow(
                el('span', 'script-dashboard-name', `${action.name}: ${label(`plan_${action.kind}`)}`),
                el('span', 'script-dashboard-value up', `≈ +${I18n.nThousand(Math.round(team))}`),
                `${costs(action.cost)} · ${label('lineupOwn', {own: I18n.nThousand(action.own)})}${replaces ? ` · ${label('planReplaces', {name: replaces.name})}` : ''}`
            ))))
        } else {
            elements.push(el('p', '', label('planNoTeamGain')))
        }
        if (teamPlan?.elements?.length) {elements.push(...buildSynergyLineups(girls, goal, teamPlan, calibration, current?.members.length === size ? current.members : null))}
        if (teamPlan?.elements?.length && calibration) {elements.push(buildSimulation(context, teamPlan, () => render()))}
        elements.push(el('small', '', label('lineupNote')))
        wrapper.replaceChildren(...elements)
    }
    render()
    return [wrapper]
}

/** what to do with what you have: one plan for gold, XP, affection and gems, so no card advises spending what another needs */
const buildPlan = () => {
    const stored: {at: number, actions: Action[]} | null = Helpers.lsGet(lsKeys.STRATEGY_ACTIONS)
    if (!stored) {return [buildHint(label('visitHarem'), '/characters.html')]}
    const {market, gems, budget, resource, costs} = planBudget()
    const blessings = Helpers.lsGet(lsKeys.BLESSINGS)
    const nextFrom = blessings?.current?.ends_at
    const nextKnown = stored.actions.some(({bless}) => bless?.next != null)
    // the team that fights in the league and the season, as the game saved it
    const team: {girls: (string | number)[], modes: string[]} | undefined = Helpers.lsGet(lsKeys.TEAM_PLAN)?.teams?.find(({modes}: {modes: string[]}) => modes?.includes('leagues'))
    const date = (at: number) => new Date(at * 1000).toLocaleDateString(I18n.getLang(), {weekday: 'short', day: 'numeric', month: 'short'})
    type By = 'own' | 'myTeam' | 'bestTeam'
    const saved = Helpers.lsGet(lsKeys.PLAN_GOAL) ?? {}
    // before 3.18.0 a checkbox kept only the league team's girls
    const choice: {goal: Goal, by: By} = {goal: GOALS.includes(saved.goal) ? saved.goal : 'power', by: saved.by ?? (saved.team ? 'myTeam' : 'own')}
    const girls: TeamGirl[] = (stored as {girls?: TeamGirl[]}).girls ?? []
    const teamPlan = Helpers.lsGet(lsKeys.TEAM_PLAN)
    const calibration = teamPlan ? calibrate(teamPlan) : null
    const save = () => Helpers.lsSet(lsKeys.PLAN_GOAL, choice)

    const wrapper = el('div', 'script-dashboard-plan')
    const render = () => {
        const roles = choice.goal.startsWith('roles')
        // which ways to measure make sense: no team for permanent power, no saved team for the modes with roles
        // by team: the upgrades are chosen on the whole best lineup (planTeam), so gains are never counted twice
        const ways: By[] = choice.goal === 'power' || !girls.length ? ['own'] : ['own', 'bestTeam']
        if (choice.by === 'myTeam') {choice.by = 'bestTeam'}
        if (!ways.includes(choice.by)) {choice.by = 'own'}
        const byTeam = choice.by !== 'own'
        const combined = byTeam ? planTeam(stored.actions, girls, budget, choice.goal, {size: Number(teamPlan?.size) || 7}) : null
        const impacts = new Map<string, {own: number, inTeam: boolean, replaces?: TeamGirl, percent: number}>()
        combined?.steps.forEach(({action, team, replaces}) => impacts.set(`${action.id}:${action.kind}`,
            {own: action.own, inTeam: !replaces, replaces, percent: team / (combined.before.power || 1)}))
        const plan = combined ? {
            actions: combined.steps.slice(0, 6).map(({action}) => action), count: combined.steps.length, gain: Math.round(combined.after.power - combined.before.power),
            used: combined.used, left: combined.left, saveFor: null as ReturnType<typeof planActions>['saveFor'], waiting: 0,
        } : planActions(stored.actions, budget, 6, choice.goal)
        const teamIds = combined?.before.ids ?? []
        // the best deal by her own power, to say when it is not the one that helps the team
        const ownPlan = byTeam ? planActions(stored.actions, budget, 1, choice.goal) : null
        const select = document.createElement('select')
        select.setAttribute('aria-label', label('planGoal'))
        GOALS.filter(goal => nextKnown || !/next|Next/.test(goal)).forEach(goal => {
            const option = new Option(label(`planGoal_${goal}`), goal, false, goal === choice.goal)
            select.append(option)
        })
        select.addEventListener('change', () => {choice.goal = select.value as Goal; save(); render()})
        const controls = el('div', 'script-dashboard-plan-controls')
        controls.append(el('span', '', label('planGoal')), select)
        if (ways.length > 1) {
            const by = document.createElement('select')
            by.setAttribute('aria-label', label('planBy'))
            ways.forEach(way => by.append(new Option(label(`planBy_${way}`), way, false, way === choice.by)))
            by.addEventListener('change', () => {choice.by = by.value as By; save(); render()})
            controls.append(el('span', '', label('planBy')), by)
        }
        const elements: HTMLElement[] = [controls]
        if (plan.count) {
            elements.push(el('p', '', byTeam ? label('planTeamSummary', {count: plan.count, gain: I18n.nThousand(plan.gain), mode: label(roles ? 'planModeRoles' : 'planModeClassic'), team: label(`planBy_${choice.by}`)})
                : label('planSummary', {count: plan.count, gain: I18n.nThousand(plan.gain)})))
            elements.push(buildList(plan.actions.map(action => {
                const now = roles ? action.bless?.rolesNow : action.bless?.now
                const next = roles ? action.bless?.rolesNext : action.bless?.next
                // this week and next week side by side, when the blessings change something for her
                const compare = action.bless && next != null && (now !== 1 || next !== 1)
                    ? ` · ${label('planCompare', {now: I18n.nThousand(Math.round(action.gain * (now ?? 1))), next: I18n.nThousand(Math.round(action.gain * next)), date: nextFrom ? date(nextFrom) : '—'})}${next > (now ?? 1) ? ` ${label('planBetterNext')}` : ''}`
                    : ''
                const impact = impacts.get(`${action.id}:${action.kind}`)
                const percent = (value: number) => `${value >= 0 ? '+' : ''}${(100 * value).toLocaleString(I18n.getLang(), {maximumFractionDigits: 1})} %`
                // why this girl helps the team: already in it, or who she would replace, and what moves in the fight stats
                const team = impact ? ` · ${label('planTeamGain', {own: I18n.nThousand(action.own), percent: percent(impact.percent)})} ${impact.inTeam ? label('planInTeam') : label('planReplaces', {name: impact.replaces?.name ?? '?'})}`
                    : ''
                return buildRow(
                    el('span', 'script-dashboard-name', `${action.name}: ${label(`plan_${action.kind}`)}`),
                    el('span', 'script-dashboard-value up', `≈ +${I18n.nThousand(action.value)}`),
                    label('planWhy', {cost: costs(action.cost), main: resource(action.main), share: (share => share < 1 ? '< 1 %' : `${Math.round(share)} %`)(100 * action.cost[action.main]! / (budget[action.main] || 1))}) + team + compare
                )
            })))
        } else {
            elements.push(el('p', '', label(byTeam ? 'planNoTeamGain' : 'planNone')))
        }
        const best = ownPlan?.actions[0]
        if (best && !plan.actions.some(action => action.id === best.id && action.kind === best.kind)) {
            const impact = teamImpact(girls, teamIds, best.id, best.own, choice.goal)
            elements.push(el('p', '', impact.power > 0 ? label('planAltSmall', {name: best.name, gain: I18n.nThousand(best.own), team: I18n.nThousand(impact.power)})
                : label('planAlt', {name: best.name, gain: I18n.nThousand(best.own), gap: I18n.nThousand(Math.round(impact.gap ?? 0))})))
        }
        // the same resources aimed at each goal: the top pick by her own power and by what it does to the team
        if (girls.length) {
            const details = document.createElement('details')
            details.append(el('summary', '', label('planCompareGoals')))
            details.append(buildList(GOALS.filter(goal => nextKnown || !/next|Next/.test(goal)).map(goal => {
                const own = planActions(stored.actions, budget, 1, goal).actions[0]
                const ids = goal === 'power' ? [] : !goal.startsWith('roles') && team ? team.girls.map(String) : bestTeam(girls, goal)
                const forTeam = ids.length ? planActions(stored.actions, budget, 1, goal, (action, value) => teamImpact(girls, ids, action.id, value, goal).power).actions[0] : undefined
                const pick = (action?: {name: string, kind: string, value: number}) => action ? `${action.name} (${label(`plan_${action.kind}`)}) ≈ +${I18n.nThousand(action.value)}` : '—'
                return buildRow(el('span', 'script-dashboard-name', label(`planGoal_${goal}`)), label('planGoalOwn', {pick: pick(own)}),
                    goal === 'power' ? '' : label('planGoalTeam', {pick: pick(forTeam), team: label(!goal.startsWith('roles') && team ? 'planBy_myTeam' : 'planBy_bestTeam')}))
            })))
            elements.push(details)
        }
        if (plan.saveFor) {
            elements.push(el('p', '', label('planSaveFor', {name: plan.saveFor.action.name, kind: label(`plan_${plan.saveFor.action.kind}`), missing: costs(plan.saveFor.missing)})))
            if (plan.saveFor.reserve.length) {
                elements.push(el('p', 'script-dashboard-warning', label('planReserve', {list: plan.saveFor.reserve.map(key => `${I18n.nRounding(plan.left[key] ?? 0, 1, 0)} ${resource(key)}`).join(' · '), waiting: plan.waiting})))
            }
        }
        const left = Object.entries(plan.left).filter(([key]) => plan.used[key]! > 0 && !plan.saveFor?.reserve.includes(key)).map(([key, amount]) => `${resource(key)} ${I18n.nRounding(amount, 1, 0)}`)
        if (left.length) {elements.push(el('p', '', label('planLeft', {list: left.join(' · ')})))}
        if (!market?.sellableItems) {elements.push(buildHint(label('planVisitMarket'), '/shop.html'))}
        if (!Object.keys(gems).length) {elements.push(buildHint(label('visitHaremGems'), '/characters.html'))}
        if (!nextKnown) {elements.push(buildHint(label('planNextUnknown')))}
        if (byTeam) {elements.push(el('small', '', label('planTeamNote')))}
        elements.push(el('small', '', label('planNote')))
        wrapper.replaceChildren(...elements)
    }
    render()
    return [wrapper]
}

const buildDrops = ({now}: CardContext) => {
    const log = Helpers.lsGet(lsKeys.DROP_LOG) ?? []
    const week = summarizeDrops(log, now - 7 * 24 * 60 * 60)
    if (!week.fights) {return [buildHint(label('dropsEmpty'))]}
    const day = summarizeDrops(log, now - 24 * 60 * 60)
    const name = (type: string) => RESOURCES.includes(type) ? label(`res_${type}`) : type.replace(/_/g, ' ')
    const per = (amount: number) => I18n.nRounding(amount / week.fights, 1, 0)
    return [
        el('p', '', label('dropsFights', {week: week.fights, day: day.fights, sources: Object.entries(week.bySource).map(([source, fights]) => `${source} ${fights}`).join(' · ')})),
        buildList(week.rewards.slice(0, 8).map(([type, amount]) => buildRow(el('span', '', name(type)), `${I18n.nRounding(amount, 1, 0)}`, `${per(amount)}/${label('dropsFight')}`))),
        ...week.shards.length ? [el('p', '', label('dropsShards', {list: week.shards.slice(0, 5).map(({id, name: girl, gained}) => `${girl ?? `#${id}`} +${gained}`).join(' · ')}))] : [],
        el('small', '', label('dropsNote')),
    ]
}

const buildClub = () => {
    const club = Helpers.lsGet(lsKeys.CLUB_SNAPSHOT)
    if (!club?.summary) {return [buildHint(label('visitClub'), '/clubs.html')]}
    const {summary, upgrades} = club
    // a small share would round to 0 %: one decimal below 10 %
    const percent = (share: number) => share > 0 && share < 0.001 ? `< ${(0.1).toLocaleString(I18n.getLang())} %`
        : `${(100 * share).toLocaleString(I18n.getLang(), {maximumFractionDigits: share < 0.1 ? 1 : 0})} %`
    const date = (day: string) => new Date(`${day}T12:00`).toLocaleDateString(I18n.getLang(), {day: 'numeric', month: 'short'})
    const elements: HTMLElement[] = [buildTiles([
        [label('clubRank', {members: summary.members}), summary.heroRank ? `#${summary.heroRank}` : '—'],
        [label('clubShare'), percent(summary.heroShare)],
        [label('clubTotal'), `${I18n.nRounding(summary.total, 1, 0)}`],
        [label('clubIdle'), `${summary.idle}`],
    ], true)]
    const {days, lastGiven} = clubEvolution(Helpers.lsGet(lsKeys.CLUB_HISTORY) ?? [], club.heroId)
    if (days.length > 1) {
        elements.push(...buildChart(days.map(({day, club: points}) => ({day, points})), label('clubDaily')))
    }
    if (days.length) {
        const week = days.slice(-7)
        const mine = week.reduce((total, {hero}) => total + (hero ?? 0), 0)
        const all = week.reduce((total, {club: points}) => total + points, 0)
        elements.push(el('p', '', label('clubWeek', {mine: I18n.nRounding(mine, 1, 0), all: I18n.nRounding(all, 1, 0), share: all ? percent(mine / all) : '—', days: week.length})))
        if (!mine) {elements.push(el('p', 'script-dashboard-warning', lastGiven ? label('clubIdleSince', {day: date(lastGiven)}) : label('clubNoGiving', {days: days.length})))}
    }
    if (upgrades?.missing) {
        elements.push(el('p', '', label('clubUpgrades', {
            missing: I18n.nThousand(upgrades.missing),
            cheapest: upgrades.cheapest ? `${I18n.getModuleLabel('clubStats', `upgrade_${upgrades.cheapest.key}`)} (${I18n.nThousand(upgrades.cheapest.missing)})` : '—',
        })))
    }
    elements.push(el('small', '', label('clubSeen', {day: date(club.day)})))
    return elements
}

const buildEvents = ({now}: CardContext) => {
    const home: HomeSnapshot | null = Helpers.lsGet(lsKeys.HOME_SNAPSHOT)
    const events = listEvents(home?.events ?? [], Helpers.lsGet(lsKeys.EVENT_PROGRESS) ?? {}, now)
    if (!events.length) {return [buildHint(label('visitHome'), '/home.html')]}
    return [buildList(events.map(({tab, name, end, progress}) => {
        const link = buildLink(name, `/event.html?tab=${tab}`)
        link.classList.add('script-dashboard-name')
        const details = progress
            ? progress.blocked || label('eventGirls', {owned: progress.owned, total: progress.total, shards: I18n.nThousand(progress.shards)})
            : label('eventOpen')
        // less than a day left with girls still to win: don't let it go unnoticed
        const urgent = end - now < 24 * 3600 && (!progress || progress.owned < progress.total)
        return buildRow(link, el('span', `script-dashboard-value${urgent ? ' soon' : ''}`, label('endsAt', {time: formatTime(end)})), details)
    }))]
}

const buildRaids = ({now}: CardContext) => {
    const raids: StoredRaid[] = Helpers.lsGet(lsKeys.RAIDS) ?? []
    if (!raids.some(({end}) => end > now)) {return [buildHint(label('visitRaids'), '/love-raids.html')]}

    const body = el('div')
    const show = (filter: typeof RAID_FILTERS[number]) => {
        const {ongoing, upcoming, owned} = splitRaids(filter === 'all' ? raids.map(raid => ({...raid, owned: false})) : raids, now)
        const row = (raid: StoredRaid, time: string) => {
            const link = buildLink(raid.name ?? label('raid'), '/love-raids.html')
            link.classList.add('script-dashboard-name')
            const details = [
                label(`raidType_${raid.type}`),
                ...raid.shards !== undefined ? [label('raidShards', {count: raid.shards})] : [],
                ...raid.shardsLeft !== undefined && raid.start <= now ? [label('raidTranche', {left: I18n.nThousand(raid.shardsLeft), total: I18n.nThousand(raid.shardsTotal ?? 0)})] : []
            ]
            const result = buildRow(link, el('span', 'script-dashboard-value', time), details.join(' · '))
            if (raid.mega) {
                link.after(el('span', 'script-dashboard-tag', label('raidMega')))
            }
            return result
        }
        body.replaceChildren(
            ...ongoing.length ? [el('h5', '', label('raidsOngoing')), buildList(ongoing.map(raid => row(raid, label('endsAt', {time: formatTime(raid.end)}))))] : [el('p', '', label('raidsNone'))],
            ...upcoming.length ? [el('h5', '', label('raidsUpcoming')), buildList(upcoming.slice(0, 5).map(raid => row(raid, label('startsAt', {time: formatTime(raid.start)}))))] : [],
            ...filter === 'wanted' && owned ? [el('small', '', label('raidsOwnedHidden', {count: owned}))] : []
        )
    }
    const filters = el('div', 'script-dashboard-filters')
    filters.setAttribute('role', 'group')
    filters.append(...RAID_FILTERS.map(filter => {
        const button = buildButton('', label(`raidFilter_${filter}`), () => {
            filters.querySelectorAll('button').forEach(other => other.setAttribute('aria-pressed', `${other === button}`))
            show(filter)
        })
        button.setAttribute('aria-pressed', `${filter === 'wanted'}`)
        return button
    }))
    show('wanted')
    return [filters, body]
}

const buildChart = (history: HistoryDay[], title: string) => {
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
    chart.setAttribute('aria-label', title)
    return [chart, el('small', '', title), readout]
}

const villainName = ({key, world}: VillainTip) =>
    key ? I18n.getModuleLabel('villain', key) : I18n.getModuleLabel('villain', 'fallback', {world})

/** What to spend the energies on, the one closest to being wasted first */
export const buildNext = ({now, villainTips}: CardContext) => {
    const league = getLeagueTips(now)
    const rival = league?.tips[0]
    const villain = villainTips?.[0]
    const steps = nextSteps(getAmounts(), {challenge: !!league && !rival, fight: !!villainTips && !villain})
    if (!steps.length) {return [el('p', '', label('nothingToSpend'))]}

    const details: Record<string, {text: string, href: string} | false | undefined> = {
        challenge: rival && {
            text: label('nextRival', {name: rival.name, points: I18n.nRounding(rival.expected, 1, 0)}),
            href: `/leagues-pre-battle.html?id_opponent=${rival.id}`
        },
        fight: villain && {text: villainName(villain), href: `/troll-pre-battle.html?id_opponent=${villain.id}`}
    }
    return [buildList(steps.map(({type, amount, full}) => {
        const detail = details[type]
        const name = buildLink(label(`next_${type}`), detail ? detail.href : ENERGY_LINKS[type])
        name.classList.add('script-dashboard-name')
        const row = buildRow(name, buildScore(`${amount}`, label('available')), detail ? detail.text : '')
        if (full) {
            name.after(el('span', 'script-dashboard-tag', label('full')))
        }
        return row
    }))]
}

const buildEntries = ({visible, timeElements}: CardContext, filter: (entry: DashboardEntry) => boolean, ready = false) => {
    // the energies have their own card, but full ones also count as ready
    const rows = visible.filter(entry => (ready || !entry.id.startsWith('energy_')) && filter(entry)).map(entry => {
        const {id, href} = entry
        const time = el('span', 'script-dashboard-value')
        // the card is rebuilt when something stops being ready; the energies card keeps their time element
        if (ready) {
            time.textContent = '✓'
        } else {
            timeElements.set(id, time)
        }
        return buildRow(buildLink(id.startsWith('energy_') ? label(id.replace(/^energy_/, 'short_')) : entryName(entry), href), time)
    })
    return rows.length ? [buildList(rows)] : [el('p', '', label('empty'))]
}

const buildAccuracy = () => {
    const {outcomes} = getAccuracyLog()
    const modes = (['league', 'season'] as const).flatMap(mode => {
        const result = summarize(outcomes, mode)
        return result ? [[mode, result] as const] : []
    })
    if (!modes.length) {return [el('p', '', label('accuracyEmpty'))]}
    return [buildList(modes.map(([mode, {fights, wins, predictedWins, points, expectedPoints, surprises}]) => {
        // within 5 points of win rate the simulator is right; otherwise it says which way it's wrong
        const bias = (predictedWins - wins) / fights
        const verdict = Math.abs(bias) <= 0.05 ? 'accuracyGood' : bias > 0 ? 'accuracyOptimistic' : 'accuracyPessimistic'
        const name = el('span', '', label(`accuracy_${mode}`, {count: fights}))
        name.append(el('span', `script-dashboard-tag ${verdict === 'accuracyGood' ? 'good' : ''}`, label(verdict)))
        const unit = label(mode === 'league' ? 'points' : 'mojo')
        return buildRow(name, buildScore(`${I18n.nRounding(100 * wins / fights, 0, 0)}%`, label('accuracyWon', {expected: I18n.nRounding(100 * predictedWins / fights, 0, 0)})), [
            label('accuracyPoints', {real: I18n.nRounding(points / fights, 1, 0), expected: I18n.nRounding(expectedPoints / fights, 1, 0), unit}),
            ...surprises ? [label('accuracySurprises', {count: surprises})] : []
        ].join(' · '))
    }))]
}

/** The text of an item of the focus, also used by its notification */
export const focusText = (item: FocusItem, now?: number) => {
    const text = label(item.key, {...item.data, name: entryName(item)})
    if (now === undefined || !item.at || item.at <= now) {return text}
    const {format_time_short} = window.shared ? window.shared.timer : window as unknown as GameTimer
    return `${text} (${format_time_short(item.at - now)})`
}

const buildFocusCard = ({focus, timeElements}: CardContext) => {
    if (!focus.length) {return [el('p', '', label('focusEmpty'))]}
    return [buildList(focus.slice(0, MAX_FOCUS).map(item => {
        const name = buildLink(focusText(item), item.href)
        name.classList.add('script-dashboard-name')
        const level = item.score >= URGENT ? 'urgent' : item.score >= 55 ? 'soon' : ''
        const value = el('span', 'script-dashboard-value', item.key === 'focusReady' ? '✓' : '')
        if (item.at) {
            timeElements.set(`focus:${item.id}`, value)
        }
        const detail = typeof item.data.updatedAt === 'number' ? label('focusUpdated', {time: formatTime(item.data.updatedAt)}) : ''
        const row = buildRow(name, value, detail)
        if (level) {
            row.querySelector('.script-dashboard-main')!.prepend(el('span', `script-dashboard-tag ${level}`, label(`focus_${level}`)))
        }
        return row
    }))]
}

const ACTIVITIES_HINT = () => [buildHint(label('visitActivities'), '/activities.html?tab=daily_goals')]

const buildGoals = ({now}: CardContext) => {
    const activities = getActivities(Helpers.lsGet, now)
    if (!activities) {return ACTIVITIES_HINT()}
    const {potions, tiers, resetAt, updatedAt} = activities
    const elements: HTMLElement[] = []
    const top = Math.max(0, ...tiers)
    if (potions !== undefined && top) {
        const next = tiers.find(tier => tier > potions)
        const name = el('span', 'script-dashboard-name', label('goalsPotions'))
        const row = buildRow(name, buildScore(`${potions}`, `/${top}`), next ? label('goalsNextChest', {count: next - potions}) : label('goalsAllChests'))
        row.querySelector('.script-dashboard-main')!.append(buildMeter(100 * potions / top, next ? '' : 'good'))
        elements.push(buildList([row]))
    }
    // the most potions first, then the ones closest to being finished
    const left = [...goalsLeft(activities)].sort((a, b) => b.potions - a.potions || (a.max - a.current) - (b.max - b.current))
    elements.push(left.length
        ? buildList(left.map(({name, current, max, potions: reward, href}) => {
            const link = buildLink(name, href)
            link.classList.add('script-dashboard-name')
            return buildRow(link, buildScore(`${current}/${max}`, ''), label('goalReward', {count: reward}))
        }))
        : el('p', '', label('goalsDone')))
    elements.push(el('small', '', label('goalsReset', {time: formatTime(resetAt), updated: formatTime(updatedAt)})))
    return elements
}

const buildActivities = ({now}: CardContext) => {
    const activities = getActivities(Helpers.lsGet, now)
    if (!activities) {return ACTIVITIES_HINT()}
    const {missions, contests, pop, updatedAt} = activities
    const running = missions.endsAt.filter(endsAt => endsAt > now)
    const done = missions.total - missions.notStarted - running.length
    const row = (key: string, href: string, value: string, detail: string) => {
        const link = buildLink(label(key), href)
        link.classList.add('script-dashboard-name')
        return buildRow(link, buildScore(value, ''), detail)
    }
    return [
        buildList([
            row('act_missions', '/activities.html?tab=missions', `${done}/${missions.total}`,
                running.length ? label('missionsRunning', {time: formatTime(Math.min(...running))}) : missions.notStarted ? label('missionsNotStarted', {count: missions.notStarted}) : label('missionsDone')),
            row('act_contests', '/activities.html?tab=contests', `${contests.finished}`,
                contests.finished ? label('contestsClaim', {count: contests.finished}) : contests.nextAt && contests.nextAt > now ? label('contestsNext', {time: formatTime(contests.nextAt)}) : ''),
            row('act_pop', '/activities.html?tab=pop', `${pop.ready}/${pop.total}`, label('popReady', {count: pop.ready}))
        ]),
        el('small', '', label('activitiesUpdated', {time: formatTime(updatedAt)}))
    ]
}

// nothing to show when nothing is missing, so that the card goes away
const buildMissing = ({now}: CardContext) => {
    const missing = findMissingData(Helpers.lsGet, now)
    return missing.length ? [el('p', '', label('missingInfo')), buildList(missing.map(({id, href}) => buildRow(buildLink(label(id), href), '')))] : []
}

const BUILDERS: Record<string, (context: CardContext) => HTMLElement[]> = {
    focus: buildFocusCard,
    missing: buildMissing,
    goals: buildGoals,
    activities: buildActivities,
    raids: buildRaids,
    events: buildEvents,
    reserve: buildReserve,
    club: buildClub,
    plan: buildPlan,
    lineups: buildLineups,
    drops: buildDrops,
    resources: buildResources,
    resourceHistory: buildResourceHistory,
    energies: buildEnergies,
    next: buildNext,
    season: buildSeason,
    league: buildLeague,
    teams: buildTeams,
    villains: buildVillains,
    ready: context => buildEntries(context, entry => isReady(entry, context.now), true),
    waiting: context => buildEntries(context, entry => entry.kind === 'ready' && !isReady(entry, context.now)),
    ending: context => buildEntries(context, ({kind}) => kind === 'deadline'),
    stats: buildStats,
    accuracy: buildAccuracy
}

export const buildCards = (ids: string[], context: CardContext) => {
    const grid = el('div', 'script-dashboard-cards')
    ids.forEach(id => {
        const elements = BUILDERS[id]!(context)
        if (!elements.length) {return}
        const card = el('div', `script-dashboard-card ${id}`)
        card.append(el('h4', '', label(`card_${id}`)), ...elements)
        grid.append(card)
    })
    if (!grid.childElementCount) {
        grid.append(el('p', '', label('emptyTab')))
    }
    return grid
}
