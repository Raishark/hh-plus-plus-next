import { lsKeys } from '../common/Constants'
import Helpers from '../common/Helpers'

/** what the game marks on a button (`reward` = something to claim, `action`, `new`…) and when HH++ saw it */
export type RewardFlags = Record<string, {state: string, at: number}>

/** Each page marks only its own buttons: keep the last state seen of each one, whatever the page */
export const mergeFlags = (stored: RewardFlags, seen: Record<string, string>, now: number): RewardFlags => ({
    ...stored,
    ...Object.fromEntries(Object.entries(seen).map(([key, state]) => [key, {state: `${state}`, at: now}]))
})

/** Reads the game's `notificationData` on every page, without requests */
class RewardFlagsCollector {
    static collect () {
        Helpers.defer(() => {
            const {notificationData, server_now_ts: now} = window as unknown as {notificationData?: Record<string, string>, server_now_ts?: number}
            if (!notificationData || typeof notificationData !== 'object' || !now) {return}
            Helpers.lsSet(lsKeys.REWARD_FLAGS, mergeFlags(Helpers.lsGet(lsKeys.REWARD_FLAGS) ?? {}, notificationData, now))
        })
    }
}

export default RewardFlagsCollector
