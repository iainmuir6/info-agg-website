import type { Metadata } from "next";
import { getMiscContent } from "@/lib/misc-content";
import { formatDate } from "@/lib/format-date";
import { almanacAnchor } from "@/lib/scroll/items";
import {
  CountryCard,
  FactCard,
  HolidaysCard,
  MISC_ACCENT,
  OnThisDayCard,
  WeatherCard,
  WikipediaCard,
  WordCard,
} from "@/components/misc-cards";
import { LocalWeatherCard } from "@/components/local-weather-card";

export const metadata: Metadata = { title: "Misc" };

export default async function MiscPage() {
  const misc = await getMiscContent();

  const cards = [
    ...misc.weather.map((w) => (
      <WeatherCard key={`weather-${w.key}`} id={almanacAnchor("weather", w.key)} city={w.key} data={w.payload} />
    )),
    misc.holidays.length > 0 && (
      <HolidaysCard key="holidays" id={almanacAnchor("holidays")} holidays={misc.holidays} />
    ),
    misc.country && <CountryCard key="country" id={almanacAnchor("country")} country={misc.country} />,
    misc.word && <WordCard key="word" id={almanacAnchor("word")} word={misc.word} />,
    misc.onThisDay.length > 0 && (
      <OnThisDayCard key="onthisday" id={almanacAnchor("onthisday")} events={misc.onThisDay} at={misc.onThisDayAt} />
    ),
    misc.wikipedia.length > 0 && (
      <WikipediaCard key="wikipedia" id={almanacAnchor("wikipedia")} pages={misc.wikipedia} />
    ),
    misc.facts.length > 0 && <FactCard key="fact" id={almanacAnchor("fact")} facts={misc.facts} />,
  ].filter(Boolean);

  return (
    <div className="px-3 sm:px-6 py-4 sm:py-6 space-y-8">
      <div>
        <div className="rule-double mb-3" />
        <div className="flex items-baseline justify-between">
          <h1
            className="text-2xl font-black tracking-tight"
            style={{ fontFamily: "Georgia, serif" }}
          >
            <span style={{ color: MISC_ACCENT }}>◎</span> MISC
          </h1>
          {misc.fetchedAt && (
            <span className="text-xs font-mono text-muted-foreground">
              {formatDate(misc.fetchedAt)}
            </span>
          )}
        </div>
        <p className="text-xs font-mono text-muted-foreground mt-1 tracking-wider">
          WEATHER · HOLIDAYS · COUNTRY · WORD · ON THIS DAY · WIKIPEDIA · FACTS
        </p>
      </div>

      {cards.length === 0 ? (
        <div className="border border-border p-12 text-center">
          <p className="text-xs font-mono text-muted-foreground tracking-wider">
            NO MISC DATA YET
          </p>
          <p className="text-xs font-mono text-muted-foreground/70 mt-3">
            The next scheduled sync should populate this page — check back shortly.
          </p>
        </div>
      ) : (
        <div className="grid grid-flow-row-dense grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-px bg-border border border-border">
          {/* Dense: a seventh weather card (My Location) would otherwise leave a hole before the wide Country card,
              showing the grid's border colour; the next card fills it. */}
          {/* The reader's own weather leads the six cities once it arrives (Iain, 2026-12-09). */}
          <LocalWeatherCard />
          {cards}
        </div>
      )}
    </div>
  );
}
