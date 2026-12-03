import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Download, Flag, MessageSquarePlus, PhoneIncoming, PhoneOutgoing } from "lucide-react";

import { getCall, getSessionContext } from "@/lib/data";
import { CALL_OUTCOME, CALL_STATUS, SENTIMENT } from "@/lib/constants";
import { formatCurrency, formatDateTime, formatDuration } from "@/lib/format";
import { PageHeader } from "@/components/app/page-header";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { CallTranscript } from "./call-transcript";
import { CallReview } from "./call-review";

export const metadata: Metadata = { title: "Call" };

export default async function CallDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [result, session] = await Promise.all([getCall(id), getSessionContext()]);
  if (!result) notFound();

  const { call, appointment } = result;
  const turns = result.turns ?? [];
  const canSeeTechnical = ["owner", "admin"].includes(session.user.role);
  const canWrite = ["owner", "admin", "agent"].includes(session.user.role);

  const summaryItems = [
    {
      label: "Lead",
      value: call.lead?.name ?? call.to_number,
      href: call.lead_id ? `/leads/${call.lead_id}` : undefined,
      sub: call.lead?.phone,
    },
    {
      label: "Campaign",
      value: call.campaign?.name ?? "Inbound",
      href: call.campaign_id ? `/campaigns/${call.campaign_id}` : undefined,
      sub: call.direction === "inbound" ? "Inbound call" : "Outbound call",
    },
    {
      label: "Agent",
      value: call.agent?.name ?? "—",
      href: `/agents/${call.agent_id}`,
      sub: call.agent_version_id ? "Pinned version" : "Latest published",
    },
    {
      label: "Outcome",
      value: <StatusBadge meta={CALL_OUTCOME[call.outcome]} size="sm" />,
      sub: call.status === "in_progress" ? "Call still in progress" : call.end_reason ?? undefined,
    },
    {
      label: "Duration",
      value: formatDuration(call.duration_seconds),
      sub: call.avg_response_ms ? `${call.avg_response_ms} ms avg response` : undefined,
    },
    {
      label: "Cost",
      value: formatCurrency(call.cost_total, "INR", 2),
      sub: call.usage.tokens ? `${call.usage.tokens.toLocaleString("en-IN")} tokens` : undefined,
    },
  ] as const;

  return (
    <div>
      <PageHeader
        breadcrumbs={[{ label: "Calls", href: "/calls" }, { label: call.lead?.name ?? call.to_number }]}
        title={call.lead?.name ?? call.to_number}
        description={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px]">
            <span className="flex items-center gap-1">
              {call.direction === "inbound" ? <PhoneIncoming className="size-3" /> : <PhoneOutgoing className="size-3" />}
              {call.direction === "inbound" ? `${call.from_number} → ${call.to_number}` : `${call.from_number} → ${call.to_number}`}
            </span>
            <span>{formatDateTime(call.created_at)}</span>
            {call.sentiment ? (
              <StatusBadge meta={SENTIMENT[call.sentiment]} showDot={false} size="sm" />
            ) : null}
            {call.flagged ? <Badge tone="warning">Flagged for review</Badge> : null}
          </span>
        }
        meta={<StatusBadge meta={CALL_STATUS[call.status]} size="lg" />}
        actions={
          <>
            <Button variant="outline" size="sm" disabled={!call.recording_path}>
              <Download /> Recording
            </Button>
            <Button variant="outline" size="sm">
              <Flag /> {call.flagged ? "Unflag" : "Flag"}
            </Button>
            {canWrite ? (
              <Button variant="outline" size="sm" asChild>
                <Link href="/knowledge">
                  <MessageSquarePlus /> Knowledge fix
                </Link>
              </Button>
            ) : null}
          </>
        }
      />

      {/* Summary strip */}
      <div className="mb-4 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-3 xl:grid-cols-6">
        {summaryItems.map((item) => (
          <div key={item.label} className="bg-card p-3">
            <p className="text-[10px] font-medium tracking-wide text-muted-foreground uppercase">{item.label}</p>
            <div className="mt-1 truncate text-[12.5px] font-medium">
              {"href" in item && item.href ? (
                <Link href={item.href} className="hover:text-primary hover:underline">
                  {item.value}
                </Link>
              ) : (
                item.value
              )}
            </div>
            {item.sub ? <p className="tabular truncate text-[10.5px] text-muted-foreground">{item.sub}</p> : null}
          </div>
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="min-w-0 xl:col-span-2">
          <CallTranscript call={call} turns={turns} />
        </div>
        <aside>
          <CallReview
            call={call}
            appointment={appointment}
            canSeeTechnical={canSeeTechnical}
            canWrite={canWrite}
          />
        </aside>
      </div>
    </div>
  );
}
