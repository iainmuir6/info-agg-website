"use client";

// One card per /scroll item kind, immersive and full-bleed (Iain, 2026-12-09): every card owns the stage. On a phone the
// card runs edge to edge under the floating glass top bar; from sm it is a tall rounded window centred on the stage, with
// a blurred, dimmed copy of its own background filling the field around it, so there is never a small box in an empty
// field. Photo, video, podcast, game and weather cards are dark-on-image in either theme (the window carries `.dark`, so
// the site's tokens flip inside it); quotes, the typographic Almanac cards and the state cards follow the theme.
//
// Each card is built from the same layers, which use-swipe.ts moves as the deck slides (app/globals.css "Scroll depth"):
// the window ([data-depth]) shrinks and dims as it leaves, its background ([data-parallax], oversized 10% each side)
// lags behind it, and its big numbers ([data-roll]) roll up as it arrives. Nothing in a card captures a pointer, so a
// swipe that starts anywhere on it still moves the deck.
//
// The whole card is one link (the thing is the link); an Almanac card, whose own content holds links, is a non-anchor
// element that navigates on click so anchors never nest.
import { Play } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { CSSProperties, Ref } from "react";
import { CountryMap } from "@/components/country-map";
import { FavoriteStar } from "@/components/favorite-star";
import { cityLabel, glyph, todayRange } from "@/components/misc-cards";
import { LineScore, Leaders, TeamName, TeamStats, WinProbabilityChart } from "@/components/scroll/game-detail";
import { PriceChart } from "@/components/scroll/sparkline";
import { ThumbImage } from "@/components/thumb-image";
import { forexPairName } from "@/lib/currencies";
import { chartColors, type GameDetail, type GameDetailTeam } from "@/lib/espn-summary";
import { formatDateTime } from "@/lib/format-date";
import { leagueBySlug } from "@/lib/leagues";
import { formatDuration, formatViews } from "@/lib/media-format";
import type { Card } from "@/lib/scroll/deck";
import { formatQuoteChange, formatQuotePrice } from "@/lib/scroll/items";
import type { SparkPoint } from "@/lib/scroll/queries";
import {
  CATEGORY_ACCENT,
  CATEGORY_LABEL,
  CATEGORY_ORDER,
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

const SERIF = { fontFamily: "Georgia, serif" } as const;
const ALMANAC = CATEGORY_ACCENT.almanac;

/* ── Screen, chrome and frame ────────────────────────────────────────────── */

/** The full-screen /scroll page: the deck, its loading shell and its error boundary. The stage runs edge to edge (the
 *  page sets viewport-fit=cover); the chrome and each card keep their own content clear of the status bar and home
 *  indicator. */
export function ScrollScreen({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("scroll-screen fixed inset-0 overflow-hidden bg-black text-foreground", className)}>{children}</div>;
}

/** The floating top bar: back on the left, the counter on the right and the category tabs between them from sm, or on
 *  their own row below on a phone. Only the controls take pointers, so a swipe that starts between them reaches the
 *  stage. */
export function Chrome({ back, counter, tabs }: { back: React.ReactNode; counter?: React.ReactNode; tabs?: React.ReactNode }) {
  return (
    <header className="pointer-events-none absolute inset-x-0 top-0 z-30 pt-[calc(env(safe-area-inset-top)+8px)] pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] sm:px-6">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-2 gap-y-1.5 sm:flex-nowrap">
        <div className="pointer-events-auto order-1 shrink-0">{back}</div>
        <div className="order-3 flex w-full justify-center sm:order-2 sm:w-auto sm:flex-1">{tabs}</div>
        <div className="order-2 ml-auto flex shrink-0 justify-end sm:order-3 sm:ml-0 sm:min-w-[5.5rem]">
          {counter ? (
            <span className="scroll-glass pointer-events-auto inline-flex h-11 items-center rounded-full px-4 font-mono text-xs font-semibold tabular-nums">
              {counter}
            </span>
          ) : null}
        </div>
      </div>
    </header>
  );
}

type Tone = "dark" | "theme";

/** One slot's frame: on a phone the window fills it; from sm the window is centred below the chrome and the ambient
 *  layer fills the field around it. */
function CardFrame({
  tone,
  accent,
  ambient,
  children,
}: {
  tone: Tone;
  accent: string;
  ambient: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "absolute inset-0 flex justify-center text-foreground sm:px-6 sm:pb-6 sm:pt-[calc(var(--chrome)+4px)]",
        tone === "dark" && "dark",
      )}
      style={{ "--card-accent": accent } as CSSProperties}
    >
      <div aria-hidden className="pointer-events-none absolute inset-0 hidden overflow-hidden bg-background sm:block">
        {ambient}
        <div className={cn("absolute inset-0", tone === "dark" ? "bg-black/55" : "bg-background/55")} />
      </div>
      {children}
    </div>
  );
}

/** The card window's classes: whatever element it is (a link, a role=link div, a plain div). */
const WINDOW =
  "relative isolate block h-full w-full overflow-hidden select-none [-webkit-touch-callout:none] origin-center sm:max-w-[560px] sm:rounded-[28px] sm:shadow-[0_40px_100px_-30px_rgba(0,0,0,0.75)] sm:ring-1 sm:ring-white/10 outline-none focus-visible:outline focus-visible:outline-[3px] focus-visible:-outline-offset-[3px] focus-visible:outline-[color:var(--card-accent)]";

/** The layers inside a window: the moving background, a scrim, the content column, and the dim the deck raises as the
 *  card leaves. */
function Layers({
  bg,
  scrim,
  children,
  className,
}: {
  bg: React.ReactNode;
  scrim?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <>
      <div data-parallax aria-hidden className="pointer-events-none absolute -inset-[10%]">
        {bg}
      </div>
      {scrim}
      <div
        className={cn(
          "relative z-10 flex h-full min-h-0 flex-col pt-[calc(var(--chrome)+12px)] pb-[calc(env(safe-area-inset-bottom)+20px)] pl-[max(1.25rem,env(safe-area-inset-left))] pr-[max(1.25rem,env(safe-area-inset-right))] sm:px-7 sm:pt-7 sm:pb-7",
          className,
        )}
      >
        {children}
      </div>
      <div data-dim aria-hidden className="pointer-events-none absolute inset-0 z-20 bg-black opacity-0" />
    </>
  );
}

