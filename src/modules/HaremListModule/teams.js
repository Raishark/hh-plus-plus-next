// Team planner. What is exact and what is not:
// - a team's power is the game's own: the sum of its girls' stats with this week's blessings (checked: 108 007 = the game's 108 007.22)
// - an element's synergy is the game's rule: the harem part + girls of that element in the team x the bonus per girl
// - the team's fight stats (ego, damage...) also take the hero and other bonuses: only the game shows them, for saved teams

const MODES = {
    // league, season, champions, villains...: the stats the game shows
    classic: row => row.power,
    // labyrinth and the other modes with roles: role blessings count too
    roles: row => row.rolesPower,
}

export const synergiesOf = (girls, elements) => elements.map(({type, name, perGirl, max, harem}) => {
    const count = girls.filter(girl => girl.element === type).length
    return {type, name, count, value: harem + Math.min(count * perGirl, max)}
})

const describe = (girls, plan, score) => ({
    girls,
    power: Math.round(girls.reduce((total, girl) => total + score(girl), 0)),
    synergies: synergiesOf(girls, plan.elements),
})

// the strongest team, and the strongest with as many girls of each element as possible (for its synergy)
export const planTeams = (rows, plan, mode = 'classic') => {
    const score = MODES[mode]
    const size = plan.size || 7
    const ranked = [...rows].sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name))
    const best = describe(ranked.slice(0, size), plan, score)
    const byElement = plan.elements.map(({type}) => {
        const own = ranked.filter(row => row.element === type).slice(0, size)
        const rest = ranked.filter(row => !own.includes(row)).slice(0, size - own.length)
        return {element: type, ...describe([...own, ...rest], plan, score)}
    }).filter(({synergies, element}) => synergies.find(({type}) => type === element).count > 1)
    return {best, byElement}
}

// a saved team as the planner sees it; girls HH++ has not seen are counted as missing
export const savedTeam = (team, rows, plan, mode = 'classic') => {
    const girls = team.girls.map(id => rows.find(row => row.id === `${id}`)).filter(Boolean)
    return {...describe(girls, plan, MODES[mode]), id: team.id, modes: team.modes, gamePower: team.power, caracs: team.caracs, missing: team.girls.length - girls.length}
}

// what changes from one team to another: power and each synergy that moves
export const difference = (team, other) => ({
    power: team.power - other.power,
    synergies: team.synergies.map((synergy, index) => ({...synergy, change: synergy.value - other.synergies[index].value}))
        .filter(({change}) => Math.abs(change) > 1e-9),
})

// A team's fight stats. The game works them out on its server (the team editor asks for them), so this is an estimate:
// fitted on real teams, stat = (hero part + team power part + a constant) x (1 + its synergy). The constant is
// calibrated on the saved teams, and the error is measured on them leaving each one out (checked on 3 teams:
// damage 0,02 %, ego 0,22 %, defence 0,32 %, harmony 2,8 %, which has a part still unexplained)
const STATS = {
    damage: {synergy: 'darkness', base: (hero, power) => hero.carac1 + power / 4},
    ego: {synergy: 'nature', base: (hero, power) => hero.endurance + 2 * power},
    defense: {synergy: 'light', base: (hero, power) => hero.secondary_caracs_sum / 4 + power / 8},
    chance: {synergy: 'psychic', base: hero => hero.chance},
}

export const calibrate = plan => {
    const teams = (plan.teams || []).filter(({caracs, synergies}) => caracs && synergies)
    if (!plan.hero || !teams.length) {return null}
    return Object.fromEntries(Object.entries(STATS).map(([stat, {synergy, base}]) => {
        const residuals = teams.map(team => team.caracs[stat] / (1 + team.synergies[synergy]) - base(plan.hero, team.power))
        const mean = values => values.reduce((total, value) => total + value, 0) / values.length
        const errors = teams.length > 1 ? teams.map((team, index) => {
            const constant = mean(residuals.filter((_, other) => other !== index))
            return Math.abs((base(plan.hero, team.power) + constant) * (1 + team.synergies[synergy]) / team.caracs[stat] - 1)
        }) : []
        return [stat, {constant: mean(residuals), error: errors.length ? Math.max(...errors) : null}]
    }))
}

export const estimateStats = (team, plan, calibration) => calibration && Object.fromEntries(Object.entries(STATS).map(([stat, {synergy, base}]) => {
    const value = team.synergies.find(({type}) => type === synergy)?.value || 0
    return [stat, Math.round((base(plan.hero, team.power) + calibration[stat].constant) * (1 + value))]
}))