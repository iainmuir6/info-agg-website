"use client";

// /misc's "My Location" weather card (Iain, 2026-12-09): the reader's own weather, first among the weather cards, drawn
// by the same WeatherCard as the six ETL cities. Nothing is reserved while there is no reading (no permission yet,
// declined, unavailable or loading): the card joins the grid when its data arrives. Data: components/use-local-weather.ts.
import { WeatherCard } from "@/components/misc-cards";
import { useLocalWeather } from "@/components/use-local-weather";
import { LOCAL_WEATHER_ANCHOR } from "@/lib/scroll/items";

export function LocalWeatherCard() {
  const w = useLocalWeather();
  if (!w) return null;
  return <WeatherCard id={LOCAL_WEATHER_ANCHOR} city={w.city} data={w.data} />;
}
