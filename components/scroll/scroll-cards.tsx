"use client";

// One card per /scroll item kind, in the site's newspaper language: a double rule, a 3px category accent down the left
// (the profile SectionCard pattern), 10px mono labels, Georgia headlines. The whole card is one link (the thing is the
// link); an Almanac card, whose own content already holds links, is a non-anchor element that navigates on click so
// anchors never nest.
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Ref } from "react";
import { FavoriteStar } from "@/components/favorite-star";
import {
  CountryCard,
  FactCard,
  HolidaysCard,
  OnThisDayCard,
  WeatherCard,
  WikipediaCard,
  WordCard,
} from "@/components/misc-cards";
import { Sparkline } from "@/components/scroll/sparkline";
import { ThumbImage } from "@/components/thumb-image";
import { forexPairName } from "@/lib/currencies";
import { formatDateTime } from "@/lib/format-date";
import { leagueBySlug } from "@/lib/leagues";
import { formatDuration, formatViews } from "@/lib/media-format";
import type { Card } from "@/lib/scroll/deck";
import { formatQuoteChange, formatQuotePrice } from "@/lib/scroll/items";
import {
  CATEGORY_ACCENT,
  CATEGORY_LABEL,
  type AlmanacItem,
  type Category,
  type GameItem,
  type MarketStoryItem,
  type PodcastItem,
  type QuoteItem,
  type ScrollItem,
  type StoryItem,
  type VideoItem,
} from "@/lib/scroll/types";
import { cn } from "@/lib/utils";

const GEORGIA = { fontFamily: "Georgia, serif" } as const;
const LABEL = "text-[10px] font-mono tracking-widest uppercase";
export const SHELL =
  "relative w-full sm:max-w-2xl h-full sm:h-auto sm:max-h-full border border-border bg-card text-card-foreground flex flex-col overflow-hidden select-none [-webkit-touch-callout:none] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

/** The full-screen /scroll page, inset clear of the status bar and home indicator (the page sets viewport-fit=cover):
 *  the deck, its loading shell and its error boundary. */
export function ScrollScreen({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      className={cn("fixed inset-0 flex flex-col bg-background overflow-hidden", className)}
      style={{
        paddingTop: "env(safe-area-inset-top)",
        paddingBottom: "env(safe-area-inset-bottom)",
        paddingLeft: "env(safe-area-inset-left)",
        paddingRight: "env(safe-area-inset-right)",
      }}
    >
      {children}
    </div>
  );
}

/** The frame every card sits in: centred on a wide screen, the full stage on a phone. */
export function Frame({ children }: { children: React.ReactNode }) {
  return <div className="absolute inset-0 p-3 sm:p-6 flex items-stretch sm:items-center justify-center">{children}</div>;
}

function Shell({
  accent,
  children,
  className,
}: {
  accent: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <>
      <div className="rule-double shrink-0" />
      <div className={cn("flex-1 min-h-0 flex flex-col", className)} style={{ borderLeft: `3px solid ${accent}` }}>
        {children}
      </div>
    </>
  );
}

/** The label row atop a card: what it is on the left (in the category colour), when or which on the right. */
function Meta({ label, accent, right, favorite }: { label: React.ReactNode; accent: string; right?: React.ReactNode; favorite?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 sm:px-5 pt-4 pb-2 shrink-0">
      <span className={cn(LABEL, "font-bold truncate")} style={{ color: accent }}>
        {label}
      </span>
      <span className={cn(LABEL, "flex items-center gap-2 shrink-0 text-muted-foreground tabular-nums")}>
        {right}
        <FavoriteStar show={!!favorite} />
      </span>
    </div>
  );
}

/* ── Stories ─────────────────────────────────────────────────────────────── */

