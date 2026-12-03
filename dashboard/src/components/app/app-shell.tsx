"use client";

import * as React from "react";
import { usePathname } from "next/navigation";

import { AppSidebar } from "@/components/app/app-sidebar";
import { Topbar, type SearchResult } from "@/components/app/topbar";

interface AppShellProps {
  children: React.ReactNode;
  org: { name: string; plan: string; slug: string };
  user: { name: string; email: string; role: string };
  liveCalls: number;
  notifications: Array<{ id: string; title: string; description: string; tone: "success" | "danger" | "info" }>;
  searchIndex: SearchResult[];
  demoMode?: boolean;
}

const STORAGE_KEY = "vaani.sidebar.collapsed";

export function AppShell({ children, org, user, liveCalls, notifications, searchIndex, demoMode }: AppShellProps) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = React.useState(false);
  const [mobileOpen, setMobileOpen] = React.useState(false);

  React.useEffect(() => {
    setCollapsed(window.localStorage.getItem(STORAGE_KEY) === "1");
  }, []);

  React.useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  const toggle = React.useCallback(() => {
    setCollapsed((value) => {
      const next = !value;
      window.localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
      return next;
    });
  }, []);

  return (
    <div className="flex min-h-screen">
      {/* Desktop sidebar */}
      <aside
        className="hidden shrink-0 border-r border-sidebar-border/60 transition-[width] duration-200 lg:block"
        style={{ width: collapsed ? 64 : 240 }}
      >
        <div className="fixed top-0 bottom-0 left-0 z-40" style={{ width: collapsed ? 64 : 240 }}>
          <AppSidebar
            collapsed={collapsed}
            onToggle={toggle}
            org={org}
            user={user}
            liveCalls={liveCalls}
          />
        </div>
      </aside>

      {/* Mobile drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            aria-label="Close navigation"
            className="absolute inset-0 bg-black/50 backdrop-blur-[2px]"
            onClick={() => setMobileOpen(false)}
          />
          <div className="absolute top-0 bottom-0 left-0 w-[264px] shadow-2xl">
            <AppSidebar
              collapsed={false}
              onToggle={() => undefined}
              onNavigate={() => setMobileOpen(false)}
              org={org}
              user={user}
              liveCalls={liveCalls}
              mobile
            />
          </div>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar
          onOpenSidebar={() => setMobileOpen(true)}
          user={user}
          notifications={notifications}
          searchIndex={searchIndex}
          liveCalls={liveCalls}
        />
        <main className="flex-1 px-3 py-4 sm:px-5 lg:px-7 lg:py-6">
          <div className="mx-auto w-full max-w-[1280px]">
            {demoMode ? (
              <div className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-primary/20 bg-primary-soft/60 px-3 py-2 text-[12px] text-primary-soft-foreground">
                <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-semibold text-primary-foreground">
                  Demo
                </span>
                <span>
                  You are exploring a bundled Telugu real-estate dataset. Add your Supabase keys to switch to live data.
                </span>
                <a href="/settings/integrations" className="ml-auto font-medium underline underline-offset-2">
                  Connect Supabase
                </a>
              </div>
            ) : null}
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
