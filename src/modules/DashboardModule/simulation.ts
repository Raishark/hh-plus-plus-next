import type { RivalResult, Team } from '../BattleSimulatorModule/compareTeams'
import { buildCandidates, describeCandidate, type Candidate, type TeamPlanData } from './lineups'
import { girlScore, type Action, type Budget, type Goal, type TeamGirl } from './strategy'

/**
 * Lineups ranked by HH++'s own fight simulator (`compareTeams`) against opponents whose data the game has loaded.
 * Checked on the account: with your saved team, the same path gives exactly HH++'s own result against each league
 * opponent (20 of 20) and each season opponent (3 of 3). What is not exact: the stats of a team that is not saved
 * (the team planner's estimate), and the girls' attack and defence skills, which the game doesn't give for the harem.
 */

type Calibration = Record<string, {constant: number, error?: number | null}> | null | undefined
export type SimMode = 'leagues' | 'seasons'
const STATS = ['damage', 'ego', 'defense', 'chance'] as const
export const SIM_MODES = ['leagues', 'seasons', 'roles'] as const

/** what the simulator needs of a lineup: the synergies of fire, stone and water are read from `synergies`;
 * those of darkness, light, nature and psychic are already in the stats, and only there */
export const toSimTeam = (candidate: Candidate, plan: TeamPlanData, id: number): Team => ({
    id_team: id,
    caracs: {
        ego: Math.round(candidate.stats!.ego ?? 0),
        damage: Math.round(candidate.stats!.damage ?? 0),
        defense: Math.round(candidate.stats!.defense ?? 0),
        chance: Math.round(candidate.stats!.chance ?? 0),
    },
    theme_elements: candidate.theme.map(type => ({type, ico_url: '', flavor: ''})),
    synergies: plan.elements.map(({type, perGirl}) => ({element: {type}, bonus_multiplier: candidate.synergies[type] ?? 0, team_bonus_per_girl: perGirl})),
    // shortcut: the game gives no girl of the harem her attack and defence skills (9, 10), so they count 0 for every lineup
    girls: candidate.members.map(() => ({skills: {}})),
})

export interface Evaluation {points: number[], wins: number[], fights: number, rivals: RivalResult[]}
export type Evaluate = (candidates: Candidate[], phase: number) => Promise<Evaluation>

export interface Scored {
    aim: string
    ids: string[]
    names: string[]
    power: number
    /** expected points and chance of winning, per fight */
    points: number
    win: number
    /** chance of winning against the opponents of each theme ('' = no theme), and how many fights */
    groups: Record<string, {win: number, fights: number}>
    synergies: Record<string, number>
    theme: string[]
    stats: Record<string, number> | null
    /** chance of winning against each opponent, by its place in the list; only while simulating */
    byRival?: Record<number, number>
}

const score = (candidate: Candidate, result: Evaluation, i: number): Scored => {
    const groups: Record<string, {win: number, fights: number}> = {}
    result.rivals.forEach(({theme, remaining, wins}) => {
        const group = (groups[[...theme].sort().join('+')] ??= {win: 0, fights: 0})
        group.win += wins[i]! * remaining
        group.fights += remaining
    })
    Object.values(groups).forEach(group => {group.win /= group.fights || 1})
    return {
        aim: candidate.aim, ids: candidate.ids, names: candidate.members.map(({name}) => name), power: candidate.power,
        points: result.points[i]! / (result.fights || 1), win: result.wins[i]! / (result.fights || 1),
        groups, synergies: candidate.synergies, theme: candidate.theme, stats: candidate.stats,
        byRival: Object.fromEntries(result.rivals.map(({index, wins}) => [index, wins[i]!])),
    }
}

/** fights in which `team` has more (and less) chance of winning than `other`; only the opponents both were simulated against */
export const consistency = (team: Scored, other: Scored, rivals: {remaining: number}[]) => {
    let better = 0
    let worse = 0
    Object.entries(team.byRival ?? {}).forEach(([index, win]) => {
        const theirs = other.byRival?.[Number(index)]
        if (theirs === undefined) {return}
        // the simulator is exact for given stats: 0.1 point only hides rounding
        if (win > theirs + 1e-3) {better += rivals[Number(index)]!.remaining}
        if (win < theirs - 1e-3) {worse += rivals[Number(index)]!.remaining}
    })
    return {better, worse}
}

