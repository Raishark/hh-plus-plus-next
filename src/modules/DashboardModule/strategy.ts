import { estimateStats, synergiesOf } from '../HaremListModule/teams'

/** The resources the plan shares out: gold, XP (books), affection (gifts) and the gems of each element */
export type Budget = Record<string, number>

/** blessing multipliers of a girl: this week (the game's own) and next week (worked out, null when unknown) */
export interface Bless {
    now: number
    rolesNow: number
    next: number | null
    rolesNext: number | null
}

export interface Action {
    /** girl id */
    id: string
    name: string
    element: string
    kind: 'level' | 'stars' | 'awaken'
    /** estimated power without blessings it adds (≈) */
    gain: number
    /** the game's costs: gold, xp, affection or `gems_<element>` */
    cost: Record<string, number>
    /** missing in actions stored before 3.17.0 */
    bless?: Bless
}

/**
 * What the plan aims at:
 * power: the permanent power, without blessings;
 * week / next: the classic modes (league, season) with this week's or next week's blessings;
 * roles / rolesNext: the modes with roles, with this week's or next week's blessings.
 * `team` keeps only the girls of one team.
 */
export type Goal = 'power' | 'week' | 'next' | 'roles' | 'rolesNext'
export const GOALS: Goal[] = ['power', 'week', 'next', 'roles', 'rolesNext']

export interface PlannedAction extends Action {
    /** her own gain for the goal: the estimate times the goal's blessings */
    own: number
    /** what counts: her own gain, or what a team gains when the plan is measured by a team */
    value: number
    /** power per share of what you have: the higher, the better the deal */
    score: number
    /** the resource it uses the most of, compared with what you have */
    main: string
}

type Row = {id: string, name: string, element: string, level: number, levelCap: number, levelGain: number, xpToCap: number,
    starsGain: number, affToMax: number, goldToStars: number, awakenGain: number, awakenXp: number, awakenGems: number | null, bless?: Bless}

/** Every upgrade still open in the harem, with its game cost and its estimated gain (from HaremListModule rows) */
export const buildActions = (rows: Row[]): Action[] => rows.flatMap(row => {
    const base = {id: row.id, name: row.name, element: row.element, ...row.bless ? {bless: row.bless} : {}}
    const actions: Action[] = []
    if (row.levelGain > 0 && row.xpToCap > 0) {actions.push({...base, kind: 'level', gain: row.levelGain, cost: {xp: row.xpToCap}})}
    if (row.starsGain > 0 && row.goldToStars > 0) {actions.push({...base, kind: 'stars', gain: row.starsGain, cost: {gold: row.goldToStars, ...row.affToMax > 0 ? {affection: row.affToMax} : {}}})}
    // an awakening whose gem cost HH++ has not seen yet is left out: it can't be weighed
    if (row.awakenGain > 0 && row.awakenGems) {actions.push({...base, kind: 'awaken', gain: row.awakenGain, cost: {[`gems_${row.element}`]: row.awakenGems, ...row.awakenXp > 0 ? {xp: row.awakenXp} : {}}})}
    return actions
})

/** the blessing multiplier a goal uses; next week's falls back to 1 when it is not known */
export const goalMultiplier = (bless: Bless | undefined, goal: Goal) => {
    if (!bless || goal === 'power') {return 1}
    return {week: bless.now, next: bless.next, roles: bless.rolesNow, rolesNext: bless.rolesNext}[goal] ?? 1
}

/**
 * One plan for the whole account: each upgrade is weighed by its gain for the goal over the share of each resource it takes
 * (a resource you have little of is expensive), then the best ones are taken while what you have lasts.
 * So the harem never gets advice to spend what another upgrade needs more.
 * Reserve (a design choice, not a game rule): when the best deal still unpaid has at least half its missing resource already,
 * the worse deals that would eat that resource wait, and that resource is kept for it.
 */
