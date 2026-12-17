import type { RivalResult, Team } from '../BattleSimulatorModule/compareTeams'
import { buildCandidates, describeCandidate, type Candidate, type TeamPlanData } from './lineups'
import { girlScore, type Action, type Budget, type Goal, type TeamGirl } from './strategy'

/**
 * Lineups ranked by HH++'s own fight simulator (`compareTeams`) against opponents whose data the game has loaded.
 * Checked on the account: with your saved team, the same path gives exactly HH++'s own result against each league
 * opponent (20 of 20) and each season opponent (3 of 3). What is not exact: the stats of a team that is not saved
 * (the team planner's estimate), and the girls' attack and defence skills, which the game doesn't give for the harem.
 */

type Calibration = Record<string, {constant: number}> | null | undefined
export type SimMode = 'leagues' | 'seasons'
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
    rounds?: number
}

/** lineups compared by the simulator; every lineup is simulated as a whole, so synergies and themes are counted once, in it */
export const simulateLineups = async ({girls, goal, plan, calibration, current, upgraded, actions, budget, evaluate, rounds = 3}: SimulationInput) => {
    const cache = new Map<string, Scored>()
    let phase = 0
    let fights = 0
    let rivals = 0
    const run = async (candidates: Candidate[]) => {
        const fresh = [...new Map(candidates.filter(candidate => !cache.has(key(candidate.ids))).map(candidate => [key(candidate.ids), candidate])).values()]
        if (fresh.length) {
            const result = await evaluate(fresh, phase)
            if (!result.fights) {return null}
            fights = result.fights
            rivals = result.rivals.length
            fresh.forEach((candidate, i) => cache.set(key(candidate.ids), score(candidate, result, i)))
        }
        phase++
        // the same lineup can come with several aims: each keeps its own
        return candidates.map(candidate => ({...cache.get(key(candidate.ids))!, aim: candidate.aim}))
    }
    const describe = (aim: string, members: TeamGirl[]) => describeCandidate(aim, members, goal, plan, calibration)

    const candidates = buildCandidates(girls, goal, plan, calibration)
    const yours = current?.length === (plan.size || 7) ? describe('current', current) : null
    const first = await run([...candidates, ...yours ? [yours] : []])
    if (!first) {return null}
    const best = (list: Scored[]) => list.reduce((top, item) => item.points > top.points ? item : top)
    const byPower = first[0]!
    const bySynergy = first.slice(0, candidates.length).filter(({aim}) => aim !== 'power').reduce<Scored | null>((top, item) => !top || item.points > top.points ? item : top, null)
    const currentScored = yours ? first[first.length - 1]! : null

    // one girl changed at a time, from your team: what each change really gives
    let swaps: {out: string, in: string, points: number, win: number}[] = []
    if (yours && currentScored) {
        const options = neighbours(yours.members, girls, goal)
        const scored = await run(options.map(({members}) => describe('swap', members)))
        if (scored) {
            swaps = options.map(({out, chosen}, i) => ({out: out.name, in: chosen.name, points: scored[i]!.points - currentScored.points, win: scored[i]!.win - currentScored.win}))
                .filter(({points}) => points > 1e-6).sort((a, b) => b.points - a.points).slice(0, 5)
        }
    }

    // the simulator's best: from the best lineup so far, the best change of one girl while one helps
    let top = best([...cache.values()])
    for (let round = 0; round < rounds; round++) {
        const members = top.ids.map(id => girls.find(girl => girl.id === id)!)
        const scored = await run(neighbours(members, girls, goal).map(({members}) => describe('simulator', members)))
        const next = scored && best(scored)
        if (!next || next.points <= top.points + 1e-6) {break}
        top = next
    }
    const simulator = {...top, aim: 'simulator'}

    // the upgrades you can pay for one girl of that lineup, each simulated on the whole lineup
    const topMembers = top.ids.map(id => girls.find(girl => girl.id === id)!)
    const affordable = actions.filter(action => top.ids.includes(action.id) && Object.entries(action.cost).every(([resource, amount]) => amount <= (budget[resource] ?? 0)))
    let upgrades: {name: string, kind: string, points: number, win: number}[] = []
    if (affordable.length) {
        const boosted = affordable.map(action => {
            const girl = topMembers.find(({id}) => id === action.id)!
            const scores = new Map([[girl.id, girlScore(girl, goal) * (girl.permanent + action.gain) / (girl.permanent || 1)]])
            return describeCandidate('upgrade', topMembers, goal, plan, calibration, scores)
        })
        const result = await evaluate(boosted, phase++)
        if (result.fights) {
            upgrades = affordable.map((action, i) => ({name: action.name, kind: action.kind, ...(({points, win}) => ({points: points - top.points, win: win - top.win}))(score(boosted[i]!, result, i))}))
                .filter(({points}) => points > 1e-6).sort((a, b) => b.points - a.points).slice(0, 5)
        }
    }
    let afterUpgrades: Scored | null = null
    if (upgraded) {
        const candidate = describeCandidate('upgrades', upgraded.members, goal, plan, calibration, upgraded.scores)
        const result = await evaluate([candidate], phase++)
        afterUpgrades = result.fights ? score(candidate, result, 0) : null
    }
    return {fights, rivals, current: currentScored, byPower, bySynergy, simulator, afterUpgrades, swaps, upgrades, simulated: cache.size}
}
