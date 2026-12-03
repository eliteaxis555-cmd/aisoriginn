import Link from "next/link";
import {
  ArrowRight,
  CalendarCheck,
  CalendarDays,
  CheckCircle2,
  Circle,
  Clock,
  IndianRupee,
  Megaphone,
  PhoneCall,
  PhoneIncoming,
  Sparkles,
  Target,
  Users,
} from "lucide-react";

import { getDashboardSummary, getSessionContext, listAgents, listAppointments, listCampaigns, listDocuments, listLeads, type RangeKey } from "@/lib/data";
import { CALL_OUTCOME, CAMPAIGN_STATUS } from "@/lib/constants";
import { formatCurrency, formatDate, formatDuration, formatPercent, formatTime, pct } from "@/lib/format";
import { PageHeader, SectionHeader } from "@/components/app/page-header";
import { StatTile } from "@/components/app/stat-tile";
import { StatusBadge } from "@/components/app/status-badge";
import { RangeSelector } from "@/components/app/range-selector";
import { LiveCalls } from "@/components/app/live-calls";
import { CallsChart, ChartLegend } from "@/components/charts/calls-chart";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress, Separator } from "@/components/ui/primitives";
import { Alert } from "@/components/ui/alert";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const SETUP_STEPS = [
  { key: "agent", label: "Connect your voice agent", href: "/agents", done: true },
  { key: "calendar", label: "Connect a calendar", href: "/appointments/settings", done: true },
  { key: "knowledge", label: "Add knowledge documents", href: "/knowledge", done: true },
  { key: "leads", label: "Import your first leads", href: "/leads/import", done: true },
  { key: "campaign", label: "Create a campaign", href: "/campaigns/new", done: true },
  { key: "test", label: "Make a test call", href: "/agents", done: false },
];export default async function OverviewPage({
  searchParams,
}: {
  searchParams: Promise<{ range?: string }>;
}) {
  const { range } = await searchParams;
  const selectedRange = (range === "today" || range === "30d" ? range : "7d") as RangeKey;

  const [session, summary, agents, campaigns, documents, leads, appointmentData] = await Promise.all([
    getSessionContext(),
    getDashboardSummary(selectedRange),
    listAgents(),
    listCampaigns(),
    listDocuments(),
    listLeads(),
    listAppointments(),
  ]);

  const liveSetupSteps = [
    {
      key: "agent",
      label: "Connect your voice agent",
      href: "/agents",
      done: agents.some((agent) => agent.status === "published"),
    },
    {
      key: "calendar",
      label: "Connect a calendar",
      href: "/appointments/settings",
      done: appointmentData.calendar?.status === "connected",
    },
    {
      key: "knowledge",
      label: "Add knowledge documents",
      href: "/knowledge",
      done: documents.some((document) => document.status === "ready"),
    },
    {
      key: "leads",
      label: "Import your first leads",
      href: "/leads/import",
      done: leads.length > 0,
    },
    {
      key: "campaign",
      label: "Create a campaign",
      href: "/campaigns/new",
      done: campaigns.length > 0,
    },
    {
      key: "test",
      label: "Make a test call",
      href: "/agents",
      done: summary.calls > 0,
    },
  ];

  const setupSteps = session.demoMode ? SETUP_STEPS : liveSetupSteps;

  const firstName = session.user.name.split(" ")[0];
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const completedSetup = setupSteps.filter((step) => step.done).length;
  const setupComplete = completedSetup === setupSteps.length;
  const answerRate = summary.answer_rate;

  return (
    <div>
      <PageHeader
        title={`${greeting}, ${firstName}`}
        description={`Here is how ${session.org.name} is performing. ${formatDate(new Date(), "EEEE, d MMMM yyyy")}.`}
        actions={<RangeSelector value={selectedRange} />}
      />

      {summary.alerts.length > 0 ? (
        <div className="mb-4 space-y-2">
          {summary.alerts.map((alert) => (
            <Alert key={alert.id} tone={alert.tone} title={alert.title}>
              {alert.description}
            </Alert>
          ))}
        </div>
      ) : null}

      {/* Row 1 — stat tiles */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <StatTile
          label="Calls"
          value={summary.calls.toLocaleString("en-IN")}
          delta={summary.deltas.calls}
          icon={PhoneCall}
        />
        <StatTile
          label="Answer rate"
          value={formatPercent(answerRate, 1)}
          delta={summary.deltas.answer_rate}
          icon={PhoneIncoming}
        />
        <StatTile
          label="Qualified leads"
          value={summary.qualified.toLocaleString("en-IN")}
          delta={summary.deltas.qualified}
          icon={Target}
        />
        <StatTile
          label="Appointments booked"
          value={summary.booked.toLocaleString("en-IN")}
          delta={summary.deltas.booked}
          icon={CalendarCheck}
        />
        <StatTile
          label="Average call length"
          value={formatDuration(Math.round(summary.avg_duration_seconds))}
          delta={summary.deltas.avg_duration_seconds}
          icon={Clock}
          invertDelta
        />
        <StatTile
          label="Cost"
          value={formatCurrency(summary.cost)}
          delta={summary.deltas.cost}
          icon={IndianRupee}
          invertDelta
        />
      </div>

      {/* Row 2 — live calls + setup */}
      <div className={`mt-4 grid gap-4 ${setupComplete ? "" : "xl:grid-cols-3"}`}>
        <Card className={setupComplete ? "flex flex-col" : "flex flex-col xl:col-span-2"}>
          <CardHeader className="flex-row items-center justify-between">
            <SectionHeader
              title={
                <span className="flex items-center gap-2">
                  Live calls
                  <span className="rounded-full bg-success-soft px-1.5 py-0.5 text-[10px] font-semibold text-success-foreground">
                    {summary.live_calls.length}
                  </span>
                </span>
              }
              description="Calls in progress right now across every campaign."
            />
            <Button variant="ghost" size="sm" asChild>
              <Link href="/calls?status=in_progress">
                View all <ArrowRight className="size-3.5" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col">
            <LiveCalls calls={summary.live_calls} />
            <div className="mt-auto pt-3">
              <Separator />
              <div className="grid grid-cols-3 gap-3 pt-3">
                {[
                  { label: "In progress", value: summary.live_calls.length },
                  {
                    label: "Avg response",
                    value: summary.live_calls.length
                      ? `${Math.round(
                          summary.live_calls.reduce((sum, call) => sum + (call.avg_response_ms ?? 0), 0) /
                            summary.live_calls.length,
                        )} ms`
                      : "—",
                  },
                  {
                    label: "Positive tone",
                    value: summary.live_calls.filter((call) => call.sentiment === "positive").length,
                  },
                ].map((item) => (
                  <div key={item.label}>
                    <p className="text-[10px] text-muted-foreground">{item.label}</p>
                    <p className="tabular text-[13px] font-semibold">{item.value}</p>
                  </div>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>

        {!setupComplete ? (
          <Card>
            <CardHeader className="flex-row items-start justify-between">
              <SectionHeader
                title="Finish setting up"
                description={`${completedSetup} of ${setupSteps.length} steps done`}
              />
              <span className="grid size-8 place-items-center rounded-full bg-primary-soft text-primary-soft-foreground">
                <Sparkles className="size-4" />
              </span>
            </CardHeader>
            <CardContent className="space-y-3">
              <Progress value={(completedSetup / setupSteps.length) * 100} />
              <ul className="space-y-0.5">
                {setupSteps.map((step) => (
                  <li key={step.key}>
                    <Link
                      href={step.href}
                      className="group flex items-center gap-2 rounded-md px-1.5 py-1.5 -mx-1.5 transition-colors hover:bg-surface-muted"
                    >
                      {step.done ? (
                        <CheckCircle2 className="size-4 shrink-0 text-success" />
                      ) : (
                        <Circle className="size-4 shrink-0 text-border" />
                      )}
                      <span
                        className={`text-[12.5px] ${step.done ? "text-muted-foreground line-through decoration-border" : "font-medium"}`}
                      >
                        {step.label}
                      </span>
                      {!step.done ? (
                        <ArrowRight className="ml-auto size-3.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                      ) : null}
                    </Link>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ) : null}
      </div>

      {/* Row 3 — chart + today's appointments */}
      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader className="flex-row items-center justify-between">
            <SectionHeader title="Calls per day" description="Answered, no answer and failed attempts." />
            <ChartLegend
              items={[
                { label: "Answered", color: "var(--chart-1)" },
                { label: "No answer", color: "var(--chart-3)" },
                { label: "Failed", color: "var(--chart-4)" },
              ]}
            />
          </CardHeader>
          <CardContent>
            <CallsChart data={summary.series} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <SectionHeader
              title="Today's appointments"
              description={`${summary.appointments_today.length} site visits scheduled`}
            />
            <Button variant="ghost" size="sm" asChild>
              <Link href="/appointments">Open</Link>
            </Button>
          </CardHeader>
          <CardContent className="space-y-1">
            {summary.appointments_today.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-8 text-center">
                <CalendarDays className="size-5 text-subtle-foreground" />
                <p className="text-[12.5px] text-muted-foreground">No visits booked for today.</p>
              </div>
            ) : (
              summary.appointments_today.map((appointment) => (
                <Link
                  key={appointment.id}
                  href="/appointments"
                  className="flex items-center gap-3 rounded-md px-1.5 py-2 -mx-1.5 transition-colors hover:bg-surface-muted"
                >
                  <div className="w-14 shrink-0 text-center">
                    <p className="tabular text-[12.5px] font-semibold">{formatTime(appointment.starts_at)}</p>
                    <p className="text-[10px] text-muted-foreground">
                      {formatDuration(
                        Math.round(
                          (new Date(appointment.ends_at).getTime() - new Date(appointment.starts_at).getTime()) / 1000,
                        ),
                      )}
                    </p>
                  </div>
                  <div className="h-8 w-px bg-border" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[12.5px] font-medium">{appointment.lead?.name ?? "Lead"}</p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {appointment.location?.name ?? "Site office"}
                    </p>
                  </div>
                  <StatusBadge
                    meta={{ label: appointment.status.replace("_", " "), tone: appointment.status === "completed" ? "success" : appointment.status === "no_show" ? "warning" : "primary" }}
                    showDot={false}
                    size="sm"
                  />
                </Link>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Row 4 — running campaigns + recent calls */}
      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <SectionHeader title="Running campaigns" description="Progress across active campaigns." />
            <Button variant="ghost" size="sm" asChild>
              <Link href="/campaigns">
                All campaigns <ArrowRight className="size-3.5" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent className="px-0 pb-1">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-5">Campaign</TableHead>
                  <TableHead>Progress</TableHead>
                  <TableHead className="text-right">Booked</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {summary.running_campaigns.slice(0, 4).map((campaign) => {
                  const progress = campaign.direction === "inbound" ? 100 : pct(campaign.dialed, campaign.total_leads);
                  return (
                    <TableRow key={campaign.id}>
                      <TableCell className="pl-5">
                        <Link href={`/campaigns/${campaign.id}`} className="block max-w-[220px]">
                          <span className="flex items-center gap-1.5">
                            <span className="truncate text-[12.5px] font-medium">{campaign.name}</span>
                          </span>
                          <span className="mt-0.5 flex items-center gap-1.5">
                            <StatusBadge meta={CAMPAIGN_STATUS[campaign.status]} size="sm" />
                            <span className="text-[10.5px] text-muted-foreground">
                              {campaign.direction === "inbound" ? `${campaign.answered} answered` : `${campaign.dialed}/${campaign.total_leads}`}
                            </span>
                          </span>
                        </Link>
                      </TableCell>
                      <TableCell className="w-[120px]">
                        <Progress value={progress} />
                        <span className="tabular mt-1 block text-[10.5px] text-muted-foreground">
                          {Math.round(progress)}%
                        </span>
                      </TableCell>
                      <TableCell className="text-right">
                        <span className="tabular text-[12.5px] font-semibold">{campaign.booked}</span>
                        <span className="tabular block text-[10.5px] text-muted-foreground">
                          {campaign.dialed ? formatPercent(pct(campaign.booked, campaign.dialed), 1) : "—"}
                        </span>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <SectionHeader title="Recent calls" description="The last completed conversations." />
            <Button variant="ghost" size="sm" asChild>
              <Link href="/calls">
                All calls <ArrowRight className="size-3.5" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent className="px-0 pb-1">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-5">Lead</TableHead>
                  <TableHead>Outcome</TableHead>
                  <TableHead className="text-right">Duration</TableHead>
                  <TableHead className="pr-5 text-right">When</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {summary.recent_calls.map((call) => (
                  <TableRow key={call.id}>
                    <TableCell className="pl-5">
                      <Link href={`/calls/${call.id}`} className="block max-w-[180px]">
                        <span className="block truncate text-[12.5px] font-medium">
                          {call.lead?.name ?? call.to_number}
                        </span>
                        <span className="block truncate text-[10.5px] text-muted-foreground">
                          {call.campaign?.name ?? "Inbound"}
                        </span>
                      </Link>
                    </TableCell>
                    <TableCell>
                      <StatusBadge meta={CALL_OUTCOME[call.outcome]} showDot={false} size="sm" />
                    </TableCell>
                    <TableCell className="tabular text-right text-[12px]">
                      {formatDuration(call.duration_seconds)}
                    </TableCell>
                    <TableCell className="tabular pr-5 text-right text-[11px] text-muted-foreground">
                      {formatTime(call.created_at)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>

      {session.demoMode ? (
        <p className="mt-5 flex items-center justify-center gap-1.5 text-center text-[11px] text-subtle-foreground">
          <Users className="size-3" />
          Showing demo data for {session.org.name}. Metrics are seeded, not live.
        </p>
      ) : null}
      <span className="sr-only">
        <Megaphone /> Overview dashboard
      </span>
    </div>
  );
}