export const planActions = (actions: Action[], budget: Budget, limit = 10, goal: Goal = 'power', impact?: (action: Action, value: number) => number) => {
    const share = (cost: Record<string, number>) => Object.entries(cost).reduce((total, [key, amount]) => total + amount / Math.max(budget[key] ?? 0, 0), 0)
    const weighed: PlannedAction[] = actions.map(action => {
        const main = Object.entries(action.cost).sort((a, b) => b[1] / (budget[b[0]] || 0) - a[1] / (budget[a[0]] || 0))[0]?.[0] ?? ''
        const total = share(action.cost)
        const own = Math.round(action.gain * goalMultiplier(action.bless, goal))
        // measured by a team: what the team gains, nothing when she stays out of it
        const value = impact ? Math.round(impact(action, own)) : own
        return {...action, own, value, main, score: Number.isFinite(total) && total > 0 ? value / total : 0}
    }).filter(({score}) => score > 0)
        .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))

    const left: Budget = {...budget}
    const chosen: PlannedAction[] = []
    const waiting: PlannedAction[] = []
    // the best deal that can't be paid yet, and what it lacks: what to save for
    let saveFor: {action: PlannedAction, missing: Record<string, number>, reserve: string[]} | null = null
    // no order between a girl's upgrades is needed: an awakening only exists at her level cap, where levelling has nothing left
    for (const action of weighed) {
        if (saveFor?.reserve.some(key => action.cost[key])) {
            waiting.push(action)
            continue
        }
        const missing = Object.fromEntries(Object.entries(action.cost).filter(([key, amount]) => amount > (left[key] ?? 0)).map(([key, amount]) => [key, amount - (left[key] ?? 0)]))
        if (Object.keys(missing).length) {
            if (!saveFor) {
                // worth keeping only when what you have already covers half of it: otherwise it is too far away
                const reserve = Object.keys(missing).filter(key => (left[key] ?? 0) >= action.cost[key]! / 2)
                saveFor = {action, missing, reserve: reserve.length === Object.keys(missing).length ? reserve : []}
            }
            continue
        }
        Object.entries(action.cost).forEach(([key, amount]) => {left[key] = (left[key] ?? 0) - amount})
        chosen.push(action)
    }
    const used = Object.fromEntries(Object.keys(budget).map(key => [key, (budget[key] ?? 0) - (left[key] ?? 0)]))
    return {
        actions: chosen.slice(0, limit),
        count: chosen.length,
        gain: chosen.reduce((total, {value}) => total + value, 0),
        used,
        left,
        saveFor,
        /** deals that wait so the resource goes to `saveFor` */
        waiting: waiting.length,
    }
}

/** what HH++ keeps of each girl to build teams: her stats without blessings and her blessings */
export interface TeamGirl {
    id: string
    name: string
    element: string
    /** her stats without blessings (level, stars, equipment, skills' flat part) */
    permanent: number
    bless?: Bless
}

/** her strength for a goal: the blessings of the goal times her stats without them */
export const girlScore = (girl: TeamGirl, goal: Goal) => girl.permanent * goalMultiplier(girl.bless, goal)

/** the strongest girls for a goal: the best team the plan can compare with (the team planner's rule, see planTeams) */
export const bestTeam = (girls: TeamGirl[], goal: Goal, size = 7) =>
    [...girls].sort((a, b) => girlScore(b, goal) - girlScore(a, goal) || a.name.localeCompare(b.name)).slice(0, size).map(({id}) => id)

export interface TeamImpact {
    /** how much the team's power goes up (stats with the goal's blessings, as the game sums them) */
    power: number
    /** that change in % of the team's power */
    percent: number
    inTeam: boolean
    /** the girl she would take the place of */
    replaces?: TeamGirl
    /** what she still lacks to enter the team after this upgrade */
    gap?: number
    /** estimated change of the fight stats, in % (only with a calibration) */
    stats?: Record<string, number>
}

type TeamPlan = {elements: {type: string, name: string, perGirl: number, max: number, harem: number}[], hero?: Record<string, number>}

/**
 * What one upgrade does to a team: a girl of the team adds her gain; a girl out of it enters only if she ends up stronger
 * than the weakest one, and then the team gains the difference (and her element may change the synergies).
 * Exact for the team's power (a sum of the girls' stats); the fight stats are the calibrated estimate of the team planner.
 */
export const teamImpact = (girls: TeamGirl[], teamIds: string[], girlId: string, gain: number, goal: Goal, plan?: TeamPlan, calibration?: Record<string, {constant: number}> | null): TeamImpact => {
    const byId = new Map(girls.map(girl => [girl.id, girl]))
    const team = teamIds.map(id => byId.get(id)).filter((girl): girl is TeamGirl => !!girl)
    const girl = byId.get(girlId)
    const power = team.reduce((total, member) => total + girlScore(member, goal), 0)
    const result = (change: number, after: TeamGirl[], extra: Partial<TeamImpact>): TeamImpact => {
        const impact: TeamImpact = {power: change, percent: power ? change / power : 0, inTeam: false, ...extra}
        if (plan?.hero && calibration && change > 0) {
            const describe = (members: TeamGirl[], total: number) => ({power: total, synergies: synergiesOf(members, plan.elements)})
            const before = estimateStats(describe(team, power), plan, calibration)
            const later = estimateStats(describe(after, power + change), plan, calibration)
            impact.stats = Object.fromEntries(Object.keys(before).map(stat => [stat, before[stat] ? later[stat] / before[stat] - 1 : 0]))
        }
        return impact
    }
    if (!girl || !team.length) {return {power: 0, percent: 0, inTeam: false}}
    if (team.includes(girl)) {return result(gain, team, {inTeam: true})}
    const weakest = team.reduce((low, member) => girlScore(member, goal) < girlScore(low, goal) ? member : low)
    const after = girlScore(girl, goal) + gain - girlScore(weakest, goal)
    if (after <= 0) {return {power: 0, percent: 0, inTeam: false, gap: -after}}
    return result(after, team.map(member => member === weakest ? girl : member), {replaces: weakest})
}
export interface TeamStep {
    action: PlannedAction
    /** what the whole team gains with this upgrade, after the ones before it */
    team: number
    /** the girl who leaves the team when she enters it */
    replaces?: TeamGirl
}

