"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { homeSectionOrder, sectionLabel } from "@/lib/home-sections";
import { countSave } from "@/lib/save-count";
import { startSave } from "@/lib/saved-change";
import { TAP, TAP_Y } from "@/components/tap-area";

type Props = {
  initialOrder: string[] | null;
  initialHidden: string[];
  /** The saves counted when the page was read (lib/save-count.ts). */
  savesRead: number;
};

/** Profile-page editor for the Command Center layout: reorder sections with
 *  up/down arrows and toggle visibility. Persists to user_home_prefs. */
export function HomeSectionPrefs({ initialOrder, initialHidden, savesRead }: Props) {
  const [order, setOrder] = useState<string[]>(() => homeSectionOrder(initialOrder));
  const [hidden, setHidden] = useState<Set<string>>(new Set(initialHidden));
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");

  // The page is read again when the app is reopened (RefreshOnReturn): a layout saved elsewhere replaces the one on
  // screen, or the next change here would save the old one over it. Not while a save of this one is on its way, and not
  // one read before the latest save here.
  const [lastSave, setLastSave] = useState(0);
  const [read, setRead] = useState({ initialOrder, initialHidden, order, hidden });
  if (read.initialOrder !== initialOrder || read.initialHidden !== initialHidden) {
    const fresh = savesRead >= lastSave;
    const next = fresh ? { order: homeSectionOrder(initialOrder), hidden: new Set(initialHidden) } : read;
    setRead({ initialOrder, initialHidden, order: next.order, hidden: next.hidden });
    if (fresh && saveState !== "saving") {
      setOrder(next.order);
      setHidden(next.hidden);
    }
  }

  // What the server last accepted, and which save that was: a failed save puts the list back to it.
  const saved = useRef({ order, hidden, seq: 0 });
  const saveSeq = useRef(0);
  useEffect(() => {
    saved.current = { order: read.order, hidden: read.hidden, seq: saved.current.seq };
  }, [read.order, read.hidden]);
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (savedTimer.current) clearTimeout(savedTimer.current);
  }, []);

  async function persist(nextOrder: string[], nextHidden: Set<string>) {
    const seq = ++saveSeq.current;
    if (savedTimer.current) clearTimeout(savedTimer.current);
    setSaveState("saving");
    const saveEnded = startSave();
    try {
      const supabase = createClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("not signed in");
      const { error } = await supabase.from("user_home_prefs").upsert({
        user_id: user.id,
        section_order: nextOrder,
        hidden_sections: [...nextHidden],
        updated_at: new Date().toISOString(),
      });
      if (error) throw error;
      setLastSave(countSave());
      if (seq > saved.current.seq) saved.current = { order: nextOrder, hidden: nextHidden, seq };
      // Every save carries the whole layout, so only the newest one speaks for the screen.
      if (seq !== saveSeq.current) return;
      setSaveState("saved");
      savedTimer.current = setTimeout(() => setSaveState("idle"), 2000);
    } catch {
      if (seq !== saveSeq.current) return;
      setOrder(saved.current.order);
      setHidden(saved.current.hidden);
      setSaveState("error");
    } finally {
      saveEnded();
    }
  }

  function move(key: string, dir: -1 | 1) {
    const i = order.indexOf(key);
    const j = i + dir;
    if (j < 0 || j >= order.length) return;
    const next = [...order];
    [next[i], next[j]] = [next[j], next[i]];
    setOrder(next);
    persist(next, hidden);
  }

  function toggleHidden(key: string) {
    const next = new Set(hidden);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setHidden(next);
    persist(order, next);
  }

  function reset() {
    const defaultKeys = homeSectionOrder(null);
    setOrder(defaultKeys);
    const none = new Set<string>();
    setHidden(none);
    persist(defaultKeys, none);
  }

  return (
    <div>
      <div className="flex items-center justify-between px-3 py-2 max-sm:min-h-11 border-b border-border">
        <span className="text-[9px] font-mono text-muted-foreground">
          Order and visibility of Command Center sections
        </span>
        <div className="flex items-center gap-3">
          <span className="text-[9px] font-mono text-muted-foreground">
            {saveState === "saving" ? "Saving…" : saveState === "saved" ? "Saved ✓" : saveState === "error" ? "Save Failed" : ""}
          </span>
          <button
            onClick={reset}
            className={`${TAP} relative text-[9px] font-mono uppercase tracking-wider text-muted-foreground hover:text-foreground`}
          >
            Reset
          </button>
        </div>
      </div>
      <div className="divide-y divide-border">
        {order.map((key, i) => {
          const isHidden = hidden.has(key);
          return (
            <div key={key} className="flex items-center gap-2 px-3 py-1.5 max-sm:min-h-11">
              <span className="text-[9px] font-mono text-muted-foreground w-5 shrink-0">{i + 1}.</span>
              <span className={`text-xs font-mono flex-1 ${isHidden ? "line-through text-muted-foreground" : ""}`}>
                {sectionLabel(key)}
              </span>
              <button
                onClick={() => move(key, -1)}
                disabled={i === 0}
                aria-label={`Move ${sectionLabel(key)} up`}
                className={`${TAP} relative max-sm:mr-4 text-xs font-mono px-1.5 py-0.5 border border-border disabled:opacity-30 hover:border-foreground`}
              >
                ↑
              </button>
              <button
                onClick={() => move(key, 1)}
                disabled={i === order.length - 1}
                aria-label={`Move ${sectionLabel(key)} down`}
                className={`${TAP} relative max-sm:mr-1 text-xs font-mono px-1.5 py-0.5 border border-border disabled:opacity-30 hover:border-foreground`}
              >
                ↓
              </button>
              <button
                onClick={() => toggleHidden(key)}
                aria-label={`${isHidden ? "Show" : "Hide"} ${sectionLabel(key)}`}
                className={`${TAP_Y} before:inset-x-0 relative text-[9px] font-mono uppercase tracking-wider px-1.5 py-0.5 border border-border w-14 hover:border-foreground`}
              >
                {isHidden ? "Show" : "Hide"}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
