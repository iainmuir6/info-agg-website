import assert from "node:assert/strict";
import { test } from "node:test";
import {
  coordKey,
  LOCAL_WEATHER_TTL_MS,
  mapOpenMeteo,
  openMeteoUrl,
  parseCached,
  parseGeo,
  placeLabel,
  reverseGeocodeUrl,
  serializeGeo,
  wmoToVisualCrossing,
} from "@/lib/weather-local";

// A real Open-Meteo response for lower Manhattan (2026-12-09), trimmed to the fields asked for.
const NYC = {
  latitude: 40.710335,
  longitude: -73.99308,
  timezone: "America/New_York",
  current: {
    time: "2026-12-09T11:15",
    interval: 900,
    temperature_2m: 47.1,
    apparent_temperature: 41.4,
    relative_humidity_2m: 64,
    wind_speed_10m: 6.0,
    weather_code: 0,
    is_day: 1,
  },
  daily: {
    time: ["2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"],
    temperature_2m_max: [50.4, 48.4, 46.8, 46.6, 48.0],
    temperature_2m_min: [33.9, 33.0, 41.7, 39.9, 39.1],
    precipitation_probability_max: [0, 19, 45, 0, 4],
    weather_code: [3, 3, 51, 3, 3],
    sunrise: ["2026-12-09T07:08", "2026-12-10T07:08", "2026-12-11T07:09", "2026-12-12T07:10", "2026-12-13T07:11"],
    sunset: ["2026-12-09T16:28", "2026-12-10T16:28", "2026-12-11T16:28", "2026-12-12T16:28", "2026-12-13T16:28"],
  },
};

test("Open-Meteo maps into the Visual Crossing payload the cards render", () => {
  const p = mapOpenMeteo(NYC, "New York City,NY");
  assert.ok(p);
  assert.equal(p.resolved_address, "New York City,NY");
  assert.equal(p.timezone, "America/New_York");
  assert.deepEqual(p.current, {
    temp: 47.1,
    feelslike: 41.4,
    humidity: 64,
    windspeed: 6,
    conditions: "Clear",
    icon: "clear-day",
    sunrise: "07:08:00",
    sunset: "16:28:00",
  });
  assert.equal(p.forecast.length, 5);
  assert.deepEqual(p.forecast[0], { date: "2026-12-09", tempmax: 50.4, tempmin: 33.9, conditions: "Overcast", icon: "cloudy", precipprob: 0 });
  assert.equal(p.forecast[2].icon, "rain");
  assert.equal(p.forecast[2].conditions, "Drizzle");
});

test("night, missing fields and a bad response", () => {
  const night = mapOpenMeteo({ ...NYC, current: { ...NYC.current, is_day: 0, weather_code: 2 } }, null);
  assert.equal(night?.current.icon, "partly-cloudy-night");
  assert.equal(night?.resolved_address, null);
  const bare = mapOpenMeteo({ current: { temperature_2m: 70 } }, null);
  assert.deepEqual(bare?.forecast, []);
  assert.equal(bare?.current.sunrise, null);
  assert.equal(bare?.current.humidity, null);
  assert.equal(mapOpenMeteo({ error: true, reason: "x" }, null), null);
  assert.equal(mapOpenMeteo(null, null), null);
});

test("every WMO code lands on an icon the cards have a glyph and sky for", () => {
  const known = new Set([
    "clear-day", "clear-night", "partly-cloudy-day", "partly-cloudy-night", "cloudy", "fog", "rain", "showers-day",
    "showers-night", "snow", "snow-showers-day", "snow-showers-night", "thunder-rain",
  ]);
  for (const code of [0, 1, 2, 3, 45, 48, 51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 99]) {
    for (const day of [true, false]) {
      const w = wmoToVisualCrossing(code, day);
      assert.ok(w.icon && known.has(w.icon), `${code} ${day}`);
      assert.ok(w.conditions);
    }
  }
  assert.deepEqual(wmoToVisualCrossing(null, true), { icon: null, conditions: null });
  assert.equal(wmoToVisualCrossing(85, true).icon, "snow-showers-day");
  assert.equal(wmoToVisualCrossing(95, false).icon, "thunder-rain");
});