/* ── Small parts ─────────────────────────────────────────────────────────── */

/** A label chip: what the card is, with a dot in its colour. Reads on a photo and on either theme. */
function Chip({ accent, children, className }: { accent?: string; children: React.ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-7 max-w-full min-w-0 shrink items-center gap-1.5 rounded-full bg-background/50 px-3 text-xs font-semibold ring-1 ring-inset ring-foreground/15 backdrop-blur-md",
        className,
      )}
    >
      {accent && <span aria-hidden className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: accent }} />}
      <span className="truncate">{children}</span>
    </span>
  );
}

/** A big number that rolls up into place as its card arrives (use-swipe.ts moves [data-roll]). */
function Roll({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex overflow-hidden py-[0.08em] -my-[0.08em]", className)}>
      <span data-roll className="inline-block">
        {children}
      </span>
    </span>
  );
}

/** Frosted glass over a photo. */
const GLASS = "rounded-3xl bg-background/40 ring-1 ring-inset ring-foreground/15 backdrop-blur-xl backdrop-saturate-150";
/** A panel on a flat gradient, where a blur would show nothing: tint only. */
const PANEL = "rounded-2xl bg-foreground/[0.07] ring-1 ring-inset ring-foreground/10";

/** A photo filling its layer; blurred for a background or the ambient field. */
function Photo({
  src,
  fallback,
  blur,
  youtube,
}: {
  src: string | null;
  fallback: React.ReactNode;
  blur?: boolean;
  youtube?: boolean;
}) {
  return (
    <ThumbImage
      src={src}
      loading="eager"
      draggable={false}
      detectYouTubePlaceholder={youtube}
      className={cn("absolute inset-0 h-full w-full object-cover", blur && "scale-110 blur-2xl saturate-150")}
      fallback={fallback}
    />
  );
}

/** A dark field lit by the category colour: the stand-in for a missing photo. */
function Glow({ accent }: { accent: string }) {
  return (
    <div
      className="absolute inset-0"
      style={{
        background: `radial-gradient(90% 60% at 15% 10%, color-mix(in oklab, ${accent} 75%, transparent), transparent 70%), radial-gradient(80% 60% at 90% 95%, color-mix(in oklab, ${accent} 40%, transparent), transparent 70%), #07080b`,
      }}
    />
  );
}

/** A theme-coloured field with a wash of the card's colour in one corner. */
function Wash({ accent }: { accent: string }) {
  return (
    <div
      className="absolute inset-0 bg-background"
      style={{
        backgroundImage: `radial-gradient(110% 70% at 100% 0%, color-mix(in oklab, ${accent} 24%, transparent), transparent 65%), radial-gradient(90% 60% at 0% 100%, color-mix(in oklab, ${accent} 12%, transparent), transparent 70%)`,
      }}
    />
  );
}

/** Dark at the foot for the headline, a little at the head for the chrome. */
function PhotoScrim() {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_top,rgba(0,0,0,0.94)_0%,rgba(0,0,0,0.72)_36%,rgba(0,0,0,0.12)_66%,rgba(0,0,0,0.5)_100%)]"
    />
  );
}

/** What a card looks like: its tone, colour, background, the field around it from sm, and its content. */
type Look = {
  tone: Tone;
  accent: string;
  bg: React.ReactNode;
  ambient?: React.ReactNode;
  scrim?: React.ReactNode;
  content: React.ReactNode;
  contentClass?: string;
};

/* ── Stories ─────────────────────────────────────────────────────────────── */

function headlineSize(text: string) {
  return text.length > 110 ? "text-[clamp(1.75rem,7vw,2.6rem)]" : "text-[clamp(2rem,8.5vw,3.25rem)]";
}

