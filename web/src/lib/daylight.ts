/**
 * When the sun rises and sets where you are, for the day dial on Home. The place is the main
 * city of this device's time zone, so nothing is asked and nothing is sent; within a country the
 * times are off by a few minutes. Worked out with NOAA's solar equations.
 */

/** Latitude and longitude of each time zone's city, in degrees (north and east positive). */
const CITIES: Record<string, readonly [number, number]> = {
  'Africa/Cairo': [30.04, 31.24],
  'Africa/Johannesburg': [-26.2, 28.05],
  'Africa/Lagos': [6.52, 3.38],
  'Africa/Nairobi': [-1.29, 36.82],
  'America/Argentina/Buenos_Aires': [-34.6, -58.38],
  'America/Bogota': [4.71, -74.07],
  'America/Chicago': [41.88, -87.63],
  'America/Denver': [39.74, -104.99],
  'America/Los_Angeles': [34.05, -118.24],
  'America/Mexico_City': [19.43, -99.13],
  'America/New_York': [40.71, -74.01],
  'America/Sao_Paulo': [-23.55, -46.63],
  'America/Toronto': [43.65, -79.38],
  'America/Vancouver': [49.28, -123.12],
  'Asia/Dubai': [25.2, 55.27],
  'Asia/Hong_Kong': [22.32, 114.17],
  'Asia/Jerusalem': [31.77, 35.21],
  'Asia/Kolkata': [28.61, 77.21],
  'Asia/Seoul': [37.57, 126.98],
  'Asia/Shanghai': [31.23, 121.47],
  'Asia/Singapore': [1.35, 103.82],
  'Asia/Tokyo': [35.68, 139.69],
  'Australia/Melbourne': [-37.81, 144.96],
  'Australia/Sydney': [-33.87, 151.21],
  'Europe/Amsterdam': [52.37, 4.9],
  'Europe/Athens': [37.98, 23.73],
  'Europe/Berlin': [52.52, 13.41],
  'Europe/Brussels': [50.85, 4.35],
  'Europe/Bucharest': [44.43, 26.1],
  'Europe/Budapest': [47.5, 19.04],
  'Europe/Copenhagen': [55.68, 12.57],
  'Europe/Dublin': [53.35, -6.26],
  'Europe/Helsinki': [60.17, 24.94],
  'Europe/Istanbul': [41.01, 28.98],
  'Europe/Kyiv': [50.45, 30.52],
  'Europe/Lisbon': [38.72, -9.14],
  'Europe/London': [51.51, -0.13],
  'Europe/Madrid': [40.42, -3.7],
  'Europe/Oslo': [59.91, 10.75],
  'Europe/Paris': [48.86, 2.35],
  'Europe/Prague': [50.08, 14.44],
  'Europe/Rome': [41.9, 12.5],
  'Europe/Stockholm': [59.33, 18.07],
  'Europe/Vienna': [48.21, 16.37],
  'Europe/Warsaw': [52.23, 21.01],
  'Europe/Zurich': [47.38, 8.54],
  'Pacific/Auckland': [-36.85, 174.76],
}

/** The sun is on the horizon at this angle from overhead, allowing for the air's bending. */
const HORIZON = 90.833
const RAD = Math.PI / 180

/** Sunrise and sunset as instants. */
export type Daylight = { sunrise: Date; sunset: Date }

export function deviceZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone
}

/**
 * Sunrise and sunset on a local `YYYY-MM-DD` day in `zone`; null for a zone without a city here,
 * or a day on which the sun never rises or never sets.
 */
export function daylight(day: string, zone = deviceZone()): Daylight | null {
  const city = CITIES[zone]
  if (city === undefined) return null
  const [latitude, longitude] = city
  const [year, month, date] = day.split('-').map(Number)
  const midnight = Date.UTC(year, month - 1, date)
  const dayOfYear = (midnight - Date.UTC(year, 0, 1)) / 86_400_000
  const turn = (2 * Math.PI * dayOfYear) / 365
  // Minutes the sundial runs ahead of the clock, and how far north the sun stands.
  const equation =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(turn) -
      0.032077 * Math.sin(turn) -
      0.014615 * Math.cos(2 * turn) -
      0.040849 * Math.sin(2 * turn))
  const declination =
    0.006918 -
    0.399912 * Math.cos(turn) +
    0.070257 * Math.sin(turn) -
    0.006758 * Math.cos(2 * turn) +
    0.000907 * Math.sin(2 * turn) -
    0.002697 * Math.cos(3 * turn) +
    0.00148 * Math.sin(3 * turn)
  const cosine =
    Math.cos(HORIZON * RAD) / (Math.cos(latitude * RAD) * Math.cos(declination)) -
    Math.tan(latitude * RAD) * Math.tan(declination)
  if (cosine < -1 || cosine > 1) return null
  const half = 4 * (Math.acos(cosine) / RAD)
  const noon = 720 - 4 * longitude - equation
  const at = (minutes: number) => new Date(midnight + minutes * 60_000)
  return { sunrise: at(noon - half), sunset: at(noon + half) }
}
