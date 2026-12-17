/** The resources the plan shares out: gold, XP (books), affection (gifts) and the gems of each element */
export type Budget = Record<string, number>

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
}

export interface PlannedAction extends Action {
    /** power per share of what you have: the higher, the better the deal */
    score: number
    /** the resource it uses the most of, compared with what you have */
    main: string
}

type Row = {id: string, name: string, element: string, level: number, levelCap: number, levelGain: number, xpToCap: number,
    starsGain: number, affToMax: number, goldToStars: number, awakenGain: number, awakenXp: number, awakenGems: number | null}

/** Every upgrade still open in the harem, with its game cost and its estimated gain (from HaremListModule rows) */
export const buildActions = (rows: Row[]): Action[] => rows.flatMap(row => {
    const base = {id: row.id, name: row.name, element: row.element}
    const actions: Action[] = []
    if (row.levelGain > 0 && row.xpToCap > 0) {actions.push({...base, kind: 'level', gain: row.levelGain, cost: {xp: row.xpToCap}})}
    if (row.starsGain > 0 && row.goldToStars > 0) {actions.push({...base, kind: 'stars', gain: row.starsGain, cost: {gold: row.goldToStars, ...row.affToMax > 0 ? {affection: row.affToMax} : {}}})}
    // an awakening whose gem cost HH++ has not seen yet is left out: it can't be weighed
    if (row.awakenGain > 0 && row.awakenGems) {actions.push({...base, kind: 'awaken', gain: row.awakenGain, cost: {[`gems_${row.element}`]: row.awakenGems, ...row.awakenXp > 0 ? {xp: row.awakenXp} : {}}})}
    return actions
})

/**
 * One plan for the whole account: each upgrade is weighed by its gain over the share of each resource it takes
 * (a resource you have little of is expensive), then the best ones are taken while what you have lasts.
 * So the harem never gets advice to spend what another upgrade needs more.
 */
export const planActions = (actions: Action[], budget: Budget, limit = 10) => {
    const share = (cost: Record<string, number>) => Object.entries(cost).reduce((total, [key, amount]) => total + amount / Math.max(budget[key] ?? 0, 0), 0)
    const weighed: PlannedAction[] = actions.map(action => {
        const main = Object.entries(action.cost).sort((a, b) => b[1] / (budget[b[0]] || 0) - a[1] / (budget[a[0]] || 0))[0]?.[0] ?? ''
        const total = share(action.cost)
        return {...action, main, score: Number.isFinite(total) && total > 0 ? action.gain / total : 0}
    }).filter(({score}) => score > 0)
        .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))

    const left: Budget = {...budget}
    const chosen: PlannedAction[] = []
    // the best deal that can't be paid yet, and what it lacks: what to save for
    let saveFor: {action: PlannedAction, missing: Record<string, number>} | null = null
    // no order between a girl's upgrades is needed: an awakening only exists at her level cap, where levelling has nothing left
    for (const action of weighed) {
        const missing = Object.fromEntries(Object.entries(action.cost).filter(([key, amount]) => amount > (left[key] ?? 0)).map(([key, amount]) => [key, amount - (left[key] ?? 0)]))
        if (Object.keys(missing).length) {
            saveFor = saveFor ?? {action, missing}
            continue
        }
        Object.entries(action.cost).forEach(([key, amount]) => {left[key] = (left[key] ?? 0) - amount})
        chosen.push(action)
    }
    const used = Object.fromEntries(Object.keys(budget).map(key => [key, (budget[key] ?? 0) - (left[key] ?? 0)]))
    return {
        actions: chosen.slice(0, limit),
        count: chosen.length,
        gain: chosen.reduce((total, {gain}) => total + gain, 0),
        used,
        left,
        saveFor,
    }
}