function StoryBody({ item }: { item: StoryItem }) {
  const accent = CATEGORY_ACCENT.news;
  return (
    <Shell accent={accent}>
      <div className="relative aspect-video w-full shrink-0 overflow-hidden bg-secondary">
        <ThumbImage
          src={item.imageUrl}
          loading="eager"
          draggable={false}
          className="absolute inset-0 h-full w-full object-cover"
          fallback={
            <span className={cn(LABEL, "absolute inset-0 flex items-center justify-center text-muted-foreground")}>
              {item.source}
            </span>
          }
        />
      </div>
      <Meta label={item.section ?? item.source} accent={accent} right={formatDateTime(item.publishedAt)} />
      <div className="px-4 sm:px-5 pb-5 min-h-0 overflow-hidden">
        <h2 className="text-2xl sm:text-3xl font-black leading-tight tracking-tight line-clamp-4" style={GEORGIA}>
          {item.title}
        </h2>
        {item.abstract && <p className="mt-3 text-sm leading-relaxed text-muted-foreground line-clamp-4">{item.abstract}</p>}
      </div>
    </Shell>
  );
}

function MarketStoryBody({ item }: { item: MarketStoryItem }) {
  const accent = CATEGORY_ACCENT.markets;
  return (
    <Shell accent={accent}>
      {item.imageUrl && (
        <div className="relative aspect-video w-full shrink-0 overflow-hidden bg-secondary">
          <ThumbImage
            src={item.imageUrl}
            loading="eager"
            draggable={false}
            className="absolute inset-0 h-full w-full object-cover"
            fallback={
              <span className={cn(LABEL, "absolute inset-0 flex items-center justify-center text-muted-foreground")}>
                {item.outlet}
              </span>
            }
          />
        </div>
      )}
      <Meta label={item.outlet ?? "Markets"} accent={accent} right={formatDateTime(item.publishedAt)} favorite={item.favorite} />
      <div className="px-4 sm:px-5 pb-5 min-h-0 overflow-hidden">
        <h2 className="text-2xl sm:text-3xl font-black leading-tight tracking-tight line-clamp-4" style={GEORGIA}>
          {item.headline}
        </h2>
        {item.summary && <p className="mt-3 text-sm leading-relaxed text-muted-foreground line-clamp-4">{item.summary}</p>}
        {item.tickers.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-1.5">
            {item.tickers.slice(0, 4).map((t) => (
              <span key={t} className="border border-border px-1.5 py-0.5 text-[10px] font-mono font-bold tracking-wider">
                {t}
              </span>
            ))}
          </div>
        )}
      </div>
    </Shell>
  );
}

/* ── Games ───────────────────────────────────────────────────────────────── */

function TeamRow({
  side,
  dim,
  bold,
  showScore,
  favorite,
}: {
  side: GameItem["game"]["home"];
  dim: boolean;
  bold: boolean;
  showScore: boolean;
  favorite: boolean;
}) {
  return (
    <div className={cn("flex items-center gap-3 py-3", dim && "text-muted-foreground")}>
      <span className="grid size-10 shrink-0 place-items-center">
        <ThumbImage
          src={side.logo}
          loading="eager"
          draggable={false}
          className="size-10 object-contain"
          fallback={<span className="text-[11px] font-mono font-bold">{side.abbr}</span>}
        />
      </span>
      <span className={cn("min-w-0 flex-1 truncate text-lg sm:text-xl leading-tight", bold ? "font-black" : "font-semibold")} style={GEORGIA}>
        {side.name}
      </span>
      <FavoriteStar show={favorite} />
      {showScore && (
        <span className={cn("w-14 shrink-0 text-right text-3xl font-mono tabular-nums", bold ? "font-bold" : "")}>
          {side.score ?? "–"}
        </span>
      )}
    </div>
  );
}

function GameBody({ item, favoriteSides }: { item: GameItem; favoriteSides: { home: boolean; away: boolean } }) {
  const g = item.game;
  const league = leagueBySlug(g.leagueSlug);
  const accent = league?.accent ?? CATEGORY_ACCENT.games;
  const done = g.state === "final" && g.away.score != null && g.home.score != null;
  const awayWon = done && g.away.score! > g.home.score!;
  const homeWon = done && g.home.score! > g.away.score!;
  const status =
    g.state === "live" ? (
      <span className="inline-flex items-center gap-1.5 text-negative font-bold">
        <span aria-hidden className="size-1.5 rounded-full bg-current animate-pulse-dot" />
        Live {g.status}
      </span>
    ) : g.state === "final" ? (
      "Final"
    ) : (
      g.status
    );
  return (
    <Shell accent={CATEGORY_ACCENT.games}>
      <Meta label={<span style={{ color: accent }}>{g.league}</span>} accent={accent} right={status} />
      <div className="flex-1 min-h-0 flex flex-col justify-center px-4 sm:px-5 pb-6 divide-y divide-border">
        <TeamRow side={g.away} dim={homeWon} bold={awayWon} showScore={g.state !== "scheduled"} favorite={favoriteSides.away} />
        <TeamRow side={g.home} dim={awayWon} bold={homeWon} showScore={g.state !== "scheduled"} favorite={favoriteSides.home} />
      </div>
    </Shell>
  );
}

