// The result of each state takes SIZE numbers of a shared array: the probability of each number of points
// (3-13 when losing, 15-25 when winning) and the average turns. Long fights go through ~100k states,
// creating an object for each one is what made the league slow.
const FIRST_WIN = 15
const TURNS = 26
const SIZE = 27
const MAX_TURNS = 50 // avoid a stack overflow

class Simulator {
    constructor({player, opponent, logging, preSim}) {
        this.player = player
        this.opponent = opponent
        this.logging = logging
        this.preSim = preSim
    }

    run () {
        if (this.logging) {
            console.log('Running simulation against', this.opponent.name)
            console.groupCollapsed('Player')
            console.dir({...this.player})
            console.groupEnd()
            console.groupCollapsed(this.opponent.name)
            console.dir({...this.opponent})
            console.groupEnd()
        }

        const setup = x => {
            x.critMultiplier = 2 + x.bonuses.critDamage
            x.hp = Math.ceil(x.hp)
        }

        setup(this.player)
        setup(this.opponent)

        this.cache = []
        this.damages = []
        this.results = new Float64Array(SIZE * 1024)
        this.states = 0
        this.runs = 0

        let result
        try {
            // start simulation from player's turn
            const start = this.playerTurn(this.player.hp, this.opponent.hp, 0)
            result = this.results.slice(start, start + SIZE)
        } catch (error) {
            if (this.logging) console.log(`An error occurred during the simulation against ${this.opponent.name}`, error)
            return {
                points: [],
                win: Number.NaN,
                loss: Number.NaN,
                avgTurns: Number.NaN,
                scoreClass: 'minus'
            }
        }

        const ret = {points: {}, win: 0, loss: 0, avgTurns: result[TURNS]}
        result.subarray(0, TURNS).forEach((probability, point) => {
            if (!probability) {return}
            ret.points[point] = probability
            ret[point >= FIRST_WIN ? 'win' : 'loss'] += probability
        })
        const sum = ret.win + ret.loss
        ret.win /= sum
        ret.loss /= sum
        ret.scoreClass = ret.win>0.9?'plus':ret.win<0.5?'minus':'close'

        if (this.logging) {console.log(`Ran ${this.runs} simulations against ${this.opponent.name}; aggregated win chance: ${ret.win * 100}%, average turns: ${ret.avgTurns}`)}

        if (this.preSim) {
            if (ret.win <= 0) ret.impossible = true
            if (ret.loss <= 0) ret.guaranteed = true
        }

        return ret
    }

    getAttacks(x, turn) {
        const dmg = Math.max(0, x.atk*(x.atkMult ** turn) - x.def*(x.defMult ** turn))

        return [[1 - x.critchance, dmg], [x.critchance, dmg * x.critMultiplier]].map(([probability, damage]) => ({
            probability,
            damage: Math.ceil(damage),
            heal: Math.ceil(damage * x.bonuses.healOnHit)
        }))
    }

    newResult() {
        const start = SIZE * this.states++
        if (start + SIZE > this.results.length) {
            const larger = new Float64Array(this.results.length * 2)
            larger.set(this.results)
            this.results = larger
        }
        return start
    }

    // the player's attack and the opponent's answer. Returns where the result starts in `results`
    playerTurn(playerHP, opponentHP, turns) {
        turns += 1
        if (turns > MAX_TURNS) throw new Error()

        // by turn, because atkMult and defMult scale with it
        const cache = this.cache[turns] ??= new Map()
        const numericKey = playerHP * (this.opponent.hp + 1) + opponentHP
        const cacheKey = numericKey <= Number.MAX_SAFE_INTEGER ? numericKey : `${playerHP}|${opponentHP}`
        const cachedResult = cache.get(cacheKey)
        if (cachedResult !== undefined) return cachedResult

        const {player, opponent} = this
        const [playerAttacks, opponentAttacks] = this.damages[turns] ??= [this.getAttacks(player, turns), this.getAttacks(opponent, turns)]
        const result = this.newResult()

        for (const attack of playerAttacks) {
            const opponentLeft = opponentHP - attack.damage
            const playerHealed = Math.min(playerHP + attack.heal, player.hp)

            if (opponentLeft <= 0) {
                this.results[result + FIRST_WIN + Math.ceil(10 * playerHealed / player.hp)] += attack.probability
                this.runs += 1
                continue
            }

            for (const answer of opponentAttacks) {
                const probability = attack.probability * answer.probability
                const playerLeft = playerHealed - answer.damage
                const opponentHealed = Math.min(opponentLeft + answer.heal, opponent.hp)

                if (playerLeft <= 0) {
                    this.results[result + 3 + Math.ceil(10 * (opponent.hp - opponentHealed) / opponent.hp)] += probability
                    this.runs += 1
                    continue
                }

                const next = this.playerTurn(playerLeft, opponentHealed, turns)
                const {results} = this // after the call, which may have replaced it
                for (let i = 0; i < SIZE; i++) {
                    results[result + i] += probability * results[next + i]
                }
            }
        }

        // count player's turn
        this.results[result + TURNS] += 1
        cache.set(cacheKey, result)

        return result
    }
}

export default Simulator
window.HHPlusPlus.Simulator = Simulator
