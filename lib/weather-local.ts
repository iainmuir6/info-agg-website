// The "My Location" weather card (Iain, 2026-12-09): the reader's own weather, fetched in the browser straight from
// Open-Meteo (free, keyless, CORS-open) and named by BigDataCloud's client-side reverse geocode, so the coordinates
// never reach our server or one of our URLs. This module is pure and client-safe: Open-Meteo's response mapped into
// the same WeatherPayload the ETL's Visual Crossing cities use (so the /scroll and /misc weather cards render it
// unchanged), the place label, and the stored-coordinate and cache parsers. Fetching lives in
// components/use-local-weather.ts. Tested in weather-local.test.ts.
import type { WeatherPayload } from "@/lib/misc-content";

/** The card's title when the reverse geocode has no place. */
export const LOCAL_LABEL = "My Location";

export type Coords = { lat: number; lon: number };

/** Coordinates as stored: 2 decimals (about 1 km), plenty for a forecast. */
export const roundCoord = (n: number) => Math.round(n * 100) / 100;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);

/** The device's stored answer: rounded coordinates, "denied" (never ask again), or null (never asked). */
export function parseGeo(raw: string | null): Coords | "denied" | null {
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(raw);
    if (!isRecord(v)) return null;
    if (v.denied === true) return "denied";
    const lat = num(v.lat);
    const lon = num(v.lon);
    if (lat == null || lon == null || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    return { lat: roundCoord(lat), lon: roundCoord(lon) };
  } catch {
    return null;
  }
}

export const serializeGeo = (g: Coords | "denied") =>
  JSON.stringify(g === "denied" ? { denied: true } : { lat: roundCoord(g.lat), lon: roundCoord(g.lon) });

export const coordKey = (c: Coords) => `${roundCoord(c.lat).toFixed(2)},${roundCoord(c.lon).toFixed(2)}`;

export const OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast";
export const REVERSE_GEOCODE_URL = "https://api.bigdatacloud.net/data/reverse-geocode-client";

export function openMeteoUrl(c: Coords): string {
  const q = new URLSearchParams({
    latitude: String(roundCoord(c.lat)),
    longitude: String(roundCoord(c.lon)),
    current: "temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code,is_day",
    daily: "temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code,sunrise,sunset",
    forecast_days: "5",
    temperature_unit: "fahrenheit",
    wind_speed_unit: "mph",
    timezone: "auto",
  });
  return `${OPEN_METEO_URL}?${q}`;
}

export function reverseGeocodeUrl(c: Coords): string {
  const q = new URLSearchParams({
    latitude: String(roundCoord(c.lat)),
    longitude: String(roundCoord(c.lon)),
    localityLanguage: "en",
  });
  return `${REVERSE_GEOCODE_URL}?${q}`;
}

/** WMO weather code (Open-Meteo) as the Visual Crossing icon slug and conditions string the cards already know.
 *  `day` picks the day or night icon where Visual Crossing has both; daily rows are always day. */
export function wmoToVisualCrossing(code: number | null, day: boolean): { icon: string | null; conditions: string | null } {
  const dn = (base: string) => `${base}-${day ? "day" : "night"}`;
  switch (code) {
    case 0:
    case 1:
      return { icon: dn("clear"), conditions: "Clear" };
    case 2:
      return { icon: dn("partly-cloudy"), conditions: "Partially cloudy" };
    case 3:
      return { icon: "cloudy", conditions: "Overcast" };
    case 45:
    case 48:
      return { icon: "fog", conditions: "Fog" };
    case 51:
    case 53:
    case 55:
      return { icon: "rain", conditions: "Drizzle" };
    case 56:
    case 57:
      return { icon: "rain", conditions: "Freezing drizzle" };
    case 61:
    case 63:
    case 65:
      return { icon: "rain", conditions: "Rain" };
    case 66:
    case 67:
      return { icon: "rain", conditions: "Freezing rain" };
    case 71:
    case 73:
    case 75:
    case 77:
      return { icon: "snow", conditions: "Snow" };
    case 80:
    case 81:
    case 82:
      return { icon: dn("showers"), conditions: "Rain showers" };
    case 85:
    case 86:
      return { icon: dn("snow-showers"), conditions: "Snow showers" };
    case 95:
      return { icon: "thunder-rain", conditions: "Thunderstorm" };
    case 96:
    case 99:
      return { icon: "thunder-rain", conditions: "Thunderstorm with hail" };
    default:
      return { icon: null, conditions: null };
  }
}

