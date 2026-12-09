"use client";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Laptop, Moon, Sun, User } from "lucide-react";
import { useTheme } from "next-themes";
import Link from "next/link";

const BUBBLE =
  "flex items-center justify-center w-7 h-7 rounded-full border border-border text-[10px] font-mono font-bold tracking-wider text-muted-foreground hover:text-foreground hover:border-foreground transition-colors";

/**
 * The signed-in profile bubble. On a phone it opens a menu holding the theme choice and a link to /profile, so the
 * separate theme button leaves the masthead row (Iain, 2026-12-09); from sm it stays a plain link with the theme
 * button beside it.
 */
export function ProfileMenu({ initials }: { initials: string }) {
  const { theme, setTheme } = useTheme();
  return (
    <>
      <Link href="/profile" aria-label="Profile" className={`${BUBBLE} max-sm:hidden`}>
        {initials}
      </Link>
      <div className="sm:hidden">
        {/* Not modal: a modal menu locks the page and hides its scroll bar, shifting the page (Iain, 2026-12-09). */}
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger aria-label="Profile Menu" className={`${BUBBLE} outline-none focus-visible:ring-2 focus-visible:ring-ring`}>
            {initials}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-40">
            <DropdownMenuItem asChild className="flex gap-2">
              <Link href="/profile">
                <User size={16} className="text-muted-foreground" />
                <span>Profile</span>
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuRadioGroup value={theme} onValueChange={setTheme}>
              <DropdownMenuRadioItem className="flex gap-2" value="light">
                <Sun size={16} className="text-muted-foreground" />
                <span>Light</span>
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem className="flex gap-2" value="dark">
                <Moon size={16} className="text-muted-foreground" />
                <span>Dark</span>
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem className="flex gap-2" value="system">
                <Laptop size={16} className="text-muted-foreground" />
                <span>System</span>
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </>
  );
}