/* ── Quotes ──────────────────────────────────────────────────────────────── */

function QuoteBody({ item, spark }: { item: QuoteItem; spark: number[] | null }) {
  const accent = CATEGORY_ACCENT.markets;
  const tone = item.change == null && item.pct == null ? "" : (item.pct ?? item.change ?? 0) >= 0 ? "text-positive" : "text-negative";
  const name = item.assetType === "forex" ? forexPairName(item.ticker) : item.name;
  return (
    <Shell accent={accent}>
      <Meta label={item.assetType === "forex" ? "FX" : item.assetType} accent={accent} favorite={item.favorite} />
      <div className="flex-1 min-h-0 flex flex-col justify-center gap-4 px-4 sm:px-5 pb-6">
        <div>
          <p className="text-4xl sm:text-5xl font-mono font-bold tracking-tight">{item.ticker}</p>
          {name && name !== item.ticker && (
            <p className="mt-1 text-lg leading-tight truncate" style={GEORGIA}>
              {name}
            </p>
          )}
        </div>
        <div>
          <p className="text-3xl font-mono tabular-nums">{formatQuotePrice(item.price, item.assetType)}</p>
          <p className={cn("mt-1 text-sm font-mono tabular-nums", tone)}>{formatQuoteChange(item.change, item.pct, item.assetType)}</p>
        </div>
        <Sparkline points={spark} />
        <p className={cn(LABEL, "text-muted-foreground tabular-nums")}>As Of {formatDateTime(item.quoteTimestamp)}</p>
      </div>
    </Shell>
  );
}

/* ── Media ───────────────────────────────────────────────────────────────── */

function VideoBody({ item }: { item: VideoItem }) {
  const accent = CATEGORY_ACCENT.media;
  const dur = formatDuration(item.duration);
  const views = formatViews(item.viewCount);
  return (
    <Shell accent={accent}>
      <div className="relative aspect-video w-full shrink-0 overflow-hidden bg-secondary">
        <ThumbImage
          src={item.thumbnailUrl}
          detectYouTubePlaceholder
          loading="eager"
          draggable={false}
          className="absolute inset-0 h-full w-full object-cover"
          fallback={
            <span className="absolute inset-0 flex items-center justify-center text-2xl" style={{ color: accent }}>
              ▶
            </span>
          }
        />
        {dur && (
          <span className="absolute bottom-2 right-2 bg-black/80 text-white text-[10px] font-mono px-1.5 py-0.5 leading-none rounded-sm tabular-nums">
            {dur}
          </span>
        )}
      </div>
      <Meta label="YouTube" accent={accent} right={item.publishedAt ? formatDateTime(item.publishedAt) : null} />
      <div className="px-4 sm:px-5 pb-5 min-h-0 overflow-hidden">
        <h2 className="text-2xl sm:text-3xl font-black leading-tight tracking-tight line-clamp-3" style={GEORGIA}>
          {item.title}
        </h2>
        <p className={cn(LABEL, "mt-3 text-muted-foreground truncate tabular-nums")}>
          {item.channel}
          {views && <span> · {views} Views</span>}
        </p>
      </div>
    </Shell>
  );
}

