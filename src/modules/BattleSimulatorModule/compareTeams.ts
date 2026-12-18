import League from './League'
import SimHelpers, { yieldToPage } from './SimHelpers'
import Simulator from './Simulator'

interface Skills {
    skills?: Record<string, {skill?: {percentage_value?: unknown}} | undefined>
}

/** What the simulator needs of a team, as the game provides it */
export interface Team {
    id_team: number
    caracs: {ego: number, damage: number, defense: number, chance: number}
    theme_elements: {type: string, ico_url: string, flavor: string}[]
    synergies: {element: {type: string}, bonus_multiplier: number, team_bonus_per_girl: number}[]
    girls: (Skills & {ico?: string})[]
}

interface GameTeam extends Omit<Team, 'caracs' | 'id_team'> {
    id_team: number | null
    slot_index: number
    caracs?: Team['caracs']
}

export interface Rival {
    player: {damage: number, defense: number, total_ego: number, remaining_ego?: number, team: Team}
    /** fights left against this opponent */
    remaining: number
}

const ATTACK_SKILL = 9
const DEFENCE_SKILL = 10

/** Keeps only what's needed of `teams_data`, which is too big for the storage */
export const extractTeams = (teamsData: Record<string, GameTeam>): Team[] =>
    Object.values(teamsData)
        .filter(({id_team, caracs, girls}) => id_team && caracs && girls?.length)
        .sort((a, b) => a.slot_index - b.slot_index)
        .map(({id_team, caracs, theme_elements, synergies, girls}) => ({
            id_team: id_team!,
            caracs: caracs!,
            theme_elements: theme_elements.map(({type, ico_url, flavor}) => ({type, ico_url, flavor})),
            synergies: synergies.map(({element: {type}, bonus_multiplier, team_bonus_per_girl}) => ({element: {type}, bonus_multiplier, team_bonus_per_girl})),
            girls: girls.map(({skills, ico}, i) => ({
                ...(i ? {} : {ico}),
                skills: Object.fromEntries([ATTACK_SKILL, DEFENCE_SKILL].filter(id => skills?.[id]).map(id => {
                    const value = Number(skills![id]!.skill?.percentage_value)
                    // the simulator would take it as 0 and the comparison would be wrong without notice
                    if (Number.isNaN(value)) {throw new Error(`unknown format of skill ${id}`)}
                    return [id, {skill: {percentage_value: value}}]
                }))
            }))
        }))

const types = ({theme_elements}: Team) => theme_elements.map(({type}) => type)

/** The game shows the stats of the opponents as they are against the current team: domination, and defence lowered by the sun synergy */
export const adjustRival = (player: Rival['player'], current: Team, team: Team): Rival['player'] => {
    const against = (own: Team) => ({
        bonuses: SimHelpers.calculateDominationBonuses(types(own), types(player.team)).opponent,
        defence: 1 - SimHelpers.findBonusFromSynergies(own.synergies, 'sun')
    })
    const before = against(current)
    const after = against(team)
    const ego = (1 + after.bonuses.ego) / (1 + before.bonuses.ego)
    return {
        ...player,
        damage: Math.round(player.damage * (1 + after.bonuses.attack) / (1 + before.bonuses.attack)),
        defense: Math.round(player.defense * after.defence / before.defence),
        total_ego: Math.round((player.remaining_ego || player.total_ego) * ego),
        remaining_ego: 0
    }
}

/** each opponent: its theme, its fights left, and each team's expected points and chance of winning one fight */
export interface RivalResult {index: number, theme: string[], remaining: number, points: number[], wins: number[]}

/** Total expected points (and wins) of each team in all the fights left, in the same order as `teams` */
export const compareTeams = async (
    teams: Team[],
    {team: current, hasAME}: {team: Team, hasAME?: boolean},
    rivals: Rival[],
    onProgress: (done: number, total: number) => void
): Promise<{points: number[], wins: number[], fights: number, rivals: RivalResult[]}> => {
    const totals = teams.map(() => 0)
    const winTotals = teams.map(() => 0)
    const results: RivalResult[] = []
    let fights = 0
    let done = 0
    let lastBreak = performance.now()
    for (const [index, {player, remaining}] of rivals.entries()) {
        const expected: number[] = []
        const wins: number[] = []
        for (const team of teams) {
            const fight = new League(true, {team, hasAME}, {player: adjustRival(player, current, team)}).extract()
            const {points, win} = new Simulator({...fight, logging: false, preSim: false}).run() as {points: Record<string, number>, win: number}
            expected.push(Number.isNaN(win) ? win : Object.entries(points).reduce((sum, [value, chance]) => sum + Number(value) * chance, 0))
            wins.push(win)
            onProgress(++done, rivals.length * teams.length)
            // scheduler.yield lets clicks through but not the page's timers (checked in the game: they waited until the end);
            // every 50 ms a real break, so the game's own countdowns keep running
            if (performance.now() - lastBreak > 50) {
                await new Promise(resolve => setTimeout(resolve))
                lastBreak = performance.now()
            } else {
                await yieldToPage()
            }
        }
        // without result for one team, the opponent is left out for all of them
        if (expected.some(Number.isNaN)) {continue}
        expected.forEach((points, i) => {totals[i]! += points * remaining})
        wins.forEach((win, i) => {winTotals[i]! += win * remaining})
        results.push({index, theme: types(player.team), remaining, points: expected, wins})
        fights += remaining
    }
    return {points: totals, wins: winTotals, fights, rivals: results}
}
