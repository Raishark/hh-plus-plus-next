import { lsKeys } from '../common/Constants'
import Helpers from '../common/Helpers'

class EventVillainsCollector {
    static collect() {
        Helpers.defer(() => {
            EventVillainsCollector.clean()
            if (Helpers.hasSearch('tab=event')) {
                EventVillainsCollector.collectFromEvent(lsKeys.EVENT_TIME, lsKeys.EVENT_VILLAINS)
            }
            if (Helpers.hasSearch('tab=mythic_event')) {
                EventVillainsCollector.collectFromEvent(lsKeys.MYTHIC_EVENT_TIME, lsKeys.MYTHIC_EVENT_VILLAINS)
            }
            if (Helpers.isCurrentPage('love-raids')) {
                EventVillainsCollector.collectFromRaids()
            }
        })
    }

    static clean() {
        const {server_now_ts} = window
        const eventEndTime = parseInt(Helpers.lsGetRaw(lsKeys.EVENT_TIME)) || 0
        const mythicEventEndTime = parseInt(Helpers.lsGetRaw(lsKeys.MYTHIC_EVENT_TIME)) || 0

        if (server_now_ts > eventEndTime) {
            Helpers.lsRm(lsKeys.EVENT_VILLAINS)
            Helpers.lsRm(lsKeys.EVENT_TIME)
        }
        if (server_now_ts > mythicEventEndTime) {
            Helpers.lsRm(lsKeys.MYTHIC_EVENT_VILLAINS)
            Helpers.lsRm(lsKeys.MYTHIC_EVENT_TIME)
        }
    }

    static collectFromEvent(eventTimeKey, eventVillainsKey) {
        const {event_girls, id_event, event_data: {seconds_until_event_end}, server_now_ts} = window
        const eventEndTime = server_now_ts + seconds_until_event_end
        Helpers.lsSetRaw(eventTimeKey, eventEndTime)

        const eventTrolls = []
        event_girls.forEach(girl => {
            const {id_girl, source, source_list} = girl
            const cur_source = source_list?.event_troll?.find(event => event.group.id == id_event) || source
            if (cur_source.name !== 'event_troll') {return}

            const sourceUrl = cur_source.anchor_source.url
            const matches = sourceUrl.match(/id_opponent=([0-9]+)/)
            if (matches) {
                const troll = matches[1]
                eventTrolls.push({id: `${id_girl}`, troll})
            }
        })
        Helpers.lsSet(eventVillainsKey, eventTrolls)
        EventVillainsCollector.collectProgress(eventEndTime)
    }

    // the dashboard's events card: girls won and shards, as the event page gives them
    static collectProgress(end) {
        const {event_girls, event_data, server_now_ts} = window
        const tab = new URLSearchParams(location.search).get('tab')
        if (!tab || !Array.isArray(event_girls)) {return}
        const owned = girl => !!girl.own || Number(girl.shards) >= 100
        const progress = Object.fromEntries(Object.entries(Helpers.lsGet(lsKeys.EVENT_PROGRESS) || {}).filter(([, event]) => event.end > server_now_ts))
        progress[tab] = {
            name: event_data?.event_name?.trim(),
            end,
            total: event_girls.length,
            owned: event_girls.filter(owned).length,
            shards: event_girls.filter(girl => !owned(girl)).reduce((total, girl) => total + (Number(girl.shards) || 0), 0),
            // the game's own explanation when you can't take part
            blocked: event_data?.can_participate === false ? String(event_data.participation_info || '').trim() : undefined,
        }
        Helpers.lsSet(lsKeys.EVENT_PROGRESS, progress)
    }

    static collectFromRaids() {
        const {server_now_ts} = window

        const raids = love_raids.map(raid => {
            return {
                id_raid: raid.id_raid,
                id_girl: raid.id_girl,
                start: server_now_ts + (raid?.seconds_until_event_start || 0),
                end: server_now_ts + (raid?.seconds_until_event_end || (raid.seconds_until_event_start + raid.event_duration_seconds)),
                type: raid.raid_module_type,
                subtype: raid?.raid_module_pk || 0,
                // for the raids card of the dashboard
                name: raid.girl_data?.name,
                event: raid.event_name?.trim(),
                mega: !!raid.is_mega_raid,
                owned: !!(raid.all_is_owned || raid.girl_data?.own || raid.girl_data?.shards >= 100),
                shards: Number(raid.girl_data?.shards) || 0,
                shardsLeft: raid.tranche_data?.shards_left,
                shardsTotal: raid.tranche_data?.total_shards
            }
        })
        Helpers.lsSet(lsKeys.RAIDS, raids)
    }
}

export default EventVillainsCollector
