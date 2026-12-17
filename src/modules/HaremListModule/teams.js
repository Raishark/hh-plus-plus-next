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
    return {...describe(girls, plan, MODES[mode]), id: team.id, modes: team.modes, gamePower: team.power, missing: team.girls.length - girls.length}
}

// what changes from one team to another: power and each synergy that moves
export const difference = (team, other) => ({
    power: team.power - other.power,
    synergies: team.synergies.map((synergy, index) => ({...synergy, change: synergy.value - other.synergies[index].value}))
        .filter(({change}) => Math.abs(change) > 1e-9),
})
