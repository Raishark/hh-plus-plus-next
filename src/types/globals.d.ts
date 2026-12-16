declare module '*.lazy.scss' {
    const styles: import('../common/lazyStyle').LazyStyle
    export default styles
}

interface GameEnergy {
    amount: number
    max_regen_amount: number
    max_amount: number
    seconds_per_point: number
}

interface GameHero {
    energies: Record<string, GameEnergy | undefined>
}

interface GameTimer {
    format_time_short(seconds: number): string
}

interface Window {
    server_now_ts: number
    Hero?: GameHero
    shared?: {Hero: GameHero, timer: GameTimer}
}
