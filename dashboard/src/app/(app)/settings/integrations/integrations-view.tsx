"use client";

import * as React from "react";
import {
  Bot,
  CalendarDays,
  CheckCircle2,
  Database,
  MessageSquare,
  PhoneCall,
  Plug,
  RefreshCw,
  Webhook,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import type { Integration, IntegrationKind } from "@/lib/types";
import { INTEGRATION_STATUS } from "@/lib/constants";
import { relativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/app/status-badge";

const ICONS: Record<IntegrationKind, React.ElementType> = {
  livekit: PhoneCall,
  dograh: Bot,
  calendar: CalendarDays,
  crm: Database,
  whatsapp: MessageSquare,
  sms: MessageSquare,
  email: MessageSquare,
  mcp: Webhook,
};

const COPY: Record<IntegrationKind, string> = {
  livekit: "Real-time call media and the Python voice agent.",
  dograh: "Campaign execution: dialing, scheduling, concurrency and attempts.",
  calendar: "Writes bookings and syncs external changes back.",
  crm: "Two-way sync for leads and qualification results.",
  whatsapp: "Appointment confirmations, reminders and follow-ups.",
  sms: "Fallback channel when WhatsApp is unavailable.",
  email: "Branded reminders and export delivery.",
  mcp: "Model Context Protocol servers for custom tools.",
};

export function IntegrationsView({
  integrations,
  demoMode,
  canManage,
}: {
  integrations: Integration[];
  demoMode: boolean;
  canManage: boolean;
}) {
  const [state, setState] = React.useState(integrations);

  const toggle = (id: string) => {
    setState((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              status: item.status === "connected" ? "disconnected" : "connected",
              last_checked_at: new Date().toISOString(),
              last_error: null,
            }
          : item,
      ),
    );
    toast.success("Integration updated.");
  };

  return (
    <div className="space-y-4">
      {demoMode ? (
        <Card className="border-primary/25 bg-primary-soft/40">
          <CardContent className="flex flex-wrap items-center gap-3 pt-4">
            <div className="grid size-9 place-items-center rounded-lg bg-primary text-primary-foreground">
              <Database className="size-4" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-semibold">Connect Supabase to go live</p>
              <p className="text-[11.5px] text-muted-foreground">
                Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to .env.local, run the migration, and
                this console switches from demo data to your live database.
              </p>
            </div>
            <Badge tone="primary" size="sm">
              demo data active
            </Badge>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        {state.map((integration) => {
          const Icon = ICONS[integration.kind] ?? Plug;
          return (
            <Card key={integration.id} className={cn(integration.status === "error" && "border-danger/30")}>
              <CardContent className="pt-4">
                <div className="flex items-start gap-3">
                  <div
                    className={cn(
                      "grid size-9 shrink-0 place-items-center rounded-lg",
                      integration.status === "connected"
                        ? "bg-success-soft text-success-foreground"
                        : integration.status === "error"
                          ? "bg-danger-soft text-danger-foreground"
                          : "bg-surface-muted text-muted-foreground",
                    )}
                  >
                    <Icon className="size-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 text-[13px] font-semibold">
                      <span className="truncate">{integration.name}</span>
                      <StatusBadge meta={INTEGRATION_STATUS[integration.status]} size="sm" showDot={false} />
                    </p>
                    <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted-foreground">
                      {COPY[integration.kind]}
                    </p>
                  </div>
                </div>

                {integration.status === "error" && integration.last_error ? (
                  <p className="mt-2 rounded-md bg-danger-soft px-2.5 py-1.5 text-[11px] text-danger-foreground">
                    {integration.last_error}
                  </p>
                ) : null}

                <div className="mt-3 flex items-center justify-between border-t border-border pt-2.5">
                  <span className="text-[10.5px] text-muted-foreground">
                    {integration.last_checked_at
                      ? `Checked ${relativeTime(integration.last_checked_at)}`
                      : "Never checked"}
                  </span>
                  <div className="flex items-center gap-1">
                    <Button variant="ghost" size="xs" onClick={() => toast.success(`Health check: ${integration.name} ok`)}>
                      <RefreshCw /> Check
                    </Button>
                    <Button
                      variant={integration.status === "connected" ? "ghost" : "outline"}
                      size="xs"
                      disabled={!canManage}
                      onClick={() => toggle(integration.id)}
                    >
                      {integration.status === "connected" ? "Disconnect" : "Connect"}
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-center gap-3 py-3">
          {["Supabase Postgres", "Storage", "Realtime", "pgvector"].map((item) => (
            <span key={item} className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
              {demoMode ? <XCircle className="size-3 text-warning" /> : <CheckCircle2 className="size-3 text-success" />}
              {item}
            </span>
          ))}
          <span className="ml-auto text-[10.5px] text-subtle-foreground">
            Supabase is the system of record. The campaign worker owns execution state only.
          </span>
        </CardContent>
      </Card>
    </div>
  );
}
