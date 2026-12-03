"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AudioLines, ChevronsUpDown, PanelLeftClose, PanelLeftOpen, Plus } from "lucide-react";

import { NAV_GROUPS, SETTINGS_NAV, type NavItem } from "@/lib/nav";
import { cn, initials } from "@/lib/utils";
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

interface SidebarProps {
  collapsed: boolean;
  onToggle: () => void;
  onNavigate?: () => void;
  org: { name: string; plan: string; slug: string };
  user: { name: string; email: string; role: string };
  liveCalls: number;
  mobile?: boolean;
}

function isActive(pathname: string, href: string) {
  if (href === "/overview") return pathname === "/overview" || pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

function NavLink({
  item,
  active,
  collapsed,
  onNavigate,
  liveCalls,
}: {
  item: NavItem;
  active: boolean;
  collapsed: boolean;
  onNavigate?: () => void;
  liveCalls: number;
}) {
  const Icon = item.icon;
  const showLive = item.badge === "live" && liveCalls > 0;

  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      title={collapsed ? item.label : undefined}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group relative flex h-9 items-center gap-2.5 rounded-md px-2.5 text-[13px] font-medium transition-colors",
        collapsed && "justify-center px-0",
        active
          ? "bg-sidebar-accent text-white"
          : "text-sidebar-foreground/75 hover:bg-sidebar-accent/60 hover:text-white",
      )}
    >
      {active ? (
        <span className="absolute top-1/2 left-0 h-4 w-[2px] -translate-y-1/2 rounded-r bg-sidebar-primary" />
      ) : null}
      <Icon
        className={cn(
          "size-4 shrink-0",
          active ? "text-sidebar-primary" : "text-sidebar-muted group-hover:text-sidebar-foreground",
        )}
      />
      {!collapsed ? <span className="truncate">{item.label}</span> : null}
      {showLive && !collapsed ? (
        <span className="ml-auto flex items-center gap-1 rounded-full bg-success/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
          <span className="size-1.5 animate-pulse rounded-full bg-emerald-400" />
          {liveCalls}
        </span>
      ) : null}
      {showLive && collapsed ? (
        <span className="absolute top-1.5 right-2 size-1.5 rounded-full bg-emerald-400" />
      ) : null}
    </Link>
  );
}

export function AppSidebar({
  collapsed,
  onToggle,
  onNavigate,
  org,
  user,
  liveCalls,
  mobile = false,
}: SidebarProps) {
  const pathname = usePathname();
  const isCollapsed = collapsed && !mobile;

  return (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      {/* Brand */}
      <div
        className={cn(
          "flex h-14 shrink-0 items-center gap-2.5 border-b border-sidebar-border px-3",
          isCollapsed && "justify-center px-0",
        )}
      >
        <div className="grid size-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-violet-500 to-indigo-600 shadow-sm">
          <AudioLines className="size-4 text-white" strokeWidth={2.2} />
        </div>
        {!isCollapsed ? (
          <div className="min-w-0">
            <p className="truncate text-[13px] leading-tight font-semibold text-white">Vaani</p>
            <p className="truncate text-[10px] leading-tight text-sidebar-muted">Voice agent console</p>
          </div>
        ) : null}
      </div>

      {/* Org switcher */}
      <div className={cn("px-2 pt-2", isCollapsed && "px-1.5")}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              className={cn(
                "flex w-full items-center gap-2 rounded-md border border-sidebar-border bg-sidebar-accent/40 px-2 py-1.5 text-left transition-colors hover:bg-sidebar-accent",
                isCollapsed && "justify-center px-0",
              )}
            >
              <Avatar className="size-6 rounded-md">
                <AvatarFallback className="rounded-md bg-violet-500/20 text-[10px] text-violet-200">
                  {initials(org.name)}
                </AvatarFallback>
              </Avatar>
              {!isCollapsed ? (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12px] font-medium text-white">{org.name}</span>
                    <span className="block truncate text-[10px] capitalize text-sidebar-muted">
                      {org.plan} plan
                    </span>
                  </span>
                  <ChevronsUpDown className="size-3.5 shrink-0 text-sidebar-muted" />
                </>
              ) : null}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-60">
            <DropdownMenuLabel>Organizations</DropdownMenuLabel>
            <DropdownMenuItem className="gap-2">
              <Avatar className="size-6 rounded-md">
                <AvatarFallback className="rounded-md text-[10px]">{initials(org.name)}</AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <p className="truncate text-[13px] font-medium">{org.name}</p>
                <p className="truncate text-[11px] text-muted-foreground capitalize">{org.plan} plan</p>
              </div>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link href="/settings">Organization settings</Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/orgs">Switch or create organization</Link>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Nav */}
      <nav className="scrollbar-thin mt-3 flex-1 overflow-y-auto px-2 pb-2">
        {NAV_GROUPS.map((group) => (
          <div key={group.label} className="mb-4 last:mb-0">
            {!isCollapsed ? (
              <p className="mb-1 px-2.5 text-[10px] font-semibold tracking-[0.08em] text-sidebar-muted uppercase">
                {group.label}
              </p>
            ) : (
              <div className="mx-auto mb-2 h-px w-6 bg-sidebar-border" />
            )}
            <div className="space-y-0.5">
              {group.items.map((item) => (
                <NavLink
                  key={item.href}
                  item={item}
                  active={isActive(pathname, item.href)}
                  collapsed={isCollapsed}
                  onNavigate={onNavigate}
                  liveCalls={liveCalls}
                />
              ))}
            </div>
          </div>
        ))}
      </nav>

      {/* Quick action + settings + user */}
      <div className={cn("shrink-0 border-t border-sidebar-border p-2", isCollapsed && "px-1.5")}>
        {!isCollapsed ? (
          <Button asChild size="sm" className="mb-2 w-full justify-start bg-sidebar-primary text-white hover:bg-sidebar-primary/90">
            <Link href="/campaigns/new" onClick={onNavigate}>
              <Plus className="size-3.5" />
              New campaign
            </Link>
          </Button>
        ) : null}
        <div className="space-y-0.5">
          {SETTINGS_NAV.map((item) => (
            <NavLink
              key={item.href}
              item={item}
              active={isActive(pathname, item.href)}
              collapsed={isCollapsed}
              onNavigate={onNavigate}
              liveCalls={liveCalls}
            />
          ))}
        </div>
        <div
          className={cn(
            "mt-2 flex items-center gap-2 rounded-md px-1.5 py-1.5",
            isCollapsed && "justify-center px-0",
          )}
        >
          <Avatar className="size-7">
            <AvatarFallback className="bg-sidebar-accent text-[10px] text-white">
              {initials(user.name)}
            </AvatarFallback>
          </Avatar>
          {!isCollapsed ? (
            <div className="min-w-0 flex-1">
              <p className="truncate text-[12px] font-medium text-white">{user.name}</p>
              <p className="truncate text-[10px] text-sidebar-muted">{user.email}</p>
            </div>
          ) : null}
        </div>
        {!mobile ? (
          <button
            onClick={onToggle}
            className={cn(
              "mt-1 flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-[12px] text-sidebar-muted transition-colors hover:bg-sidebar-accent hover:text-white",
              isCollapsed && "justify-center px-0",
            )}
          >
            {isCollapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
            {!isCollapsed ? "Collapse sidebar" : null}
          </button>
        ) : null}
      </div>
    </div>
  );
}