function PodcastBody({ item }: { item: PodcastItem }) {
  const accent = CATEGORY_ACCENT.media;
  return (
    <Shell accent={accent}>
      <Meta label="Podcast" accent={accent} favorite={item.favorite} />
      <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-5 px-4 sm:px-5 pb-8">
        <div className="relative aspect-square w-3/5 max-w-[16rem] overflow-hidden border border-border bg-secondary">
          <ThumbImage
            src={item.imageUrl}
            loading="eager"
            draggable={false}
            className="absolute inset-0 h-full w-full object-cover"
            fallback={
              <span className="absolute inset-0 flex items-center justify-center text-6xl font-black" style={{ ...GEORGIA, color: accent }}>
                {item.name.slice(0, 1)}
              </span>
            }
          />
        </div>
        <h2 className="text-2xl sm:text-3xl font-black leading-tight tracking-tight text-center line-clamp-3" style={GEORGIA}>
          {item.name}
        </h2>
      </div>
    </Shell>
  );
}

/* ── Almanac ─────────────────────────────────────────────────────────────── */

/** On This Day events on one card: the eight the ETL stores overflow a phone stage, and the stage cannot scroll. */
const ONTHISDAY_SHOWN = 5;

function AlmanacBody({ item }: { item: AlmanacItem }) {
  const a = item.almanac;
  const body = (() => {
    switch (a.type) {
      case "weather":
        return <WeatherCard city={a.city} data={a.data} />;
      case "holidays":
        return <HolidaysCard holidays={a.holidays} />;
      case "country":
        return <CountryCard country={a.country} className="" />;
      case "word":
        return <WordCard word={a.word} />;
      case "onthisday":
        return <OnThisDayCard events={a.events.slice(0, ONTHISDAY_SHOWN)} />;
      case "wikipedia":
        return <WikipediaCard pages={[a.page]} />;
      case "fact":
        return <FactCard facts={[a.fact]} />;
    }
  })();
  return (
    <Shell accent={CATEGORY_ACCENT.almanac}>
      {/* Centred by auto margins, not justify-center: a card taller than the stage then clips at the bottom only, never
          its heading. */}
      <div className="flex-1 min-h-0 overflow-hidden flex flex-col px-1 sm:px-2 py-3">
        <div className="m-auto w-full max-w-xl">{body}</div>
      </div>
    </Shell>
  );
}

/* ── State cards ─────────────────────────────────────────────────────────── */

export function Bar({ w, h = "h-3" }: { w: string; h?: string }) {
  return <div className={`${h} ${w} bg-secondary rounded animate-pulse`} />;
}

/** The skeleton card: the loading shell and a category's in-flight page. */
export function SkeletonBody() {
  return (
    <>
      <div className="rule-double shrink-0" />
      <div className="aspect-video w-full shrink-0 bg-secondary animate-pulse" />
      <div className="space-y-3 px-4 sm:px-5 py-4">
        <Bar w="w-24" h="h-2.5" />
        <Bar w="w-3/4" h="h-6" />
        <Bar w="w-full" />
        <Bar w="w-2/3" />
      </div>
    </>
  );
}

/** A skeleton card in the card frame: the loading shell and the deck before it is placed. */
export function SkeletonCard() {
  return (
    <Frame>
      <div className={SHELL} aria-busy>
        <SkeletonBody />
      </div>
    </Frame>
  );
}

function ErrorBody({ cat, onRetry }: { cat: Category; onRetry: () => void }) {
  return (
    <Shell accent={CATEGORY_ACCENT[cat]} className="items-center justify-center gap-4 px-6 py-10 text-center">
      <p className={cn(LABEL, "font-bold")} style={{ color: CATEGORY_ACCENT[cat] }}>
        {CATEGORY_LABEL[cat]}
      </p>
      <p className="text-2xl font-black tracking-tight" style={GEORGIA}>
        Failed To Load
      </p>
      <button
        type="button"
        onClick={onRetry}
        className="text-[10px] font-mono tracking-widest uppercase min-h-11 border border-border px-4 py-2 hover:border-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        Retry
      </button>
    </Shell>
  );
}

function CaughtUpBody({ count }: { count: number }) {
  return (
    <div className="flex-1 flex flex-col items-center justify-center gap-4 px-6 py-12 text-center">
      <div className="rule-double w-24" />
      <p className="text-3xl font-black tracking-tight" style={GEORGIA}>
        All Caught Up
      </p>
      <p className={cn(LABEL, "text-muted-foreground tabular-nums")}>{count}</p>
    </div>
  );
}

