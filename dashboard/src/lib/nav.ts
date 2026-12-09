import type { LucideIcon } from "lucide-react";
import {
  BarChart3,
  Bot,
  CalendarDays,
  LayoutDashboard,
  LibraryBig,
  Megaphone,
  PhoneCall,
  Settings,
  Users,
} from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  badge?: "live" | number;
  exact?: boolean;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: "Workspace",
    items: [
      { href: "/overview", label: "Overview", icon: LayoutDashboard },
      { href: "/campaigns", label: "Campaigns", icon: Megaphone },
      { href: "/leads", label: "Leads", icon: Users },
      { href: "/calls", label: "Calls", icon: PhoneCall, badge: "live" },
      { href: "/appointments", label: "Appointments", icon: CalendarDays },
    ],
  },
  {
    label: "Agent",
    items: [
      { href: "/agents", label: "Agents", icon: Bot },
      { href: "/knowledge", label: "Knowledge", icon: LibraryBig },
    ],
  },
  {
    label: "Analyse",
    items: [{ href: "/reports", label: "Reports", icon: BarChart3 }],
  },
];

export const SETTINGS_NAV: NavItem[] = [
  { href: "/settings", label: "Settings", icon: Settings },
];

export const SETTINGS_TABS = [
  { href: "/settings", label: "Organization" },
  { href: "/settings/members", label: "Members" },
  { href: "/settings/numbers", label: "Phone numbers" },
  { href: "/settings/integrations", label: "Integrations" },
  { href: "/settings/providers", label: "Provider keys" },
  { href: "/settings/health", label: "System health" },
  { href: "/settings/api", label: "API & webhooks" },
  { href: "/settings/audit", label: "Audit log" },
  { href: "/settings/billing", label: "Usage & billing" },
];
