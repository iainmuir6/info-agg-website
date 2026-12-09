import assert from "node:assert/strict";
import { test } from "node:test";
import { episodeAge, episodeDuration, shapeEpisode, stripHtml } from "@/lib/scroll/episodes";
import { podcastItem } from "@/lib/scroll/items";

const reply = (over: Record<string, unknown> = {}) => ({
  items: [
    {
      id: "ep1",
      name: "The Episode",
      description: "",
      html_description: "<p>Hello &amp; <b>welcome</b></p><p>Part&nbsp;two&#39;s here</p>",
      release_date: "2026-12-08",
      duration_ms: 4_320_000,
      external_urls: { spotify: "https://open.spotify.com/episode/ep1" },
      ...over,
    },
  ],
});

test("shapeEpisode: the first episode, plain-text description, null without an id or a Spotify link", () => {
  assert.deepEqual(shapeEpisode(reply()), {
    id: "ep1",
    title: "The Episode",
    url: "https://open.spotify.com/episode/ep1",
    releaseDate: "2026-12-08",
    durationMs: 4_320_000,
    description: "Hello & welcome Part two's here",
  });
  assert.equal(shapeEpisode(reply({ id: null })), null);
  assert.equal(shapeEpisode(reply({ external_urls: { spotify: "javascript:alert(1)" } })), null);
  assert.equal(shapeEpisode({ items: [null] }), null);
  assert.equal(shapeEpisode({ items: [] }), null);
  assert.equal(shapeEpisode(null), null);
  assert.equal(shapeEpisode(reply({ duration_ms: "x" }))!.durationMs, null);
});

test("stripHtml: tags out, entities in, whitespace collapsed", () => {
  assert.equal(stripHtml("<p>A&lt;B</p>\n\n<br/>C &#x2014; D"), "A<B C — D");
  assert.equal(stripHtml("<p> </p>"), null);
  assert.equal(stripHtml(null), null);
});

test("episodeDuration: hours and minutes", () => {
  assert.equal(episodeDuration(4_320_000), "1h 12m");
  assert.equal(episodeDuration(2_700_000), "45m");
  assert.equal(episodeDuration(3_600_000), "1h");
  assert.equal(episodeDuration(10_000), "1m");
  assert.equal(episodeDuration(null), null);
});

test("episodeAge: New, Yesterday, N Days Ago, then the date", () => {
  assert.equal(episodeAge("2026-12-09", "2026-12-09"), "New");
  assert.equal(episodeAge("2026-12-08", "2026-12-09"), "Yesterday");
  assert.equal(episodeAge("2026-12-06", "2026-12-09"), "3 Days Ago");
  assert.equal(episodeAge("2026-11-25", "2026-12-09"), "14 Days Ago");
  assert.equal(episodeAge("2026-11-02", "2026-12-09"), "Nov 2");
  assert.equal(episodeAge("2025-11-02", "2026-12-09"), "Nov 2, 2025");
  assert.equal(episodeAge("2019-04", "2026-12-09"), null);
  assert.equal(episodeAge(null, "2026-12-09"), null);
});

test("podcastItem: an episode makes the card link to it and keys it by episode, so a new one is unseen", () => {
  const ep = shapeEpisode(reply())!;
  const withEp = podcastItem({ showId: "show1", name: "Show", imageUrl: null }, false, ep);
  assert.equal(withEp.key, "podcast:show1:ep1");
  assert.equal(withEp.href, "https://open.spotify.com/episode/ep1");
  assert.equal(withEp.episode?.id, "ep1");
  const bare = podcastItem({ showId: "show1", name: "Show", imageUrl: null }, false);
  assert.equal(bare.key, "podcast:show1");
  assert.equal(bare.href, "https://open.spotify.com/show/show1");
  assert.equal(bare.episode, null);
});
