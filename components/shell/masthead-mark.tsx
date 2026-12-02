// The masthead's top-left slot: on phones, the round glass Back on a page with a way up, else the logo (passed in as
// children, so the server-rendered logo and date stay exactly as they are). From sm up the logo always shows.
"use client";

import { usePathname } from "next/navigation";
import { BackButton } from "@/components/shell/back-button";
import { trailFor } from "@/lib/nav";

export function MastheadMark({ children }: { children: React.ReactNode }) {
  const trail = trailFor(usePathname());
  if (trail.length === 0) return <>{children}</>;
  return (
    <>
      <div className="flex sm:hidden">
        <BackButton trail={trail} />
      </div>
      <div className="contents max-sm:hidden">{children}</div>
    </>
  );
}
