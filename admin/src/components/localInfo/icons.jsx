// src/components/localInfo/icons.jsx
//
// The one map from a Local info icon key (CAPTURE_ICONS in
// shared/localInfo.js, migration 350) to its picture, and LocalInfoIcon, which
// every place that draws an entry or a capture uses: the calendar's day cells,
// the day window and the list (ItemRow), the Captures window, the dashboard
// widget and Today's week. Weather is drawn by its condition (WeatherIcon, by
// the day's weather code); anything else by its capture's icon, else its
// kind's (iconFor()). A typed-in entry has no capture, so it shows its kind's.
import {
  CalendarDays, Music, Trophy, Drama, Clapperboard, Store, FerrisWheel, PartyPopper, Sparkles,
  UtensilsCrossed, TreePine, School, Presentation, CalendarHeart, Flag, Footprints, Users,
  TrafficCone, Construction, Ban, Car, TrainFront, Bus, Hand,
  AlertTriangle, Megaphone, Siren, Flame, Waves, ZapOff, CloudLightning, Snowflake, CloudSun,
} from 'lucide-react'
import { iconFor } from '@shared/localInfo.js'
import { WeatherIcon } from './weather'

export const ICON_COMPONENTS = {
  event: CalendarDays, music: Music, sport: Trophy, theatre: Drama, film: Clapperboard,
  market: Store, festival: FerrisWheel, party: PartyPopper, fireworks: Sparkles, food: UtensilsCrossed,
  christmas: TreePine, school: School, conference: Presentation, holiday: CalendarHeart, parade: Flag,
  race: Footprints, crowd: Users,
  traffic: TrafficCone, roadworks: Construction, closure: Ban, congestion: Car, trains: TrainFront,
  buses: Bus, strike: Hand,
  warning: AlertTriangle, protest: Megaphone, police: Siren, fire: Flame, flood: Waves, power: ZapOff,
  storm: CloudLightning, snow: Snowflake,
}

/** The picture for one icon key; an unknown key draws the events calendar. */
export function IconByKey({ iconKey, className }) {
  const Icon = ICON_COMPONENTS[iconKey] || CalendarDays
  return <Icon className={className} aria-hidden="true" />
}

/**
 * What an entry (`item`), a capture (`source`) or a kind with an icon key
 * (`kind` + `iconKey`, the capture form's picker) shows. A weather entry is
 * its day's condition; a weather capture, or a weather entry typed in with
 * no condition, the weather kind's picture.
 */
export function LocalInfoIcon({ item, source, iconKey, kind, className }) {
  const x = item || source || { kind, icon: iconKey }
  if (x.kind === 'weather') {
    const code = item?.data?.weather_code
    return code != null
      ? <WeatherIcon code={code} className={className} />
      : <CloudSun className={className} aria-hidden="true" />
  }
  return <IconByKey iconKey={iconFor(x)} className={className} />
}