/** the same lineup reached by several roads is one row, with all its names; after upgrades the same girls are stronger: another row */
export const mergeRows = <T extends {key: string, team: Scored}>(rows: T[]) => {
    const rowKey = ({team}: T) => `${key(team.ids)}:${team.points.toFixed(6)}`
    return rows.filter((row, i) => rows.findIndex(other => rowKey(other) === rowKey(row)) === i)
        .map(row => ({...row, keys: rows.filter(other => rowKey(other) === rowKey(row)).map(other => other.key)}))
}

/** a short fingerprint, to notice that what a result was computed from has changed */
export const fingerprint = (value: unknown) => {
    const text = JSON.stringify(value) ?? ''
    let hash = 0
    for (let i = 0; i < text.length; i++) {hash = Math.imul(31, hash) + text.charCodeAt(i) | 0}
    return (hash >>> 0).toString(36)
}

/** each opponent on its own: the others are players who level up and change teams, a few of them always have since */
export type SimState = Partial<Record<'team' | 'girls' | 'plan', string>> & {rivals?: string[]}
/** what a simulation depends on; a part left out is one this page can't see */
export const simState = ({girls, team, plan, rivals}: {girls?: TeamGirl[], team?: (string | number)[], plan?: TeamPlanData & {teams?: unknown}, rivals?: {player: object, remaining: number}[]}): SimState => ({
    ...girls ? {girls: fingerprint(girls.map(({id, permanent, bless}) => [id, permanent, bless]))} : {},
    ...team ? {team: key(team.map(String))} : {},
    ...plan ? {plan: fingerprint([plan.hero, plan.size, plan.elements, plan.teams])} : {},
    ...rivals ? {rivals: rivals.map(({player, remaining}) => {
        const {damage, defense, total_ego, remaining_ego, chance, team} = player as Record<string, unknown>
        return fingerprint([remaining, damage, defense, total_ego, remaining_ego, chance, (team as Team | undefined)?.theme_elements?.map(({type}) => type)])
    })} : {},
})
// shortcut: a tenth of the opponents changed as the line where the ranking can no longer be trusted, a rule of thumb, not a measured margin
const RIVALS_CHANGED = 0.1
/** the parts that changed since the simulation, those this page can't check, and how many opponents changed */
export const compareState = (then: SimState, now: SimState) => {
    const parts = Object.keys(then) as (keyof SimState)[]
    const left = new Set(now.rivals ?? [])
    // a stored value of another shape is taken as changed, never trusted
    const rivals = Array.isArray(then.rivals) && now.rivals ? {changed: then.rivals.filter(print => !left.has(print)).length + Math.max(0, now.rivals.length - then.rivals.length), total: then.rivals.length} : null
    return {
        changed: parts.filter(part => now[part] !== undefined && (part === 'rivals' ? !rivals || rivals.changed > RIVALS_CHANGED * rivals.total : now[part] !== then[part])),
        unknown: parts.filter(part => now[part] === undefined),
        rivals,
    }
}

/** every lineup with one girl changed: for the strongest girls left out and the strongest of each element left out */
export const neighbours = (base: TeamGirl[], girls: TeamGirl[], goal: Goal, bench = 4) => {
    const outside = girls.filter(girl => !base.some(({id}) => id === girl.id)).sort((a, b) => girlScore(b, goal) - girlScore(a, goal))
    const picks = [...new Set([...outside.slice(0, bench), ...[...new Set(outside.map(({element}) => element))].map(element => outside.find(girl => girl.element === element)!)])]
    return base.flatMap(out => picks.map(chosen => ({out, chosen, members: base.map(girl => girl === out ? chosen : girl)})))
}

const key = (ids: string[]) => [...ids].sort().join(',')

