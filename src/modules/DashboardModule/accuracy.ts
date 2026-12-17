import type { LeagueOpponent } from './recommendations'

/** The simulator's guess for one opponent, and how many fights against them were done when it was made */
export interface Prediction {
    expected: number
    win: number
    done: number
}

export interface Outcome {
    mode: 'league' | 'season'
    at: number
    /** points (league) or mojo (season) the simulator expected */
    expected: number
    win: number
    points: number
    won: boolean
}

export interface AccuracyLog {
    league: Record<string, Prediction>
    season: Record<string, Prediction>
    outcomes: Outcome[]
}

export const MAX_OUTCOMES = 500

export const emptyLog = (): AccuracyLog => ({league: {}, season: {}, outcomes: []})

const keep = (outcomes: Outcome[]) => outcomes.slice(-MAX_OUTCOMES)

/**
 * League: each fight done since the last visit is paired with the prediction of that visit,
 * then the predictions are replaced with the current ones.
 */
export const recordLeague = (log: AccuracyLog, opponents: LeagueOpponent[], now: number): AccuracyLog => {
    const league: Record<string, Prediction> = {}
    const outcomes = [...log.outcomes]
    opponents.forEach(({player, match_history, power, sim}) => {
        const history = Object.values(match_history)[0]
        if (!Array.isArray(history)) {return}
        const id = `${player.id_fighter}`
        const done = (history as ({attacker_won?: string, match_points?: unknown} | null)[]).filter(match => match != null)
        const before = log.league[id]
        // fewer fights than before: a new league week with the same opponent
        if (before && done.length > before.done) {
            done.slice(before.done).forEach(match => {
                const points = Number(match!.match_points)
                if (!Number.isNaN(points)) {
                    outcomes.push({mode: 'league', at: now, expected: before.expected, win: before.win, points, won: match!.attacker_won === 'won'})
                }
            })
        }
        if (power !== undefined && sim && !Number.isNaN(sim.win)) {
            league[id] = {expected: power, win: sim.win, done: done.length}
        }
    })
    return {...log, league, outcomes: keep(outcomes)}
}

export const predictSeason = (log: AccuracyLog, opponents: {player: {id_fighter: number | string}, expected?: number, sim?: {win: number}}[]): AccuracyLog => {
    const season: Record<string, Prediction> = {}
    opponents.forEach(({player, expected, sim}) => {
        if (expected !== undefined && !Number.isNaN(expected) && sim && !Number.isNaN(sim.win)) {
            season[`${player.id_fighter}`] = {expected, win: sim.win, done: 0}
        }
    })
    return {...log, season}
}

/** Season: the mojo the game gave for a fight against `id` */
export const recordSeason = (log: AccuracyLog, id: string, mojo: number, now: number): AccuracyLog => {
    const before = log.season[id]
    if (!before || Number.isNaN(mojo)) {return log}
    const {[id]: _, ...season} = log.season
    return {...log, season, outcomes: keep([...log.outcomes, {mode: 'season', at: now, expected: before.expected, win: before.win, points: mojo, won: mojo > 0}])}
}

export interface Accuracy {
    fights: number
    wins: number
    /** sum of the predicted win chances: what `wins` should be */
    predictedWins: number
    points: number
    expectedPoints: number
    /** mean squared error of the win chances: 0 is perfect, 0.25 is a coin toss */
    brier: number
    /** fights the simulator gave at least 90% and were lost */
    surprises: number
}

export const summarize = (outcomes: Outcome[], mode: Outcome['mode']): Accuracy | undefined => {
    const own = outcomes.filter(outcome => outcome.mode === mode)
    if (!own.length) {return undefined}
    const sum = (value: (outcome: Outcome) => number) => own.reduce((total, outcome) => total + value(outcome), 0)
    return {
        fights: own.length,
        wins: sum(({won}) => Number(won)),
        predictedWins: sum(({win}) => win),
        points: sum(({points}) => points),
        expectedPoints: sum(({expected}) => expected),
        brier: sum(({win, won}) => (win - Number(won)) ** 2) / own.length,
        surprises: sum(({win, won}) => Number(win >= 0.9 && !won))
    }
}