/** Open-Meteo's local "2026-12-09T07:08" as Visual Crossing's "07:08:00". */
function clock(v: unknown): string | null {
  const m = /T(\d{2}):(\d{2})/.exec(typeof v === "string" ? v : "");
  return m ? `${m[1]}:${m[2]}:00` : null;
}

const at = (a: unknown, i: number): unknown => (Array.isArray(a) ? a[i] : undefined);

/** Open-Meteo's forecast response as a WeatherPayload. Null when it has no current reading. */
export function mapOpenMeteo(json: unknown, place: string | null): WeatherPayload | null {
  if (!isRecord(json) || !isRecord(json.current)) return null;
  const cur = json.current;
  const daily = isRecord(json.daily) ? json.daily : {};
  const dates = Array.isArray(daily.time) ? daily.time : [];
  const now = wmoToVisualCrossing(num(cur.weather_code), cur.is_day !== 0);
  return {
    resolved_address: place,
    timezone: str(json.timezone),
    current: {
      temp: num(cur.temperature_2m),
      feelslike: num(cur.apparent_temperature),
      humidity: num(cur.relative_humidity_2m),
      windspeed: num(cur.wind_speed_10m),
      conditions: now.conditions,
      icon: now.icon,
      sunrise: clock(at(daily.sunrise, 0)),
      sunset: clock(at(daily.sunset, 0)),
    },
    forecast: dates
      .map((date, i) => {
        if (typeof date !== "string") return null;
        const w = wmoToVisualCrossing(num(at(daily.weather_code, i)), true);
        return {
          date,
          tempmax: num(at(daily.temperature_2m_max, i)),
          tempmin: num(at(daily.temperature_2m_min, i)),
          conditions: w.conditions,
          icon: w.icon,
          precipprob: num(at(daily.precipitation_probability_max, i)),
        };
      })
      .filter((d): d is NonNullable<typeof d> => d !== null)
      .slice(0, 5),
  };
}

/** BigDataCloud's reverse geocode as a city key in the ETL's "City,Region" form ("New York City,NY",
 *  "Airdrie,Scotland"), which the cards split on the comma. US states use their postal code. Null with no place. */
export function placeLabel(json: unknown): string | null {
  if (!isRecord(json)) return null;
  const city = str(json.city) ?? str(json.locality);
  if (!city) return null;
  const code = str(json.principalSubdivisionCode);
  const region = json.countryCode === "US" && code?.startsWith("US-") ? code.slice(3) : str(json.principalSubdivision);
  return region && region !== city ? `${city},${region}` : city;
}

export type LocalWeather = { city: string; data: WeatherPayload; fetchedAt: string };

/** How long a fetched reading is reused in the tab. */
export const LOCAL_WEATHER_TTL_MS = 15 * 60_000;

export type CachedLocalWeather = { key: string; at: number; value: LocalWeather };

/** A cached reading, if it is for these coordinates and still fresh. */
export function parseCached(raw: string | null, key: string, now: number): LocalWeather | null {
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(raw);
    if (!isRecord(v) || v.key !== key || typeof v.at !== "number") return null;
    if (now - v.at < 0 || now - v.at >= LOCAL_WEATHER_TTL_MS) return null;
    const value = v.value;
    if (!isRecord(value) || typeof value.city !== "string" || typeof value.fetchedAt !== "string") return null;
    if (!isRecord(value.data) || !isRecord(value.data.current) || !Array.isArray(value.data.forecast)) return null;
    return value as unknown as LocalWeather;
  } catch {
    return null;
  }
}
