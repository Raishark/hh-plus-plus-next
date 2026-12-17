import { estimateStats } from '../HaremListModule/teams'
import { girlScore, type Goal, type TeamGirl } from './strategy'

/**
 * Lineups that aim at each synergy, not only at the strongest girls. What is exact and what is not, checked on 3 saved teams:
 * - an element's synergy is the game's own rule: the harem part + girls of that element in the team x the bonus per girl, each part capped
 * - darkness, light, nature and psychic raise attack, defence, ego and harmony; fire, stone, sun and water act only in the fight
 *   (critical damage, critical chance, the opponent's defence lowered, healing on hit), so the team's shown stats don't have them
 * - an element with 3 girls or more is the team's theme, which gives the dominance bonus against some elements (seen on 3 teams)
 * - attack, ego and defence of a team that is not saved are the team planner's calibrated estimate
 */

export interface SynergyRule {type: string, name: string, perGirl: number, max: number, harem: number}
export interface TeamPlanData {size?: number, elements: SynergyRule[], hero?: Record<string, number>}

/** the stat each element moves on the team's sheet; the others act during the fight */
export const SHEET_ELEMENT: Record<string, string> = {darkness: 'damage', nature: 'ego', light: 'defense', psychic: 'chance'}
export const FIGHT_ELEMENT: Record<string, string> = {fire: 'critDamage', stone: 'critChance', sun: 'defenceDown', water: 'healOnHit'}
export const THEME_SIZE = 3

export const synergyOf = (rule: SynergyRule, count: number) => rule.harem + Math.min(count * rule.perGirl, rule.max)

export const themeOf = (members: TeamGirl[]) => {
    const counts: Record<string, number> = {}
    members.forEach(({element}) => {counts[element] = (counts[element] ?? 0) + 1})
    return Object.entries(counts).filter(([, count]) => count >= THEME_SIZE).map(([element]) => element).sort()
}

export interface Candidate {
    /** what the lineup aims at: `power`, or an element whose synergy it raises */
    aim: string
    ids: string[]
    members: TeamGirl[]
    power: number
    synergies: Record<string, number>
    counts: Record<string, number>
    theme: string[]
    /** attack, ego, defence and harmony: estimates, only with a calibration */
    stats: Record<string, number> | null
}

export const describeCandidate = (aim: string, members: TeamGirl[], goal: Goal, plan: TeamPlanData, calibration?: Record<string, {constant: number}> | null, scores?: Map<string, number>): Candidate => {
    const counts: Record<string, number> = {}
    members.forEach(({element}) => {counts[element] = (counts[element] ?? 0) + 1})
    const power = members.reduce((total, girl) => total + (scores?.get(girl.id) ?? girlScore(girl, goal)), 0)
    const synergies = Object.fromEntries(plan.elements.map(rule => [rule.type, synergyOf(rule, counts[rule.type] ?? 0)]))
    const stats = plan.hero && calibration && !goal.startsWith('roles')
        ? estimateStats({power, synergies: plan.elements.map(({type}) => ({type, value: synergies[type]}))}, plan, calibration) as Record<string, number>
        : null
    return {aim, ids: members.map(({id}) => id), members, power, synergies, counts, theme: themeOf(members), stats}
}

/**
 * The strongest lineup, and for each element the strongest lineups with 3 (a theme), 5 and as many girls of it as fit:
 * each one gives up some power for that element's synergy. Duplicates are dropped.
 */
export const buildCandidates = (girls: TeamGirl[], goal: Goal, plan: TeamPlanData, calibration?: Record<string, {constant: number}> | null, scores?: Map<string, number>) => {
    const size = plan.size || 7
    const score = (girl: TeamGirl) => scores?.get(girl.id) ?? girlScore(girl, goal)
    const ranked = [...girls].sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name))
    const seen = new Set<string>()
    const candidates: Candidate[] = []
    const add = (aim: string, members: TeamGirl[]) => {
        const key = members.map(({id}) => id).sort().join(',')
        if (members.length < size || seen.has(key)) {return}
        seen.add(key)
        candidates.push(describeCandidate(aim, members, goal, plan, calibration, scores))
    }
    add('power', ranked.slice(0, size))
    plan.elements.forEach(({type}) => {
        const own = ranked.filter(girl => girl.element === type)
        new Set([THEME_SIZE, 5, size]).forEach(count => {
            if (own.length < count) {return}
            const chosen = own.slice(0, count)
            add(type, [...chosen, ...ranked.filter(girl => !chosen.includes(girl)).slice(0, size - count)])
        })
    })
    return candidates
}

/** What a lineup changes from another: power, each synergy, the theme and the estimated stats */
export const compareCandidates = (candidate: Candidate, other: Candidate) => ({
    power: candidate.power / (other.power || 1) - 1,
    synergies: Object.entries(candidate.synergies).map(([type, value]) => ({type, value, change: value - (other.synergies[type] ?? 0)}))
        .filter(({change}) => Math.abs(change) > 1e-9),
    themeGained: candidate.theme.filter(element => !other.theme.includes(element)),
    themeLost: other.theme.filter(element => !candidate.theme.includes(element)),
    stats: candidate.stats && other.stats ? Object.fromEntries(Object.keys(candidate.stats).map(stat => [stat, candidate.stats![stat]! / (other.stats![stat] || 1) - 1])) : null,
})

/**
 * What each girl brings to a lineup: the lineup minus her, with the strongest girl left out in her place.
 * The difference covers her power and what her element does to the synergies and the theme.
 */
export const contributions = (candidate: Candidate, girls: TeamGirl[], goal: Goal, plan: TeamPlanData, calibration?: Record<string, {constant: number}> | null) => {
    const outside = girls.filter(girl => !candidate.ids.includes(girl.id)).sort((a, b) => girlScore(b, goal) - girlScore(a, goal))
    const bench = outside[0]
    if (!bench) {return []}
    return candidate.members.map(member => {
        const without = describeCandidate(candidate.aim, candidate.members.map(girl => girl === member ? bench : girl), goal, plan, calibration)
        return {girl: member, replacement: bench, ...compareCandidates(candidate, without)}
    })
}
