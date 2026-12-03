"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Bell,
  Bot,
  CalendarCheck,
  CheckCircle2,
  Command,
  FileText,
  LogOut,
  Megaphone,
  Moon,
  PhoneCall,
  Search,
  Settings,
  Sun,
  User,
  Users,
  XCircle,
} from "lucide-react";
import { useTheme } from "next-themes";

import { cn, initials } from "@/lib/utils";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/primitives";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export interface SearchResult {
  id: string;
  type: "Lead" | "Campaign" | "Call" | "Document" | "Agent" | "Page";
  title: string;
  subtitle?: string;
  href: string;
}

interface TopbarProps {
  onOpenSidebar: () => void;
  user: { name: string; email: string; role: string };
  notifications: Array<{ id: string; title: string; description: string; tone: "success" | "danger" | "info" }>;
  searchIndex: SearchResult[];
  liveCalls: number;
}

export function Topbar({ onOpenSidebar, user, notifications, searchIndex, liveCalls }: TopbarProps) {
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = React.useState(false);
  const [searchOpen, setSearchOpen] = React.useState(false);

  React.useEffect(() => setMounted(true), []);

  React.useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-3 border-b border-border bg-background/85 px-3 backdrop-blur-md lg:px-5">
      <button
        onClick={onOpenSidebar}
        className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-surface-muted lg:hidden"
        aria-label="Open navigation"
      >
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M4 6h16M4 12h16M4 18h16" strokeLinecap="round" />
        </svg>
      </button>

      <button
        onClick={() => setSearchOpen(true)}
        className="group flex h-8 w-full max-w-[380px] items-center gap-2 rounded-md border border-border bg-card px-2.5 text-left text-[13px] text-subtle-foreground transition-colors hover:border-input hover:bg-surface-muted/60"
      >
        <Search className="size-3.5 shrink-0" />
        <span className="truncate">Search leads, campaigns, calls…</span>
        <kbd className="ml-auto hidden items-center gap-0.5 rounded border border-border bg-surface-muted px-1.5 py-0.5 font-sans text-[10px] text-muted-foreground sm:flex">
          <Command className="size-2.5" />K
        </kbd>
      </button>

      <div className="ml-auto flex items-center gap-1">
        {liveCalls > 0 ? (
          <Link
            href="/calls?status=in_progress"
            className="mr-1 hidden items-center gap-1.5 rounded-full border border-success/25 bg-success-soft px-2.5 py-1 text-[11px] font-medium text-success-foreground sm:flex"
          >
            <span className="relative flex size-1.5">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-70" />
              <span className="relative inline-flex size-1.5 rounded-full bg-success" />
            </span>
            {liveCalls} live {liveCalls === 1 ? "call" : "calls"}
          </Link>
        ) : null}

        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Toggle theme"
          onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
        >
          {mounted && resolvedTheme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" className="relative" aria-label="Notifications">
              <Bell className="size-4" />
              {notifications.length > 0 ? (
                <span className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-danger ring-2 ring-background" />
              ) : null}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-[340px] p-0">
            <div className="flex items-center justify-between border-b border-border px-3 py-2.5">
              <p className="text-[13px] font-semibold">Notifications</p>
              <Badge tone="muted">{notifications.length} new</Badge>
            </div>
            <div className="max-h-[320px] overflow-y-auto">
              {notifications.length === 0 ? (
                <p className="px-3 py-6 text-center text-[13px] text-muted-foreground">
                  You&apos;re all caught up.
                </p>
              ) : (
                notifications.map((item) => (
                  <div key={item.id} className="flex gap-2.5 border-b border-border/60 px-3 py-2.5 last:border-0">
                    <div
                      className={cn(
                        "mt-0.5 grid size-6 shrink-0 place-items-center rounded-full",
                        item.tone === "success" && "bg-success-soft text-success-foreground",
                        item.tone === "danger" && "bg-danger-soft text-danger-foreground",
                        item.tone === "info" && "bg-info-soft text-info-foreground",
                      )}
                    >
                      {item.tone === "danger" ? (
                        <XCircle className="size-3.5" />
                      ) : item.tone === "success" ? (
                        <CheckCircle2 className="size-3.5" />
                      ) : (
                        <Bell className="size-3.5" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-[12.5px] font-medium">{item.title}</p>
                      <p className="mt-0.5 text-[11.5px] leading-snug text-muted-foreground">{item.description}</p>
                    </div>
                  </div>
                ))
              )}
            </div>
            <div className="border-t border-border p-1">
              <DropdownMenuItem asChild>
                <Link href="/overview" className="justify-center text-[12px]">
                  Go to overview
                </Link>
              </DropdownMenuItem>
            </div>
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="ml-0.5 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <Avatar className="size-8 border border-border">
                <AvatarFallback>{initials(user.name)}</AvatarFallback>
              </Avatar>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel className="normal-case">
              <p className="text-[13px] font-medium text-foreground">{user.name}</p>
              <p className="truncate text-[11px] font-normal text-muted-foreground">{user.email}</p>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link href="/settings">
                <User /> Profile
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/settings">
                <Settings /> Settings
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={async () => {
                const supabase = getSupabaseBrowserClient();
                await supabase?.auth.signOut();
                window.location.assign("/login");
              }}
            >
              <LogOut /> Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <CommandSearchDialog
        open={searchOpen}
        onOpenChange={setSearchOpen}
        results={searchIndex}
        onNavigate={(href) => {
          setSearchOpen(false);
          router.push(href);
        }}
      />
    </header>
  );
}

const TYPE_ICON: Record<SearchResult["type"], React.ElementType> = {
  Lead: Users,
  Campaign: Megaphone,
  Call: PhoneCall,
  Document: FileText,
  Agent: Bot,
  Page: CalendarCheck,
};

function CommandSearchDialog({
  open,
  onOpenChange,
  results,
  onNavigate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  results: SearchResult[];
  onNavigate: (href: string) => void;
}) {
  const [query, setQuery] = React.useState("");

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return results.slice(0, 8);
    return results
      .filter(
        (item) =>
          item.title.toLowerCase().includes(q) ||
          item.subtitle?.toLowerCase().includes(q) ||
          item.type.toLowerCase().includes(q),
      )
      .slice(0, 12);
  }, [query, results]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="top-[15%] max-w-xl translate-y-0 gap-0 overflow-hidden p-0" showClose={false}>
        <DialogHeader className="sr-only">
          <DialogTitle>Search</DialogTitle>
          <DialogDescription>Search leads, campaigns, calls, documents and pages.</DialogDescription>
        </DialogHeader>
        <div className="flex items-center gap-2 border-b border-border px-3">
          <Search className="size-4 text-muted-foreground" />
          <input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search by name, phone, campaign or page…"
            className="h-11 w-full bg-transparent text-sm outline-none placeholder:text-subtle-foreground"
          />
          <kbd className="rounded border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground">Esc</kbd>
        </div>
        <div className="max-h-[340px] overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <p className="px-3 py-8 text-center text-[13px] text-muted-foreground">
              No results for “{query}”.
            </p>
          ) : (
            filtered.map((item) => {
              const Icon = TYPE_ICON[item.type];
              return (
                <button
                  key={`${item.type}-${item.id}`}
                  onClick={() => onNavigate(item.href)}
                  className="flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left transition-colors hover:bg-surface-muted"
                >
                  <div className="grid size-7 shrink-0 place-items-center rounded-md bg-surface-muted text-muted-foreground">
                    <Icon className="size-3.5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium">{item.title}</p>
                    {item.subtitle ? (
                      <p className="truncate text-[11.5px] text-muted-foreground">{item.subtitle}</p>
                    ) : null}
                  </div>
                  <Badge tone="muted" size="sm">
                    {item.type}
                  </Badge>
                </button>
              );
            })
          )}
        </div>
        <div className="flex items-center gap-3 border-t border-border bg-surface-muted/50 px-3 py-2 text-[10.5px] text-muted-foreground">
          <span>↑↓ to move</span>
          <span>↵ to open</span>
          <span className="ml-auto">Telugu text is searchable</span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
