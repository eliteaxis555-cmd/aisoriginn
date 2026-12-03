import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { Building2, Mail, MapPin, Phone, ShieldCheck, UserRound } from "lucide-react";

import { getLead, getSessionContext, listMembers } from "@/lib/data";
import { LEAD_STATUS } from "@/lib/constants";
import { formatPhone, relativeTime } from "@/lib/format";
import { PageHeader } from "@/components/app/page-header";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, Separator } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/app/status-badge";
import { initials } from "@/lib/utils";
import { LeadActions } from "./lead-actions";
import { LeadTabs } from "./lead-tabs";

export const metadata: Metadata = { title: "Lead" };

export default async function LeadDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [result, session, members] = await Promise.all([getLead(id), getSessionContext(), listMembers()]);
  if (!result) notFound();

  const { lead, calls, appointments, campaigns } = result;
  const owner = members.find((member) => member.user_id === lead.owner_id);
  const canWrite = ["owner", "admin", "agent"].includes(session.user.role);
  const canSeePhone = session.user.role !== "viewer";

  return (
    <div>
      <PageHeader
        breadcrumbs={[{ label: "Leads", href: "/leads" }, { label: lead.name ?? lead.phone }]}
        title={lead.name ?? "Unnamed lead"}
        description={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px]">
            <span className="tabular flex items-center gap-1">
              <Phone className="size-3" /> {formatPhone(lead.phone, !canSeePhone)}
            </span>
            {lead.city ? (
              <span className="flex items-center gap-1">
                <MapPin className="size-3" /> {lead.city}
              </span>
            ) : null}
            <span className="flex items-center gap-1 capitalize">
              <Building2 className="size-3" /> {lead.source ?? "unknown source"}
            </span>
            <span className="flex items-center gap-1">
              <UserRound className="size-3" /> {owner?.full_name ?? "Unassigned"}
            </span>
          </span>
        }
        meta={
          <>
            <StatusBadge meta={LEAD_STATUS[lead.status]} size="lg" />
            {lead.do_not_call ? <Badge tone="danger">Do not call</Badge> : null}
            {lead.intent_score != null ? <Badge tone="neutral">Intent {lead.intent_score}</Badge> : null}
          </>
        }
        actions={<LeadActions lead={lead} canWrite={canWrite} />}
      />

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="min-w-0 xl:col-span-2">
          <LeadTabs
            lead={lead}
            calls={calls}
            appointments={appointments}
            campaigns={campaigns}
            canWrite={canWrite}
          />
        </div>

        <aside className="space-y-4">
          <Card>
            <CardHeader>
              <p className="text-[13.5px] font-semibold">Contact</p>
            </CardHeader>
            <CardContent className="space-y-2.5 text-[12px]">
              <div className="flex items-center gap-2">
                <Phone className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="tabular">{formatPhone(lead.phone, !canSeePhone)}</span>
                {lead.alt_phone ? (
                  <span className="tabular text-muted-foreground">/ {formatPhone(lead.alt_phone, !canSeePhone)}</span>
                ) : null}
              </div>
              <div className="flex items-center gap-2">
                <Mail className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate">{lead.email ?? "—"}</span>
              </div>
              <div className="flex items-center gap-2">
                <MapPin className="size-3.5 shrink-0 text-muted-foreground" />
                <span>{lead.city ?? "—"}</span>
              </div>
              <Separator className="my-1" />
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Owner</span>
                {owner ? (
                  <span className="flex items-center gap-1.5">
                    <Avatar className="size-5">
                      <AvatarFallback className="text-[9px]">{initials(owner.full_name)}</AvatarFallback>
                    </Avatar>
                    {owner.full_name}
                  </span>
                ) : (
                  <span className="text-muted-foreground">Unassigned</span>
                )}
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Created</span>
                <span>{relativeTime(lead.created_at)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Calls</span>
                <span className="tabular">{lead.call_count}</span>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <p className="text-[13.5px] font-semibold">Tags & source</p>
            </CardHeader>
            <CardContent className="space-y-2.5">
              <div className="flex flex-wrap gap-1.5">
                {lead.tags.length === 0 ? (
                  <span className="text-[11.5px] text-muted-foreground">No tags</span>
                ) : (
                  lead.tags.map((tag) => (
                    <Badge key={tag} tone="neutral" size="sm">
                      {tag}
                    </Badge>
                  ))
                )}
              </div>
              <div className="flex items-center justify-between text-[11.5px]">
                <span className="text-muted-foreground">Source</span>
                <span className="font-medium capitalize">{lead.source ?? "—"}</span>
              </div>
              {lead.source_detail ? (
                <div className="flex items-center justify-between gap-3 text-[11.5px]">
                  <span className="text-muted-foreground">Detail</span>
                  <span className="truncate text-right font-medium">{lead.source_detail}</span>
                </div>
              ) : null}
              <div className="flex items-center justify-between text-[11.5px]">
                <span className="text-muted-foreground">CRM</span>
                <span className="text-muted-foreground">{lead.crm_id ? "Linked" : "Not linked"}</span>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <p className="text-[13.5px] font-semibold">Consent & compliance</p>
            </CardHeader>
            <CardContent className="space-y-2.5">
              <div className="flex items-center justify-between text-[11.5px]">
                <span className="text-muted-foreground">Consent</span>
                <Badge
                  tone={lead.consent_status === "granted" ? "success" : lead.consent_status === "denied" ? "danger" : "muted"}
                  size="sm"
                >
                  {lead.consent_status}
                </Badge>
              </div>
              <div className="flex items-center justify-between text-[11.5px]">
                <span className="text-muted-foreground">Do not call</span>
                <Badge tone={lead.do_not_call ? "danger" : "neutral"} size="sm">
                  {lead.do_not_call ? "Yes" : "No"}
                </Badge>
              </div>
              {lead.dnc_reason ? (
                <p className="rounded-md bg-danger-soft px-2 py-1.5 text-[11px] text-danger-foreground">
                  {lead.dnc_reason}
                </p>
              ) : null}
              <p className="flex items-start gap-1.5 text-[10.5px] text-muted-foreground">
                <ShieldCheck className="mt-0.5 size-3 shrink-0" />
                Consent and do-not-call are checked before every dial. Recording access is audited.
              </p>
            </CardContent>
          </Card>

          {Object.keys(lead.custom_fields).length > 0 ? (
            <Card>
              <CardHeader>
                <p className="text-[13.5px] font-semibold">Custom fields</p>
              </CardHeader>
              <CardContent className="divide-y divide-border">
                {Object.entries(lead.custom_fields).map(([key, value]) => (
                  <div key={key} className="flex items-center justify-between gap-3 py-1.5 first:pt-0 last:pb-0">
                    <span className="text-[11px] text-muted-foreground capitalize">{key.replace(/_/g, " ")}</span>
                    <span className="text-[11.5px] font-medium">{value}</span>
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}

          <p className="px-1 text-[10.5px] text-subtle-foreground">
            Lead ID <span className="font-mono">{lead.id}</span> ·{" "}
            <Link href="/settings/api" className="hover:underline">
              API access
            </Link>
          </p>
        </aside>
      </div>
    </div>
  );
}
