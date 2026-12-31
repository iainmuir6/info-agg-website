"use client";

import { createClient } from "@/lib/supabase/client";
import { useRouter } from "next/navigation";
import { useState } from "react";

export function SignOutButton() {
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const router = useRouter();

  async function handleSignOut() {
    setLoading(true);
    setFailed(false);
    const { error } = await createClient()
      .auth.signOut({ scope: "local" })
      .catch((e: unknown) => ({ error: e }));
    if (error) {
      setFailed(true);
      setLoading(false);
      return;
    }
    router.push("/");
    // The header is drawn on the server, so it reads the ended session only when asked again.
    router.refresh();
  }

  return (
    <span className="flex items-center gap-2">
      {failed && <span role="alert" className="text-[10px] font-mono text-red-500">Couldn&apos;t Sign Out</span>}
      <button
        onClick={handleSignOut}
        disabled={loading}
        className="text-[10px] font-mono tracking-widest uppercase border border-border px-3 py-1.5 text-muted-foreground hover:text-foreground hover:border-foreground transition-colors disabled:opacity-50"
      >
        {loading ? "SIGNING OUT…" : "SIGN OUT"}
      </button>
    </span>
  );
}
