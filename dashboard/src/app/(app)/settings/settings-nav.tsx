"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { SETTINGS_TABS } from "@/lib/nav";
import { cn } from "@/lib/utils";

export function SettingsNav() {
  const pathname = usePathname();

  return (
    <nav className="scrollbar-thin -mx-1 flex gap-1 overflow-x-auto pb-1 xl:mx-0 xl:w-[190px] xl:shrink-0 xl:flex-col xl:overflow-visible">
      {SETTINGS_TABS.map((tab) => {
        const active = pathname === tab.href;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={cn(
              "shrink-0 rounded-md px-2.5 py-1.5 text-[12.5px] font-medium whitespace-nowrap transition-colors",
              active
                ? "bg-primary-soft text-primary-soft-foreground"
                : "text-muted-foreground hover:bg-surface-muted hover:text-foreground",
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