/** An NYT section slug as a Title Case chip ("business" reads Business, "us" U.S., "realestate" Real Estate). */
const SECTION_NAMES: Record<string, string> = { us: "U.S.", realestate: "Real Estate", nyregion: "N.Y. Region", technology: "Tech" };
function sectionName(slug: string): string {
  return SECTION_NAMES[slug.toLowerCase()] ?? slug.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function storyLook(item: StoryItem): Look {
  const accent = CATEGORY_ACCENT.news;
  return {
    tone: "dark",
    accent,
    bg: <Photo src={item.imageUrl} fallback={<Glow accent={accent} />} />,
    ambient: <Photo src={item.imageUrl} blur fallback={<Glow accent={accent} />} />,
    scrim: <PhotoScrim />,
    content: (
      <div className="mt-auto flex min-h-0 flex-col gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <Chip accent={accent}>{item.section ? sectionName(item.section) : item.source}</Chip>
          <span className="shrink-0 text-xs font-medium text-foreground/75 tabular-nums">{formatDateTime(item.publishedAt)}</span>
        </div>
        <h2
          className={cn("font-black leading-[1.03] tracking-[-0.02em] line-clamp-5 [text-wrap:balance] drop-shadow-[0_2px_12px_rgba(0,0,0,0.5)]", headlineSize(item.title))}
          style={SERIF}
        >
          {item.title}
        </h2>
        {item.abstract && (
          <div className={cn(GLASS, "px-4 py-3.5 [@media(max-height:640px)]:hidden")}>
            <p className="text-[15px] leading-relaxed text-foreground/85 line-clamp-4">{item.abstract}</p>
          </div>
        )}
      </div>
    ),
  };
}

function marketStoryLook(item: MarketStoryItem): Look {
  const accent = CATEGORY_ACCENT.markets;
  return {
    tone: "dark",
    accent,
    bg: <Photo src={item.imageUrl} fallback={<Glow accent={accent} />} />,
    ambient: <Photo src={item.imageUrl} blur fallback={<Glow accent={accent} />} />,
    scrim: <PhotoScrim />,
    content: (
      <div className="mt-auto flex min-h-0 flex-col gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <Chip accent={accent}>{item.outlet ?? "Markets"}</Chip>
          <span className="shrink-0 text-xs font-medium text-foreground/75 tabular-nums">{formatDateTime(item.publishedAt)}</span>
          <FavoriteStar show={item.favorite} className="ml-auto" />
        </div>
        <h2
          className={cn("font-black leading-[1.03] tracking-[-0.02em] line-clamp-5 [text-wrap:balance] drop-shadow-[0_2px_12px_rgba(0,0,0,0.5)]", headlineSize(item.headline))}
          style={SERIF}
        >
          {item.headline}
        </h2>
        {(item.summary || item.tickers.length > 0) && (
          <div className={cn(GLASS, "flex flex-col gap-3 px-4 py-3.5")}>
            {item.summary && <p className="text-[15px] leading-relaxed text-foreground/85 line-clamp-4 [@media(max-height:640px)]:hidden">{item.summary}</p>}
            {item.tickers.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {item.tickers.slice(0, 5).map((t) => (
                  <span key={t} className="rounded-full bg-foreground/10 px-2.5 py-1 font-mono text-xs font-bold tracking-wide">
                    {t}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    ),
  };
}

/* ── Games ───────────────────────────────────────────────────────────────── */

function GameSide({
  side,
  team,
  favorite,
  dim,
  rich,
}: {
  side: GameItem["game"]["home"];
  /** ESPN's detail for this side, when loaded: it has the short name and record. */
  team: GameDetailTeam | null;
  favorite: boolean;
  dim: boolean;
  rich: boolean;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col items-center gap-1.5 text-center transition-opacity", dim && "opacity-55")}>
      <span className={cn("grid shrink-0 place-items-center", rich ? "size-11 sm:size-14" : "size-16 sm:size-20")}>
        <ThumbImage
          src={side.logo ?? team?.logo ?? null}
          loading="eager"
          draggable={false}
          className="size-full object-contain drop-shadow-[0_6px_16px_rgba(0,0,0,0.45)]"
          fallback={<span className="font-mono text-sm font-bold">{side.abbr}</span>}
        />
      </span>
      <span className="flex max-w-full min-w-0 items-center gap-1">
        <span className={cn("min-w-0 truncate font-semibold leading-tight", rich ? "text-sm sm:text-base" : "text-base sm:text-lg")}>
          {team ? <TeamName team={team} /> : side.name}
        </span>
        <FavoriteStar show={favorite} />
      </span>
      {team?.record && !rich && <span className="font-mono text-[11px] text-foreground/60 tabular-nums">{team.record}</span>}
    </div>
  );
}

function gameLook(item: GameItem, favoriteSides: { home: boolean; away: boolean }, detail: GameDetail | null): Look {
  const g = item.game;
  const league = leagueBySlug(g.leagueSlug);
  const accent = league?.accent ?? CATEGORY_ACCENT.games;
  // ESPN's state wins over the database's once loaded: it is seconds old, the row can be an hour old.
  const state = detail ? (detail.state === "in" ? "live" : detail.state === "post" ? "final" : "scheduled") : g.state;
  const awayScore = detail?.away.score ?? g.away.score;
  const homeScore = detail?.home.score ?? g.home.score;
  const done = state === "final" && awayScore != null && homeScore != null;
  const awayWon = done && awayScore! > homeScore!;
  const homeWon = done && homeScore! > awayScore!;
  const liveText = detail?.state === "in" && detail.status ? detail.status : g.status;
  const hasLine = !!detail && detail.periodLabels.length > 0;
  const hasWin = !!detail && detail.winProbability.length > 1;
  const hasLeaders = !!detail && detail.leaders.away.length + detail.leaders.home.length > 0;
  const hasStats = !!detail && detail.stats.length > 0;
  const rich = hasLine || hasWin || hasStats;

  // The split: each side's colour where ESPN gives a usable one, else the league's colour against a dark field.
  const colors = detail ? chartColors(detail.away, detail.home) : { away: null, home: null };
  const awayC = colors.away ?? accent;
  const homeC = colors.home ?? "#1d2330";
  const field = (
    <>
      <div
        className="absolute inset-0"
        style={{ background: `linear-gradient(118deg, ${awayC} 0%, ${awayC} 44%, ${homeC} 56%, ${homeC} 100%)` }}
      />
      <span className="absolute -left-[12%] top-[6%] size-[70%] max-w-[420px] opacity-[0.14] mix-blend-luminosity">
        <ThumbImage src={g.away.logo ?? detail?.away.logo ?? null} loading="eager" draggable={false} className="size-full object-contain" />
      </span>
      <span className="absolute -right-[12%] bottom-[4%] size-[70%] max-w-[420px] opacity-[0.14] mix-blend-luminosity">
        <ThumbImage src={g.home.logo ?? detail?.home.logo ?? null} loading="eager" draggable={false} className="size-full object-contain" />
      </span>
    </>
  );

  const status =
    state === "live" ? (
      <span className="inline-flex h-7 shrink-0 items-center gap-2 rounded-full bg-red-600 px-3 text-xs font-bold text-white shadow-[0_0_24px_rgba(220,38,38,0.55)]">
        <span aria-hidden className="relative flex size-2">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-white/80 motion-reduce:animate-none" />
          <span className="relative inline-flex size-2 rounded-full bg-white" />
        </span>
        <span className="tabular-nums">Live {liveText}</span>
      </span>
    ) : state === "final" ? (
      <Chip>Final</Chip>
    ) : null;

  const scoreSize = rich ? "text-[clamp(2.5rem,12vw,4rem)]" : "text-[clamp(3.25rem,16vw,5.5rem)]";
  const hero = (
    <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 sm:gap-4">
      <GameSide side={g.away} team={detail?.away ?? null} favorite={favoriteSides.away} dim={homeWon} rich={rich} />
      {state === "scheduled" ? (
        <Roll className="text-center font-mono text-2xl font-bold leading-none tabular-nums sm:text-3xl">{g.status}</Roll>
      ) : (
        <div className={cn("flex items-center gap-1.5 font-mono font-bold leading-none tracking-tighter tabular-nums sm:gap-3", scoreSize)}>
          <Roll className={cn(homeWon && "opacity-50")}>{awayScore ?? "–"}</Roll>
          <span aria-hidden className="text-[0.45em] text-foreground/40">
            –
          </span>
          <Roll className={cn(awayWon && "opacity-50")}>{homeScore ?? "–"}</Roll>
        </div>
      )}
      <GameSide side={g.home} team={detail?.home ?? null} favorite={favoriteSides.home} dim={awayWon} rich={rich} />
    </div>
  );

  return {
    tone: "dark",
    accent,
    bg: field,
    ambient: (
      <div className="absolute inset-0" style={{ background: `linear-gradient(118deg, ${awayC} 0%, ${awayC} 44%, ${homeC} 56%, ${homeC} 100%)` }} />
    ),
    scrim: (
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_70%_at_50%_30%,rgba(0,0,0,0.25),rgba(0,0,0,0.6)_70%),linear-gradient(to_bottom,rgba(0,0,0,0.35),rgba(0,0,0,0.55)_45%,rgba(0,0,0,0.85))]"
      />
    ),
    content: (
      <>
        <div className="flex min-w-0 shrink-0 items-center justify-between gap-3">
          <Chip accent={accent}>{g.league}</Chip>
          {status}
        </div>
        {rich ? (
          <div className="mt-5 flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
            <div className="shrink-0">{hero}</div>
            {(hasLine || hasWin) && (
              <div className={cn(PANEL, "shrink-0 px-3.5 py-3")}>
                {hasLine && <LineScore detail={detail!} />}
                {hasWin && <WinProbabilityChart detail={detail!} className={cn(hasLine && "mt-3")} />}
              </div>
            )}
            {(hasLeaders || hasStats) && (
              <div className={cn(PANEL, "shrink-0 px-3.5 py-3 [@media(max-height:700px)]:hidden")}>
                {hasLeaders && <Leaders detail={detail!} />}
                {hasLeaders && hasStats && <div className="my-3 h-px bg-foreground/10" />}
                {hasStats && <TeamStats detail={detail!} />}
              </div>
            )}
          </div>
        ) : (
          <div className="my-auto py-6">{hero}</div>
        )}
      </>
    ),
  };
}

/* ── Quotes ──────────────────────────────────────────────────────────────── */

const ASSET_LABEL: Record<string, string> = { stock: "Stock", etf: "ETF", crypto: "Crypto", forex: "FX", index: "Index", commodity: "Commodity" };
const assetLabel = (t: string) => ASSET_LABEL[t] ?? (t ? t[0].toUpperCase() + t.slice(1) : "Markets");

function tickerSize(ticker: string) {
  if (ticker.length <= 4) return "text-[clamp(3.5rem,19vw,6.5rem)]";
  if (ticker.length <= 6) return "text-[clamp(2.75rem,13vw,5rem)]";
  return "text-[clamp(2rem,9vw,3.5rem)]";
}

function quoteLook(item: QuoteItem, spark: SparkPoint[] | null): Look {
  const accent = CATEGORY_ACCENT.markets;
  const move = item.pct ?? item.change;
  const up = move == null ? null : move >= 0;
  const toneAccent = up === false ? "hsl(0 72% 50%)" : accent;
  const name = item.assetType === "forex" ? forexPairName(item.ticker) : item.name;
  const format = (v: number) => formatQuotePrice(v, item.assetType);
  return {
    tone: "theme",
    accent,
    bg: <Wash accent={toneAccent} />,
    content: (
      <>
        <div className="flex shrink-0 items-center gap-3">
          <Chip accent={accent}>{assetLabel(item.assetType)}</Chip>
          <FavoriteStar show={item.favorite} />
        </div>
        <div className="mt-6 shrink-0 [@media(max-height:640px)]:mt-3">
          <p className={cn("font-mono font-bold leading-[0.9] tracking-tighter break-all", tickerSize(item.ticker))}>{item.ticker}</p>
          {name && name !== item.ticker && (
            <p className="mt-2 truncate text-xl leading-tight text-muted-foreground" style={SERIF}>
              {name}
            </p>
          )}
        </div>
        <div className="mt-6 flex shrink-0 flex-wrap items-end justify-between gap-x-4 gap-y-3 [@media(max-height:640px)]:mt-3">
          <Roll className="font-mono text-[clamp(2.25rem,10vw,3.5rem)] font-semibold leading-none tracking-tight tabular-nums">
            {formatQuotePrice(item.price, item.assetType)}
          </Roll>
          {up != null && (
            <span
              className={cn(
                "inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 font-mono text-sm font-bold tabular-nums",
                up ? "bg-[hsl(var(--markets-accent)/0.14)] text-positive" : "bg-[hsl(0_72%_50%/0.12)] text-negative",
              )}
            >
              <span aria-hidden>{up ? "▲" : "▼"}</span>
              {formatQuoteChange(item.change, item.pct, item.assetType)}
            </span>
          )}
        </div>
        <PriceChart points={spark} format={format} className="mt-6 min-h-[110px] flex-1" />
        <p className="mt-4 shrink-0 text-xs text-muted-foreground tabular-nums">As Of {formatDateTime(item.quoteTimestamp)}</p>
      </>
    ),
  };
}

/* ── Media ───────────────────────────────────────────────────────────────── */

function videoLook(item: VideoItem): Look {
  const accent = CATEGORY_ACCENT.media;
  const dur = formatDuration(item.duration);
  const views = formatViews(item.viewCount);
  const blurred = <Photo src={item.thumbnailUrl} youtube blur fallback={<Glow accent={accent} />} />;
  return {
    tone: "dark",
    accent,
    bg: (
      <>
        {blurred}
        <div className="absolute inset-0 bg-black/50" />
      </>
    ),
    ambient: blurred,
    content: (
      <>
        <div className="flex min-w-0 shrink-0 items-center gap-3">
          <Chip accent={accent}>YouTube</Chip>
          {item.publishedAt && <span className="shrink-0 text-xs font-medium text-foreground/75 tabular-nums">{formatDateTime(item.publishedAt)}</span>}
        </div>
        <div className="my-auto py-5">
          <div className="relative mx-auto aspect-video w-full max-w-[520px] overflow-hidden rounded-2xl bg-black shadow-[0_30px_70px_-20px_rgba(0,0,0,0.85)] ring-1 ring-white/15">
            <Photo src={item.thumbnailUrl} youtube fallback={<Glow accent={accent} />} />
            <span className="absolute inset-0 grid place-items-center">
              <span className="grid size-16 place-items-center rounded-full bg-white/90 text-black shadow-xl sm:size-20">
                <Play aria-hidden className="size-7 translate-x-0.5 fill-current sm:size-8" />
              </span>
            </span>
            {dur && (
              <span className="absolute bottom-2.5 right-2.5 rounded-md bg-black/80 px-1.5 py-0.5 font-mono text-xs text-white tabular-nums">{dur}</span>
            )}
          </div>
        </div>
        <div className="flex shrink-0 flex-col gap-3">
          <h2 className="text-[clamp(1.75rem,7vw,2.6rem)] font-black leading-[1.05] tracking-[-0.015em] line-clamp-4 [text-wrap:balance]" style={SERIF}>
            {item.title}
          </h2>
          <p className="truncate text-sm text-foreground/75 tabular-nums">
            {item.channel}
            {views && <span> · {views} Views</span>}
          </p>
        </div>
      </>
    ),
  };
}

function podcastLook(item: PodcastItem): Look {
  const accent = CATEGORY_ACCENT.media;
  const initial = (
    <span className="absolute inset-0 grid place-items-center text-7xl font-black" style={{ ...SERIF, color: accent }}>
      {item.name.slice(0, 1)}
    </span>
  );
  const blurred = <Photo src={item.imageUrl} blur fallback={<Glow accent={accent} />} />;
  return {
    tone: "dark",
    accent,
    bg: (
      <>
        {blurred}
        <div className="absolute inset-0 bg-black/45" />
      </>
    ),
    ambient: blurred,
    content: (
      <>
        <div className="flex shrink-0 items-center gap-3">
          <Chip accent={accent}>Podcast</Chip>
          <FavoriteStar show={item.favorite} />
        </div>
        <div className="my-auto flex flex-col items-center gap-7 py-4 text-center">
          <div className="relative aspect-square w-[min(68vw,18rem)] overflow-hidden rounded-[22px] bg-neutral-900 shadow-[0_30px_70px_-20px_rgba(0,0,0,0.85)] ring-1 ring-white/15 [@media(max-height:640px)]:w-[min(44vw,11rem)]">
            <Photo src={item.imageUrl} fallback={initial} />
          </div>
          <h2 className="text-[clamp(1.75rem,7.5vw,2.75rem)] font-black leading-[1.05] tracking-[-0.015em] line-clamp-3 [text-wrap:balance]" style={SERIF}>
            {item.name}
          </h2>
        </div>
      </>
    ),
  };
}

/* ── Almanac ─────────────────────────────────────────────────────────────── */

/** The sky behind a weather card, by Visual Crossing's icon slug. Order matters: "partly-cloudy-day" before "cloudy". */
const SKY: [RegExp, string][] = [
  [/thunder/, "linear-gradient(180deg,#1b1233 0%,#3b2a5c 55%,#5d4a7a 100%)"],
  [/snow/, "linear-gradient(180deg,#34506d 0%,#6f8cab 60%,#a9bfd6 100%)"],
  [/rain|showers/, "linear-gradient(180deg,#18263a 0%,#30445f 55%,#536884 100%)"],
  [/fog|wind/, "linear-gradient(180deg,#3f4952 0%,#67737d 60%,#8f9aa3 100%)"],
  [/night/, "linear-gradient(180deg,#060a22 0%,#161e52 55%,#353a80 100%)"],
  [/partly-cloudy-day/, "linear-gradient(180deg,#1c58b5 0%,#4f86cf 55%,#93b3db 100%)"],
  [/cloudy/, "linear-gradient(180deg,#36445a 0%,#5f7390 55%,#8a9db5 100%)"],
  [/clear-day/, "linear-gradient(180deg,#0b52cc 0%,#2f80ea 50%,#79b4fb 100%)"],
];
const sky = (icon: string | null) => SKY.find(([re]) => icon && re.test(icon))?.[1] ?? "linear-gradient(180deg,#1b3563 0%,#46699a 100%)";

const round = (n: number | null) => (n == null ? "–" : Math.round(n));

function weatherLook(a: Extract<AlmanacItem["almanac"], { type: "weather" }>): Look {
  const c = a.data.current;
  const day = a.data.forecast[0];
  const today = day ? todayRange(c.temp, day.tempmax, day.tempmin) : null;
  const gradient = (
    <>
      <div className="absolute inset-0" style={{ background: sky(c.icon) }} />
      <div className="absolute inset-0 bg-[radial-gradient(55%_35%_at_85%_8%,rgba(255,255,255,0.32),transparent_70%)]" />
    </>
  );
  const stats: [string, string][] = [
    ["Feels", `${round(c.feelslike)}°`],
    ["Humidity", `${round(c.humidity)}%`],
    ["Wind", `${round(c.windspeed)}`],
  ];
  return {
    tone: "dark",
    accent: ALMANAC,
    bg: gradient,
    ambient: <div className="absolute inset-0" style={{ background: sky(c.icon) }} />,
    scrim: <div aria-hidden className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/25 via-transparent to-black/45" />,
    content: (
      <>
        <div className="flex shrink-0 items-center gap-3">
          <Chip accent={ALMANAC}>Weather</Chip>
        </div>
        <div className="mt-5 shrink-0">
          <h2 className="text-[clamp(2rem,8vw,3rem)] font-black leading-tight tracking-tight" style={SERIF}>
            {cityLabel(a.city, 1)}
          </h2>
          {c.conditions && <p className="mt-1 text-base text-foreground/80">{c.conditions}</p>}
        </div>
        <div className="my-auto flex items-center justify-between gap-4 py-4">
          <Roll className="text-[clamp(5.5rem,30vw,10rem)] font-semibold leading-[0.85] tracking-[-0.06em] tabular-nums">{round(c.temp)}°</Roll>
          <div className="flex flex-col items-end gap-2 text-right">
            <span aria-hidden className="text-6xl leading-none sm:text-7xl">
              {glyph(c.icon)}
            </span>
            {today && (
              <span className="font-mono text-sm text-foreground/80 tabular-nums">
                {round(today.high)}° / {round(today.low)}°
              </span>
            )}
          </div>
        </div>
        <div className="flex shrink-0 flex-col gap-2.5">
          <div className="grid grid-cols-3 gap-2.5">
            {stats.map(([k, v]) => (
              <div key={k} className={cn(GLASS, "rounded-2xl px-3 py-2.5")}>
                <p className="text-xs text-foreground/70">{k}</p>
                <p className="mt-0.5 font-mono text-lg font-semibold tabular-nums">{v}</p>
              </div>
            ))}
          </div>
          {a.data.forecast.length > 0 && (
            <div className={cn(GLASS, "grid grid-cols-5 gap-1 rounded-2xl px-2 py-3 [@media(max-height:640px)]:hidden")}>
              {a.data.forecast.slice(0, 5).map((d, di) => {
                // Only day 0 is reconciled: it is the one the current reading can contradict.
                const r = di === 0 ? todayRange(c.temp, d.tempmax, d.tempmin) : { high: d.tempmax, low: d.tempmin };
                return (
                  <div key={d.date} className="flex flex-col items-center gap-1 text-center">
                    <p className="text-xs text-foreground/70">
                      {new Date(`${d.date}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" })}
                    </p>
                    <p aria-hidden className="text-xl leading-none">
                      {glyph(d.icon)}
                    </p>
                    <p className="font-mono text-xs tabular-nums">
                      {round(r.high)}°<span className="text-foreground/60">/{round(r.low)}°</span>
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </>
    ),
  };
}

/** A typographic Almanac card: the theme's field washed in the Almanac colour, a chip, and the content centred by auto
 *  margins (not justify-center), so content taller than the stage clips at the foot, never its heading. */
function typeLook(chip: string, content: React.ReactNode): Look {
  return {
    tone: "theme",
    accent: ALMANAC,
    bg: <Wash accent={ALMANAC} />,
    content: (
      <>
        <div className="flex shrink-0 items-center gap-3">
          <Chip accent={ALMANAC}>{chip}</Chip>
        </div>
        <div className="my-auto w-full min-h-0 py-5">{content}</div>
      </>
    ),
  };
}

/** On This Day events on one card: the eight the ETL stores overflow a phone stage, and the stage cannot scroll. */
const ONTHISDAY_SHOWN = 5;

function factSize(text: string) {
  if (text.length < 110) return "text-[clamp(1.9rem,8vw,3rem)]";
  if (text.length < 220) return "text-[clamp(1.5rem,6vw,2.25rem)]";
  return "text-xl sm:text-2xl";
}

function almanacLook(item: AlmanacItem): Look {
  const a = item.almanac;
  switch (a.type) {
    case "weather":
      return weatherLook(a);
    case "word": {
      const w = a.word;
      const title = (
        <p className="break-words text-[clamp(3rem,15vw,5.75rem)] font-black leading-[0.95] tracking-tight [hyphens:auto]" style={SERIF}>
          {w.title}
        </p>
      );
      return typeLook(
        "Word Of The Day",
        <>
          {w.link ? (
            <a href={w.link} target="_blank" rel="noopener noreferrer" draggable={false} className="block decoration-2 underline-offset-8 hover:underline">
              {title}
            </a>
          ) : (
            title
          )}
          {(w.pronunciation || w.part_of_speech) && (
            <p className="mt-3 text-base text-muted-foreground">
              {w.pronunciation && <span className="font-mono text-sm">\{w.pronunciation}\</span>}
              {w.part_of_speech && (
                <span className="ml-2 italic" style={{ ...SERIF, color: ALMANAC }}>
                  {w.part_of_speech}
                </span>
              )}
            </p>
          )}
          {w.definition && (
            <p className="mt-6 text-xl leading-relaxed line-clamp-5 sm:text-2xl" style={SERIF}>
              {w.definition}
            </p>
          )}
          {w.example && (
            <p className="mt-5 border-l-[3px] pl-4 text-base italic leading-relaxed text-muted-foreground line-clamp-3" style={{ borderColor: ALMANAC }}>
              {w.example}
            </p>
          )}
          {!w.definition && w.description && <p className="mt-6 text-base leading-relaxed text-muted-foreground line-clamp-6">{w.description}</p>}
        </>,
      );
    }
    case "fact":
      return typeLook(
        "Fact",
        <>
          <span aria-hidden className="-mb-6 block text-[7rem] font-black leading-none sm:-mb-8 sm:text-[9rem]" style={{ ...SERIF, color: ALMANAC }}>
            &ldquo;
          </span>
          <p className={cn("font-bold leading-[1.2] tracking-[-0.01em] [text-wrap:pretty]", factSize(a.fact.text))} style={SERIF}>
            {a.fact.text}
          </p>
        </>,
      );
    case "holidays":
      return typeLook(
        "Upcoming Holidays",
        <ul className="flex flex-col divide-y divide-border">
          {a.holidays.slice(0, 6).map((h, i) => {
            const d = new Date(`${h.date}T12:00:00`);
            return (
              <li key={`${h.date}-${h.name}`} className={cn("flex items-center gap-4 py-3", i >= 4 && "[@media(max-height:740px)]:hidden")}>
                <span className="flex w-14 shrink-0 flex-col items-center leading-none">
                  <span className="text-xs font-semibold" style={{ color: ALMANAC }}>
                    {d.toLocaleDateString("en-US", { month: "short" })}
                  </span>
                  <span className="mt-1 font-mono text-3xl font-bold tabular-nums">{d.getDate()}</span>
                </span>
                <span className="min-w-0 text-lg leading-snug line-clamp-2 sm:text-xl" style={SERIF}>
                  {h.name}
                </span>
              </li>
            );
          })}
        </ul>,
      );
    case "onthisday": {
      const today = new Date().toLocaleDateString("en-US", { month: "long", day: "numeric" });
      return typeLook(
        "On This Day",
        <>
          <p className="text-[clamp(2.5rem,11vw,4rem)] font-black leading-none tracking-tight" style={SERIF}>
            {today}
          </p>
          <ul className="mt-6 flex flex-col gap-4">
            {a.events.slice(0, ONTHISDAY_SHOWN).map((e, i) => {
              const body = (
                <>
                  <span className="w-14 shrink-0 font-mono text-lg font-bold tabular-nums" style={{ color: ALMANAC }}>
                    {e.year}
                  </span>
                  <span className="min-w-0 text-[15px] leading-snug line-clamp-3">{e.text}</span>
                </>
              );
              return (
                <li key={`${e.year}-${i}`} className={cn(i >= 3 && "[@media(max-height:740px)]:hidden")}>
                  {e.url ? (
                    <a href={e.url} target="_blank" rel="noopener noreferrer" draggable={false} className="flex items-baseline gap-3 hover:underline">
                      {body}
                    </a>
                  ) : (
                    <div className="flex items-baseline gap-3">{body}</div>
                  )}
                </li>
              );
            })}
          </ul>
        </>,
      );
    }
    case "wikipedia": {
      const p = a.page;
      return typeLook(
        "Wikipedia",
        <a href={p.url ?? undefined} target="_blank" rel="noopener noreferrer" draggable={false} className="group block">
          <ThumbImage
            src={p.thumbnail}
            loading="eager"
            draggable={false}
            className="mb-6 size-28 rounded-2xl object-cover shadow-lg ring-1 ring-border sm:size-32 [@media(max-height:680px)]:hidden"
          />
          <p className="text-[clamp(2.25rem,10vw,3.75rem)] font-black leading-[1.02] tracking-tight group-hover:underline" style={SERIF}>
            {p.title}
          </p>
          {p.description && <p className="mt-3 text-base text-muted-foreground">{p.description}</p>}
          {p.extract && <p className="mt-5 text-base leading-relaxed line-clamp-6 [@media(max-height:700px)]:line-clamp-3">{p.extract}</p>}
        </a>,
      );
    }
    case "country": {
      const k = a.country;
      const fmt = (n: number | null) => (n == null ? "–" : n.toLocaleString());
      const facts: [string, string][] = [
        ["Capital", k.capital ?? "–"],
        ["Region", k.subregion ?? k.region ?? "–"],
        ["Population", fmt(k.population)],
        ["Area", k.area_km2 ? `${fmt(k.area_km2)} km²` : "–"],
        ["Languages", k.languages.slice(0, 2).join(", ") || "–"],
        ["Currency", k.currencies.map((c) => c.code).filter(Boolean).join(", ") || "–"],
      ];
      return typeLook(
        "Country Of The Day",
        <>
          <div className="flex items-end gap-4">
            <span aria-hidden className="text-[4.5rem] leading-none sm:text-[5.5rem]">
              {k.flag_emoji}
            </span>
          </div>
          <p className="mt-3 text-[clamp(2.25rem,10vw,3.5rem)] font-black leading-[1.02] tracking-tight" style={SERIF}>
            {k.name_common}
          </p>
          {k.name_official && k.name_official !== k.name_common && <p className="mt-1 text-sm text-muted-foreground">{k.name_official}</p>}
          {k.lat != null && k.lng != null && (
            <CountryMap
              lat={k.lat}
              lng={k.lng}
              name={k.name_common}
              ccn3={k.ccn3}
              areaKm2={k.area_km2}
              className="mt-5 h-[150px] overflow-hidden rounded-2xl ring-1 ring-border [@media(max-height:760px)]:hidden"
            />
          )}
          <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-3">
            {facts.map(([label, v]) => (
              <div key={label} className="min-w-0">
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="truncate text-base font-semibold">{v}</dd>
              </div>
            ))}
          </dl>
        </>,
      );
    }
  }
}

/* ── State cards ─────────────────────────────────────────────────────────── */

export function Bar({ w, h = "h-3" }: { w: string; h?: string }) {
  return <div className={`${h} ${w} rounded-full bg-foreground/10 animate-pulse`} />;
}

function SkeletonContent() {
  return (
    <div className="mt-auto flex flex-col gap-4">
      <Bar w="w-24" h="h-7" />
      <Bar w="w-full" h="h-9" />
      <Bar w="w-5/6" h="h-9" />
      <Bar w="w-2/3" h="h-9" />
      <div className="mt-2 flex flex-col gap-2.5">
        <Bar w="w-full" />
        <Bar w="w-4/5" />
      </div>
    </div>
  );
}

/** A plain window for the state cards (loading, error, caught up) and the route's error boundary. */
function PlainCard({ accent, busy, children }: { accent: string; busy?: boolean; children: React.ReactNode }) {
  return (
    <CardFrame tone="theme" accent={accent} ambient={<Wash accent={accent} />}>
      <div data-depth className={cn(WINDOW, "bg-background")} aria-busy={busy || undefined}>
        <Layers bg={<Wash accent={accent} />}>{children}</Layers>
      </div>
    </CardFrame>
  );
}

/** A skeleton card in the card frame: the loading shell and the deck before it is placed. */
export function SkeletonCard() {
  return (
    <PlainCard accent="hsl(var(--muted-foreground))" busy>
      <SkeletonContent />
    </PlainCard>
  );
}

/** "Failed To Load" with one action: a category's failed page, and the route's error boundary. */
export function FailedCard({ label, accent, onRetry }: { label?: string; accent: string; onRetry: () => void }) {
  return (
    <PlainCard accent={accent}>
      <div className="my-auto flex flex-col items-center gap-5 text-center">
        {label && <Chip accent={accent}>{label}</Chip>}
        <p className="text-[clamp(2rem,9vw,3rem)] font-black leading-tight tracking-tight" style={SERIF}>
          Failed To Load
        </p>
        <button
          type="button"
          onClick={onRetry}
          className="h-11 rounded-full bg-foreground px-7 text-sm font-semibold text-background transition-transform active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background motion-reduce:active:scale-100"
        >
          Retry
        </button>
      </div>
    </PlainCard>
  );
}

/** The finale: one ring per category drawing closed as the card arrives, and how many cards were seen today. */
function CaughtUpCard({ count, current }: { count: number; current: boolean }) {
  return (
    <PlainCard accent={CATEGORY_ACCENT.news}>
      <div className="my-auto flex flex-col items-center text-center">
        <svg aria-hidden viewBox="0 0 200 200" className="size-[min(62vw,15rem)] -rotate-90 [@media(max-height:640px)]:size-40">
          {CATEGORY_ORDER.map((c, i) => {
            const r = 92 - i * 15;
            return (
              <g key={c}>
                <circle cx={100} cy={100} r={r} fill="none" stroke="currentColor" strokeOpacity={0.08} strokeWidth={10} />
                <circle
                  cx={100}
                  cy={100}
                  r={r}
                  fill="none"
                  stroke={CATEGORY_ACCENT[c]}
                  strokeWidth={10}
                  strokeLinecap="round"
                  pathLength={100}
                  strokeDasharray={100}
                  className={cn(current && "scroll-ring-draw")}
                  style={current ? { animationDelay: `${i * 90}ms` } : { strokeDashoffset: 100 }}
                />
              </g>
            );
          })}
        </svg>
        <p className="mt-8 text-[clamp(2.25rem,10vw,3.5rem)] font-black leading-none tracking-tight" style={SERIF}>
          All Caught Up
        </p>
        <Roll className="mt-4 font-mono text-4xl font-bold text-muted-foreground tabular-nums">{count}</Roll>
      </div>
    </PlainCard>
  );
}

/* ── The card ────────────────────────────────────────────────────────────── */

export type CardProps = {
  card: Card;
  /** The settled card: focusable, and the one Enter opens. */
  current: boolean;
  linkRef?: Ref<HTMLElement>;
  spark: SparkPoint[] | null;
  favoriteSides: (item: GameItem) => { home: boolean; away: boolean };
  /** ESPN detail for a game card (components/scroll/use-game-detail.ts), else null. */
  gameDetail: GameDetail | null;
  seenToday: number;
  onRetry: (cat: Category) => void;
};

/** Every mounted card is on screen or one swipe away, so its images load eagerly. */
function lookFor(item: ScrollItem, spark: SparkPoint[] | null, favoriteSides: CardProps["favoriteSides"], gameDetail: GameDetail | null): Look {
  switch (item.kind) {
    case "story":
      return storyLook(item);
    case "marketStory":
      return marketStoryLook(item);
    case "game":
      return gameLook(item, favoriteSides(item), gameDetail);
    case "quote":
      return quoteLook(item, spark);
    case "video":
      return videoLook(item);
    case "podcast":
      return podcastLook(item);
    case "almanac":
      return almanacLook(item);
  }
}

export function ScrollCard({ card, current, linkRef, spark, favoriteSides, gameDetail, seenToday, onRetry }: CardProps) {
  const router = useRouter();
  const tab = current ? 0 : -1;

  if (card.kind === "loading") return <SkeletonCard />;
  if (card.kind === "error") return <FailedCard label={CATEGORY_LABEL[card.cat]} accent={CATEGORY_ACCENT[card.cat]} onRetry={() => onRetry(card.cat)} />;
  if (card.kind === "caughtUp") return <CaughtUpCard count={seenToday} current={current} />;

  const item = card.item;
  const look = lookFor(item, spark, favoriteSides, gameDetail);
  const label = cardLabel(item);
  const windowClass = cn(WINDOW, look.tone === "theme" ? "bg-background" : "bg-neutral-950");
  const layers = (
    <Layers bg={look.bg} scrim={look.scrim} className={look.contentClass}>
      {look.content}
    </Layers>
  );
  const frame = (win: React.ReactNode) => (
    <CardFrame tone={look.tone} accent={look.accent} ambient={look.ambient ?? look.bg}>
      {win}
    </CardFrame>
  );

  if (!item.href) {
    return frame(
      <div data-depth ref={linkRef as Ref<HTMLDivElement>} tabIndex={tab} aria-label={label} className={windowClass}>
        {layers}
      </div>,
    );
  }

  // An Almanac card's content holds its own links (Wikipedia, the dictionary, On This Day), and anchors cannot nest,
  // so the card itself navigates on a click that did not land on one of them.
  if (item.kind === "almanac") {
    const href = item.href;
    return frame(
      <div
        data-depth
        ref={linkRef as Ref<HTMLDivElement>}
        role="link"
        tabIndex={tab}
        aria-label={label}
        className={cn(windowClass, "cursor-pointer")}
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
        {layers}
      </div>,
    );
  }

  if (item.external) {
    return frame(
      <a
        data-depth
        ref={linkRef as Ref<HTMLAnchorElement>}
        href={item.href}
        target="_blank"
        rel="noopener noreferrer"
        draggable={false}
        tabIndex={tab}
        aria-label={label}
        className={windowClass}
      >
        {layers}
      </a>,
    );
  }

  return frame(
    <Link data-depth ref={linkRef as Ref<HTMLAnchorElement>} href={item.href} draggable={false} tabIndex={tab} aria-label={label} className={windowClass}>
      {layers}
    </Link>,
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