export interface SimulationInput {
    girls: TeamGirl[]
    goal: Goal
    plan: TeamPlanData
    calibration: Calibration
    /** your saved team for this mode, as girls */
    current: TeamGirl[] | null
    /** the best lineup after the upgrades you can pay, with the girls' new scores */
    upgraded?: {members: TeamGirl[], scores: Map<string, number>} | null
    actions: Action[]
    budget: Budget
    evaluate: Evaluate
    /** the game's own stats of your saved team: every estimate is scaled so that it gives them for that team */
    anchor?: Team['caracs'] | null
    /** the climbs start from this many of the best first lineups */
    starts?: number
    rounds?: number
}

/** lineups compared by the simulator; every lineup is simulated as a whole, so synergies and themes are counted once, in it */
export const simulateLineups = async ({girls, goal, plan, calibration, current, upgraded, actions, budget, evaluate, anchor, starts = 3, rounds = 10}: SimulationInput) => {
    const cache = new Map<string, Scored>()
    let phase = 0
    let fights = 0
    let rivalList: {remaining: number}[] = []
    const run = async (candidates: Candidate[]) => {
        const fresh = [...new Map(candidates.filter(candidate => !cache.has(key(candidate.ids))).map(candidate => [key(candidate.ids), candidate])).values()]
        if (fresh.length) {
            const result = await evaluate(fresh, phase)
            if (!result.fights) {return null}
            fights = result.fights
            result.rivals.forEach(({index, remaining}) => {rivalList[index] = {remaining}})
            fresh.forEach((candidate, i) => cache.set(key(candidate.ids), score(candidate, result, i)))
        }
        phase++
        // the same lineup can come with several aims: each keeps its own
        return candidates.map(candidate => ({...cache.get(key(candidate.ids))!, aim: candidate.aim}))
    }

    // the estimate is off by a few tenths of a percent for your own team (checked on the account); scaled to its real
    // stats, your team is exact and every other lineup carries only what the estimate gets wrong between lineups
    const size = plan.size || 7
    const raw = current?.length === size ? describeCandidate('current', current, goal, plan, calibration) : null
    const ratio: Record<string, number> = {}
    if (raw?.stats && anchor) {STATS.forEach(stat => {if (raw.stats![stat]! > 0 && anchor[stat] > 0) {ratio[stat] = anchor[stat] / raw.stats![stat]!}})}
    const scaled = (candidate: Candidate, factors: Record<string, number>) => candidate.stats ? {...candidate, stats: Object.fromEntries(Object.entries(candidate.stats).map(([stat, value]) => [stat, value * (factors[stat] ?? 1)]))} : candidate
    const describe = (aim: string, members: TeamGirl[], scores?: Map<string, number>) => scaled(describeCandidate(aim, members, goal, plan, calibration, scores), ratio)
    // the largest error measured: on your saved teams one left out at a time, and on your team before scaling
    const margin = Object.fromEntries(STATS.map(stat => [stat, Math.max(calibration?.[stat]?.error ?? 0, Math.abs((ratio[stat] ?? 1) - 1))]))

    const candidates = buildCandidates(girls, goal, plan, calibration).map(candidate => scaled(candidate, ratio))
    const yours = raw ? describe('current', current!) : null
    const first = await run([...candidates, ...yours ? [yours] : []])
    if (!first) {return null}
    const best = (list: Scored[]) => list.reduce((top, item) => item.points > top.points ? item : top)
    const byPower = first[0]!
    const bySynergy = first.slice(0, candidates.length).filter(({aim}) => aim !== 'power').reduce<Scored | null>((top, item) => !top || item.points > top.points ? item : top, null)
    const currentScored = yours ? first[first.length - 1]! : null
    const reference = currentScored ?? byPower

    // one girl changed at a time, from your team: what each change really gives
    let swaps: {out: string, in: string, points: number, win: number, members: TeamGirl[]}[] = []
    if (yours && currentScored) {
        const options = neighbours(yours.members, girls, goal)
        const scored = await run(options.map(({members}) => describe('swap', members)))
        if (scored) {
            swaps = options.map(({out, chosen, members}, i) => ({out: out.name, in: chosen.name, points: scored[i]!.points - currentScored.points, win: scored[i]!.win - currentScored.win, members}))
                .filter(({points}) => points > 1e-6).sort((a, b) => b.points - a.points).slice(0, 5)
        }
    }

    // the simulator's best: the best change of one girl while one helps, from several of the best lineups so far, so that
    // one start that is a dead end (a theme needs three girls changed together) doesn't decide alone
    const climb = async (start: Scored) => {
        let top = start
        for (let round = 0; round < rounds; round++) {
            const members = top.ids.map(id => girls.find(girl => girl.id === id)!)
            const scored = await run(neighbours(members, girls, goal).map(({members}) => describe('simulator', members)))
            const next = scored && best(scored)
            if (!next || next.points <= top.points + 1e-6) {break}
            top = next
        }
        return top
    }
    const firsts = [...new Map([...cache.values()].sort((a, b) => b.points - a.points).map(item => [key(item.ids), item])).values()].slice(0, starts)
    let top = firsts[0]!
    for (const start of firsts) {
        const reached = await climb(start)
        if (reached.points > top.points + 1e-6) {top = reached}
    }
    const simulator = {...top, aim: 'simulator'}
    const topMembers = top.ids.map(id => girls.find(girl => girl.id === id)!)

    // is the gain larger than the estimate can get wrong? each lineup again with all its stats lowered by the margin
    const changed = key(top.ids) !== key(reference.ids)
    const doubtful = [...changed ? [topMembers] : [], ...swaps.map(({members}) => members)]
    const pessimistic = doubtful.length ? await evaluate(doubtful.map(members => scaled(describe('margin', members), Object.fromEntries(STATS.map(stat => [stat, 1 - margin[stat]!])))), phase++) : null
    const holds = (i: number) => !!pessimistic?.fights && pessimistic.points[i]! / pessimistic.fights > reference.points + 1e-6
    const robust = changed ? holds(0) : null
    const checkedSwaps = swaps.map((swap, i) => ({...swap, members: undefined, robust: holds(i + (changed ? 1 : 0))}))

    // the upgrades you can pay for one girl of that lineup, each simulated on the whole lineup
    const affordable = actions.filter(action => top.ids.includes(action.id) && Object.entries(action.cost).every(([resource, amount]) => amount <= (budget[resource] ?? 0)))
    let upgrades: {name: string, kind: string, points: number, win: number, cost: Record<string, number>}[] = []
    if (affordable.length) {
        const boosted = affordable.map(action => {
            const girl = topMembers.find(({id}) => id === action.id)!
            const scores = new Map([[girl.id, girlScore(girl, goal) * (girl.permanent + action.gain) / (girl.permanent || 1)]])
            return describe('upgrade', topMembers, scores)
        })
        const result = await evaluate(boosted, phase++)
        if (result.fights) {
            upgrades = affordable.map((action, i) => ({name: action.name, kind: action.kind, cost: action.cost, ...(({points, win}) => ({points: points - top.points, win: win - top.win}))(score(boosted[i]!, result, i))}))
                .filter(({points}) => points > 1e-6).sort((a, b) => b.points - a.points).slice(0, 5)
        }
    }
    let afterUpgrades: Scored | null = null
    if (upgraded) {
        const candidate = describe('upgrades', upgraded.members, upgraded.scores)
        const result = await evaluate([candidate], phase++)
        afterUpgrades = result.fights ? score(candidate, result, 0) : null
    }
    const {better, worse} = consistency(top, reference, rivalList)
    // the per-opponent chances are only needed here: they are not stored
    const strip = <T extends Scored | null>(item: T): T => item && {...item, byRival: undefined}
    return {
        fights, rivals: rivalList.filter(Boolean).length, current: strip(currentScored), byPower: strip(byPower), bySynergy: strip(bySynergy), simulator: strip(simulator),
        afterUpgrades: strip(afterUpgrades), swaps: checkedSwaps, upgrades, simulated: cache.size,
        check: {better, worse, robust, margin, estimateError: Object.keys(ratio).length ? Object.fromEntries(Object.entries(ratio).map(([stat, value]) => [stat, 1 / value - 1])) : null},
    }
}