test("place label: City,Region with US postal codes; null without a city", () => {
  // Shapes from real BigDataCloud responses (2026-12-09).
  assert.equal(
    placeLabel({ city: "New York City", locality: "Manhattan", principalSubdivision: "New York", principalSubdivisionCode: "US-NY", countryCode: "US" }),
    "New York City,NY",
  );
  assert.equal(
    placeLabel({ city: "Airdrie", locality: "Caldercruix", principalSubdivision: "Scotland", principalSubdivisionCode: "GB-SCT", countryCode: "GB" }),
    "Airdrie,Scotland",
  );
  assert.equal(placeLabel({ city: "", locality: "Caldercruix", principalSubdivision: "", countryCode: "" }), "Caldercruix");
  assert.equal(placeLabel({ city: "Singapore", principalSubdivision: "Singapore", countryCode: "SG" }), "Singapore");
  assert.equal(placeLabel({ city: "", locality: "", principalSubdivision: "" }), null);
  assert.equal(placeLabel(null), null);
});

test("stored coordinates round to 2 decimals; a denial is remembered; junk reads as never asked", () => {
  assert.deepEqual(parseGeo(serializeGeo({ lat: 40.712776, lon: -74.005974 })), { lat: 40.71, lon: -74.01 });
  assert.equal(serializeGeo({ lat: 40.712776, lon: -74.005974 }), '{"lat":40.71,"lon":-74.01}');
  assert.equal(parseGeo(serializeGeo("denied")), "denied");
  assert.equal(parseGeo(null), null);
  assert.equal(parseGeo("not json"), null);
  assert.equal(parseGeo('{"lat":100,"lon":0}'), null);
  assert.equal(parseGeo('{"lat":"40","lon":0}'), null);
});

test("URLs carry only the rounded coordinates and the fixed options", () => {
  const c = { lat: 40.712776, lon: -74.005974 };
  const u = new URL(openMeteoUrl(c));
  assert.equal(u.origin + u.pathname, "https://api.open-meteo.com/v1/forecast");
  assert.equal(u.searchParams.get("latitude"), "40.71");
  assert.equal(u.searchParams.get("longitude"), "-74.01");
  assert.equal(u.searchParams.get("temperature_unit"), "fahrenheit");
  assert.equal(u.searchParams.get("wind_speed_unit"), "mph");
  assert.equal(u.searchParams.get("forecast_days"), "5");
  assert.equal(u.searchParams.get("timezone"), "auto");
  const g = new URL(reverseGeocodeUrl(c));
  assert.equal(g.origin + g.pathname, "https://api.bigdatacloud.net/data/reverse-geocode-client");
  assert.equal(g.searchParams.get("localityLanguage"), "en");
  assert.equal(coordKey(c), "40.71,-74.01");
});

test("the cache is reused for the same place inside 15 minutes only", () => {
  const value = { city: "New York City,NY", data: mapOpenMeteo(NYC, "New York City,NY")!, fetchedAt: "2026-12-09T16:15:00Z" };
  const raw = JSON.stringify({ key: "40.71,-74.01", at: 1000, value });
  assert.deepEqual(parseCached(raw, "40.71,-74.01", 1000 + LOCAL_WEATHER_TTL_MS - 1), value);
  assert.equal(parseCached(raw, "40.71,-74.01", 1000 + LOCAL_WEATHER_TTL_MS), null);
  assert.equal(parseCached(raw, "41.00,-74.01", 2000), null);
  assert.equal(parseCached("{}", "40.71,-74.01", 2000), null);
  assert.equal(parseCached(null, "40.71,-74.01", 2000), null);
});
