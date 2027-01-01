// The category tab row's look, shared by the masthead's CategoryNav (links) and /scroll's deck (buttons), so the two
// cannot drift: the row, each tab's type and spacing, and the accent underline.
import { cn } from "@/lib/utils";

export function CategoryTabRow({ children }: { children: React.ReactNode }) {
  return (
    <nav className="px-2 sm:px-6 flex items-center">
      <div className="flex items-center w-full sm:w-auto sm:gap-1">{children}</div>
    </nav>
  );
}

export function categoryTabClass(active: boolean, className?: string) {
  return cn(
    "relative flex-1 sm:flex-none text-center px-2 sm:px-4 py-2.5 text-[11px] sm:text-xs font-mono tracking-widest uppercase transition-colors",
    active ? "font-bold" : "text-muted-foreground",
    className,
  );
}

export function CategoryTabUnderline({ accent, active, className }: { accent: string; active: boolean; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("absolute bottom-0 left-0 right-0 h-0.5 transition-transform motion-reduce:transition-none origin-left", active ? "scale-x-100" : "scale-x-0", className)}
      style={{ backgroundColor: accent }}
    />
  );
}