export interface Lineup {
    ids: string[]
    /** the sum of the girls' stats with the goal's blessings: the team power the game shows */
    power: number
}

/** the strongest `size` girls with their scores: for the team power (a plain sum) it is the best possible lineup */
export const lineupOf = (scores: Map<string, number>, size: number): Lineup => {
    const ids = [...scores.keys()].sort((a, b) => scores.get(b)! - scores.get(a)! || a.localeCompare(b)).slice(0, size)
    return {ids, power: ids.reduce((total, id) => total + scores.get(id)!, 0)}
}

/**
 * Upgrades chosen on the whole team: each step takes the upgrade that raises the best lineup the most for the share of
 * resources it takes, applies it, and measures the next ones on the upgraded team. So two girls fighting for one place
 * are never both counted, and the second upgrade of a girl is measured from the first.
 * Exact for the team power (the sum of the strongest girls); the gains of each upgrade are the plan's estimates.
 * `saving`: no budget limit, to see how far the team could go and what it would cost.
 */
export const planTeam = (actions: Action[], girls: TeamGirl[], budget: Budget, goal: Goal, {size = 7, saving = false, steps: maxSteps = 30} = {}) => {
    const scores = new Map(girls.map(girl => [girl.id, girlScore(girl, goal)]))
    const byId = new Map(girls.map(girl => [girl.id, girl]))
    const before = lineupOf(scores, size)
    const left: Budget = {...budget}
    const share = (cost: Record<string, number>) => Object.entries(cost).reduce((total, [key, amount]) => total + amount / Math.max(budget[key] ?? 0, saving ? amount : 0), 0)
    const open = actions.filter(({id}) => scores.has(id))
    const steps: TeamStep[] = []
    let lineup = before
    while (steps.length < maxSteps) {
        const top = new Set(lineup.ids)
        const last = lineup.ids.length < size ? 0 : scores.get(lineup.ids[lineup.ids.length - 1]!)!
        let best: {index: number, gain: number, ratio: number, own: number} | null = null
        open.forEach((action, index) => {
            if (!saving && Object.entries(action.cost).some(([key, amount]) => amount > (left[key] ?? 0))) {return}
            const own = action.gain * goalMultiplier(action.bless, goal)
            const gain = top.has(action.id) ? own : Math.max(0, scores.get(action.id)! + own - last)
            const total = share(action.cost)
            const ratio = gain > 0 && Number.isFinite(total) && total > 0 ? gain / total : 0
            if (ratio > (best?.ratio ?? 0)) {best = {index, gain, ratio, own}}
        })
        if (!best) {break}
        const {index, own, ratio} = best as {index: number, own: number, ratio: number}
        const [action] = open.splice(index, 1) as [Action]
        Object.entries(action.cost).forEach(([key, amount]) => {left[key] = (left[key] ?? 0) - amount})
        scores.set(action.id, scores.get(action.id)! + own)
        const next = lineupOf(scores, size)
        const gone = lineup.ids.find(id => !next.ids.includes(id))
        const main = Object.entries(action.cost).sort((a, b) => b[1] / (budget[b[0]] || 1) - a[1] / (budget[a[0]] || 1))[0]?.[0] ?? ''
        steps.push({action: {...action, own: Math.round(own), value: Math.round(next.power - lineup.power), score: ratio, main},
            team: next.power - lineup.power, ...gone ? {replaces: byId.get(gone)} : {}})
        lineup = next
    }
    const used = Object.fromEntries(Object.keys({...budget, ...left}).map(key => [key, (budget[key] ?? 0) - (left[key] ?? 0)]))
    const missing = Object.fromEntries(Object.entries(left).filter(([, amount]) => amount < 0).map(([key, amount]) => [key, -amount]))
    // each girl's strength after the upgrades, to describe the lineups with them
    return {before, after: lineup, steps, used, left, missing, scores}
}

/** a lineup's power and estimated fight stats for a goal; the stats only for the classic modes, where the estimate was fitted */
export const describeLineup = (ids: string[], girls: TeamGirl[], goal: Goal, plan?: TeamPlan, calibration?: Record<string, {constant: number}> | null, scores?: Map<string, number>) => {
    const members = ids.map(id => girls.find(girl => girl.id === id)).filter((girl): girl is TeamGirl => !!girl)
    const power = members.reduce((total, girl) => total + (scores?.get(girl.id) ?? girlScore(girl, goal)), 0)
    const stats = plan?.hero && calibration && !goal.startsWith('roles') ? estimateStats({power, synergies: synergiesOf(members, plan.elements)}, plan, calibration) as Record<string, number> : null
    return {ids, members, power, stats, missing: ids.length - members.length}
}