/* ── The card ────────────────────────────────────────────────────────────── */

export type CardProps = {
  card: Card;
  /** The settled card: focusable, and the one Enter opens. */
  current: boolean;
  linkRef?: Ref<HTMLElement>;
  spark: number[] | null;
  favoriteSides: (item: GameItem) => { home: boolean; away: boolean };
  seenToday: number;
  onRetry: (cat: Category) => void;
};

/** Every mounted card is on screen or one swipe away, so its images load eagerly. */
function Body({ item, spark, favoriteSides }: { item: ScrollItem; spark: number[] | null; favoriteSides: CardProps["favoriteSides"] }) {
  switch (item.kind) {
    case "story":
      return <StoryBody item={item} />;
    case "marketStory":
      return <MarketStoryBody item={item} />;
    case "game":
      return <GameBody item={item} favoriteSides={favoriteSides(item)} />;
    case "quote":
      return <QuoteBody item={item} spark={spark} />;
    case "video":
      return <VideoBody item={item} />;
    case "podcast":
      return <PodcastBody item={item} />;
    case "almanac":
      return <AlmanacBody item={item} />;
  }
}

export function ScrollCard({ card, current, linkRef, spark, favoriteSides, seenToday, onRetry }: CardProps) {
  const router = useRouter();
  const tab = current ? 0 : -1;

  if (card.kind !== "item") {
    return (
      <Frame>
        <div className={SHELL} aria-busy={card.kind === "loading" || undefined}>
          {card.kind === "loading" && <SkeletonBody />}
          {card.kind === "error" && <ErrorBody cat={card.cat} onRetry={() => onRetry(card.cat)} />}
          {card.kind === "caughtUp" && <CaughtUpBody count={seenToday} />}
        </div>
      </Frame>
    );
  }

  const item = card.item;
  const body = <Body item={item} spark={spark} favoriteSides={favoriteSides} />;
  const label = cardLabel(item);

  if (!item.href) {
    return (
      <Frame>
        <div ref={linkRef as Ref<HTMLDivElement>} tabIndex={tab} aria-label={label} className={SHELL}>
          {body}
        </div>
      </Frame>
    );
  }

  // An Almanac card's content holds its own links (Wikipedia, the dictionary, On This Day), and anchors cannot nest,
  // so the card itself navigates on a click that did not land on one of them.
  if (item.kind === "almanac") {
    const href = item.href;
    return (
      <Frame>
        <div
          ref={linkRef as Ref<HTMLDivElement>}
          role="link"
          tabIndex={tab}
          aria-label={label}
          className={cn(SHELL, "cursor-pointer")}
          onClick={(e) => {
            if ((e.target as HTMLElement).closest("a")) return;
            router.push(href);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && e.target === e.currentTarget) {
              e.preventDefault();
              router.push(href);
            }
          }}
        >
          {body}
        </div>
      </Frame>
    );
  }

  if (item.external) {
    return (
      <Frame>
        <a
          ref={linkRef as Ref<HTMLAnchorElement>}
          href={item.href}
          target="_blank"
          rel="noopener noreferrer"
          draggable={false}
          tabIndex={tab}
          aria-label={label}
          className={SHELL}
        >
          {body}
        </a>
      </Frame>
    );
  }

  return (
    <Frame>
      <Link ref={linkRef as Ref<HTMLAnchorElement>} href={item.href} draggable={false} tabIndex={tab} aria-label={label} className={SHELL}>
        {body}
      </Link>
    </Frame>
  );
}

/** The card's accessible name: its headline, not every label inside it. */
function cardLabel(item: ScrollItem): string {
  switch (item.kind) {
    case "story":
      return item.title;
    case "marketStory":
      return item.headline;
    case "game":
      return `${item.game.away.name} at ${item.game.home.name}`;
    case "quote":
      return item.ticker;
    case "video":
      return item.title;
    case "podcast":
      return item.name;
    case "almanac": {
      const a = item.almanac;
      return a.type === "weather" ? a.city : a.type === "wikipedia" ? a.page.title : a.type === "word" ? a.word.title : CATEGORY_LABEL.almanac;
    }
  }
}
