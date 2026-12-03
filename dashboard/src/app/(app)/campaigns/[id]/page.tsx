import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  Bot,
  CalendarClock,
  CircleDollarSign,
  Clock3,
  PhoneOff,
  Radio,
  RefreshCw,
  ShieldCheck,
  Target,
  Users,
} from "lucide-react";

import { getCampaign, getSessionContext } from "@/lib/data";
import { CAMPAIGN_STATUS, LEAD_STATUS } from "@/lib/constants";
import { formatCurrency, formatDate, formatDateTime, formatNumber, formatPercent, pct } from "@/lib/format";
import { PageHeader } from "@/components/app/page-header";
import { StatusBadge } from "@/components/app/status-badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { CampaignControls } from "./campaign-controls";
import { CampaignTabs } from "./campaign-tabs";

export const metadata: Metadata = { title: "Campaign" };

const STAT_ICONS = {
  leads: Users,
  dialed: Radio,
  answered: Target,
  qualified: Target,
  booked: CalendarClock,
  failed: PhoneOff,
  remaining: Clock3,
  cost: CircleDollarSign,
};

export default async function CampaignDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [result, session] = await Promise.all([getCampaign(id), getSessionContext()]);
  if (!result) notFound();

  const { campaign, leads, calls, events, agent } = result;
  const canManage = ["owner", "admin"].includes(session.user.role);
  const liveCalls = calls.filter((call) => call.status === "in_progress");
  const remaining = Math.max(0, campaign.total_leads - campaign.dialed);

  const stats = [
    { key: "leads", label: "Total leads", value: formatNumber(campaign.total_leads) },
    { key: "dialed", label: "Dialed", value: formatNumber(campaign.dialed), sub: `${Math.round(pct(campaign.dialed, campaign.total_leads))}%` },
    { key: "answered", label: "Answered", value: formatNumber(campaign.answered), sub: campaign.dialed ? `${pct(campaign.answered, campaign.dialed).toFixed(0)}%` : undefined },
    { key: "qualified", label: "Qualified", value: formatNumber(campaign.qualified) },
    { key: "booked", label: "Booked", value: formatNumber(campaign.booked) },
    { key: "failed", label: "Failed", value: formatNumber(campaign.failed) },
    { key: "remaining", label: "Remaining", value: formatNumber(remaining) },
    { key: "cost", label: "Cost so far", value: formatCurrency(campaign.cost_total) },
  ] as const;

  return (
    <div>
      <PageHeader
        breadcrumbs={[{ label: "Campaigns", href: "/campaigns" }, { label: campaign.name }]}
        title={campaign.name}
        description={campaign.description ?? "No description yet."}
        meta={
          <>
            <StatusBadge meta={CAMPAIGN_STATUS[campaign.status]} size="lg" />
            {campaign.direction === "inbound" ? (
              <Badge tone="info">Inbound</Badge>
            ) : (
              <Badge tone="neutral">Outbound</Badge>
            )}
          </>
        }
        actions={canManage ? <CampaignControls campaign={campaign} /> : null}
      />

      {process.env.CAMPAIGN_DIAL_MODE !== "sip" ? (
        <Alert tone="warning" title="Dry-run dialing" className="mb-4">
          Telephony is not connected yet. Starting this campaign runs the real queue, concurrency and retry
          engine, but no phone is dialed.
        </Alert>
      ) : null}

      {/* Stat strip */}
      <div className="mb-4 grid grid-cols-2 divide-y divide-border overflow-hidden rounded-lg border border-border bg-card sm:grid-cols-4 sm:divide-y-0 xl:grid-cols-8">
        {stats.map((stat) => {
          const Icon = STAT_ICONS[stat.key as keyof typeof STAT_ICONS];
          return (
            <div key={stat.key} className="border-b border-border p-3 last:border-b-0 sm:border-r sm:border-b-0 sm:last:border-r-0 xl:border-b-0">
              <div className="flex items-center gap-1.5 text-[10.5px] font-medium tracking-wide text-muted-foreground">
                <Icon className="size-3" />
                {stat.label}
              </div>
              <div className="mt-1 flex items-baseline gap-1">
                <span className="tabular text-[19px] leading-none font-semibold">{stat.value}</span>
                {"sub" in stat && stat.sub ? (
                  <span className="tabular text-[10.5px] text-muted-foreground">{stat.sub}</span>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="min-w-0 xl:col-span-2">
          <CampaignTabs
            campaign={campaign}
            leads={leads}
            calls={calls}
            events={events}
            liveCalls={liveCalls}
          />
        </div>

        <aside className="space-y-4">
          <Card>
            <CardHeader>
              <p className="text-[13.5px] font-semibold">Agent</p>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-start gap-2.5">
                <div className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary-soft-foreground">
                  <Bot className="size-4" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-[12.5px] font-medium">{campaign.agent?.name ?? agent?.name ?? "—"}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {campaign.agent?.language ?? agent?.language ?? "te-IN"} ·{" "}
                    {campaign.agent_version_id ? "Pinned version" : "Latest published"}
                  </p>
                </div>
              </div>
              <div className="rounded-md border border-border bg-surface-muted/50 p-2.5">
                <p className="text-[11px] text-muted-foreground">
                  {agent?.disclosure_text ? "Disclosure and recording notice are enabled." : "No disclosure configured."}
                </p>
              </div>
              <Link
                href={`/agents/${campaign.agent_id}`}
                className="inline-flex text-[12px] font-medium text-primary hover:underline"
              >
                Open agent editor
              </Link>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <p className="text-[13.5px] font-semibold">Details</p>
            </CardHeader>
            <CardContent className="divide-y divide-border">
              {[
                ["Caller ID", campaign.phone_number?.e164 ?? "Not selected"],
                ["Time zone", campaign.timezone],
                ["Created", formatDate(campaign.created_at)],
                ["Started", campaign.started_at ? formatDateTime(campaign.started_at) : "Not started"],
                ["Ended", campaign.ended_at ? formatDateTime(campaign.ended_at) : "—"],
              ].map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
                  <span className="text-[11.5px] text-muted-foreground">{label}</span>
                  <span className="text-right text-[12px] font-medium">{value}</span>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <p className="text-[13.5px] font-semibold">Campaign engine</p>
              <RefreshCw className="size-3.5 text-muted-foreground" />
            </CardHeader>
            <CardContent className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11.5px] text-muted-foreground">Worker</span>
                <StatusBadge meta={CAMPAIGN_STATUS[campaign.status]} showDot={false} size="sm" />
              </div>
              <div className="rounded-md border border-border bg-surface-muted/50 p-2.5 font-mono text-[10.5px] text-muted-foreground">
                <p>campaign_id: {campaign.id}</p>
                <p>leads_queued: {leads.length}</p>
              </div>
              <p className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
                <ShieldCheck className="mt-0.5 size-3 shrink-0" />
                Supabase is the source of truth. The campaign worker reads this queue and writes call rows.
              </p>
              <div className="flex items-center justify-between border-t border-border pt-2">
                <span className="text-[11.5px] text-muted-foreground">Booked rate</span>
                <span className="tabular text-[12px] font-semibold">
                  {campaign.dialed ? formatPercent(pct(campaign.booked, campaign.dialed), 1) : "—"}
                </span>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <p className="text-[13.5px] font-semibold">Linked lead statuses</p>
            </CardHeader>
            <CardContent className="space-y-1.5">
              {Object.entries(
                leads.reduce<Record<string, number>>((acc, lead) => {
                  acc[lead.status] = (acc[lead.status] ?? 0) + 1;
                  return acc;
                }, {}),
              )
                .sort((a, b) => b[1] - a[1])
                .slice(0, 5)
                .map(([status, count]) => (
                  <div key={status} className="flex items-center justify-between text-[12px]">
                    <StatusBadge
                      meta={{ label: status.replace(/_/g, " "), tone: status === "done" ? "success" : status === "do_not_call" ? "danger" : "neutral" }}
                      showDot={false}
                      size="sm"
                    />
                    <span className="tabular font-medium">{count}</span>
                  </div>
                ))}
              {leads.length === 0 ? (
                <p className="text-[12px] text-muted-foreground">No leads attached yet.</p>
              ) : null}
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  );
}
