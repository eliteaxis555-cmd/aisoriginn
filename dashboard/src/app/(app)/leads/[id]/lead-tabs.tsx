"use client";

import * as React from "react";
import Link from "next/link";
import {
  CalendarCheck,
  CalendarClock,
  CheckCircle2,
  Megaphone,
  MessageSquare,
  Pencil,
  PhoneCall,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";

import type { Appointment, Call, Campaign, CampaignLead, Lead } from "@/lib/types";
import { APPOINTMENT_STATUS, CALL_OUTCOME } from "@/lib/constants";
import { formatCurrency, formatDate, formatDateTime, formatDuration, formatTime } from "@/lib/format";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StatusBadge } from "@/components/app/status-badge";
import { EmptyState } from "@/components/app/empty-state";
import { DataTable, type Column } from "@/components/app/data-table";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const QUALIFICATION_FIELDS = [
  { key: "budget_min", label: "Budget min", prefix: "₹" },
  { key: "budget_max", label: "Budget max", prefix: "₹" },
  { key: "location", label: "Preferred location" },
  { key: "property_type", label: "Property type" },
  { key: "bhk", label: "Bedrooms" },
  { key: "timeline", label: "Timeline" },
  { key: "financing", label: "Financing" },
] as const;

export function LeadTabs({
  lead,
  calls,
  appointments,
  campaigns,
  canWrite,
}: {
  lead: Lead;
  calls: Call[];
  appointments: Appointment[];
  campaigns: Array<CampaignLead & { campaign?: Campaign }>;
  canWrite: boolean;
}) {
  const [editing, setEditing] = React.useState(false);
  const [qualification, setQualification] = React.useState(lead.qualification);
  const [notes, setNotes] = React.useState<Array<{ id: string; body: string; author: string; at: string }>>([]);
  const [noteDraft, setNoteDraft] = React.useState("");

  const timeline = [
    ...calls.map((call) => ({
      id: `call-${call.id}`,
      kind: "call" as const,
      at: call.created_at,
      title: `Call · ${CALL_OUTCOME[call.outcome].label}`,
      body: call.summary ?? `${call.direction === "inbound" ? "Inbound" : "Outbound"} call, ${formatDuration(call.duration_seconds)}`,
      href: `/calls/${call.id}`,
      icon: PhoneCall,
    })),
    ...appointments.map((appointment) => ({
      id: `apt-${appointment.id}`,
      kind: "appointment" as const,
      at: appointment.starts_at,
      title: `Appointment · ${APPOINTMENT_STATUS[appointment.status].label}`,
      body: `${appointment.title} at ${formatDateTime(appointment.starts_at)}`,
      href: "/appointments",
      icon: CalendarCheck,
    })),
    ...notes.map((note) => ({
      id: `note-${note.id}`,
      kind: "note" as const,
      at: note.at,
      title: `Note by ${note.author}`,
      body: note.body,
      href: null,
      icon: MessageSquare,
    })),
  ].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());

  const callColumns: Column<Call>[] = [
    {
      key: "time",
      header: "Time",
      sortValue: (row) => row.created_at,
      cell: (row) => <span className="tabular text-[11.5px] text-muted-foreground">{formatDateTime(row.created_at)}</span>,
    },
    {
      key: "campaign",
      header: "Campaign",
      cell: (row) => <span className="text-[12px]">{row.campaign?.name ?? "Inbound"}</span>,
    },
    {
      key: "outcome",
      header: "Outcome",
      sortValue: (row) => row.outcome,
      cell: (row) => <StatusBadge meta={CALL_OUTCOME[row.outcome]} showDot={false} size="sm" />,
    },
    {
      key: "duration",
      header: "Duration",
      align: "right",
      sortValue: (row) => row.duration_seconds ?? 0,
      cell: (row) => <span className="tabular text-[12px]">{formatDuration(row.duration_seconds)}</span>,
    },
    {
      key: "cost",
      header: "Cost",
      align: "right",
      sortValue: (row) => row.cost_total,
      cell: (row) => <span className="tabular text-[12px]">{formatCurrency(row.cost_total, "INR", 2)}</span>,
    },
  ];

  return (
    <Tabs defaultValue="timeline">
      <TabsList>
        <TabsTrigger value="timeline">Timeline</TabsTrigger>
        <TabsTrigger value="qualification">Qualification</TabsTrigger>
        <TabsTrigger value="calls">Calls {calls.length ? <span className="text-[10.5px] text-muted-foreground">{calls.length}</span> : null}</TabsTrigger>
        <TabsTrigger value="appointments">Appointments</TabsTrigger>
        <TabsTrigger value="campaigns">Campaigns</TabsTrigger>
      </TabsList>

      <TabsContent value="timeline">
        <Card>
          <CardContent className="pt-4">
            {timeline.length === 0 ? (
              <EmptyState
                icon={Sparkles}
                title="Nothing has happened yet"
                description="Calls, appointments, status changes and notes will appear in this feed."
              />
            ) : (
              <ol className="relative ml-1.5 border-l border-border">
                {timeline.map((event) => {
                  const Icon = event.icon;
                  return (
                    <li key={event.id} className="mb-4 pl-5 last:mb-0">
                      <span className="absolute -left-[9px] mt-0.5 grid size-[18px] place-items-center rounded-full border border-border bg-card text-muted-foreground">
                        <Icon className="size-2.5" />
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-[12.5px] font-medium">{event.title}</p>
                        <span className="text-[10.5px] text-muted-foreground">{formatDateTime(event.at)}</span>
                        {event.href ? (
                          <Link href={event.href} className="text-[10.5px] font-medium text-primary hover:underline">
                            Open
                          </Link>
                        ) : null}
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[11.5px] text-muted-foreground">{event.body}</p>
                    </li>
                  );
                })}
              </ol>
            )}
          </CardContent>
        </Card>
      </TabsContent>

      <TabsContent value="qualification">
        <Card>
          <CardContent className="pt-4">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <p className="text-[13px] font-medium">Fields captured by the agent</p>
                <p className="text-[11.5px] text-muted-foreground">
                  Human edits are marked as manual so you can tell them apart from the conversation.
                </p>
              </div>
              {canWrite ? (
                <Button variant="outline" size="sm" onClick={() => setEditing((value) => !value)}>
                  <Pencil /> {editing ? "Done" : "Edit"}
                </Button>
              ) : null}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {QUALIFICATION_FIELDS.map((field) => {
                const value = qualification[field.key];
                const manual = qualification.manual_edits?.includes(field.key);
                return (
                  <div key={field.key} className="rounded-md border border-border px-3 py-2">
                    <div className="flex items-center justify-between">
                      <p className="text-[10.5px] tracking-wide text-muted-foreground uppercase">{field.label}</p>
                      {manual ? (
                        <Badge tone="info" size="sm">
                          manual
                        </Badge>
                      ) : value ? (
                        <Badge tone="success" size="sm">
                          from call
                        </Badge>
                      ) : null}
                    </div>
                    {editing ? (
                      <Input
                        className="mt-1 h-8"
                        value={String(value ?? "")}
                        onChange={(event) =>
                          setQualification((prev) => ({ ...prev, [field.key]: event.target.value }) as typeof prev)
                        }
                      />
                    ) : (
                      <p className="tabular mt-0.5 text-[13px] font-medium">
                        {"prefix" in field && field.prefix && value
                          ? `${field.prefix}${Number(value).toLocaleString("en-IN")}`
                          : value || "—"}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
            {editing ? (
              <div className="mt-3 flex justify-end">
                <Button
                  size="sm"
                  onClick={() => {
                    setQualification((prev) => ({
                      ...prev,
                      manual_edits: Array.from(new Set([...(prev.manual_edits ?? []), "edited"])),
                    }));
                    setEditing(false);
                    toast.success("Qualification updated.");
                  }}
                >
                  <CheckCircle2 /> Save changes
                </Button>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </TabsContent>

      <TabsContent value="calls">
        <DataTable
          columns={callColumns}
          rows={calls}
          getRowId={(row) => row.id}
          initialSort={{ key: "time", direction: "desc" }}
          emptyState={<EmptyState icon={PhoneCall} title="No calls yet" description="Calls for this lead will appear here." />}
        />
      </TabsContent>

      <TabsContent value="appointments">
        <Card>
          <CardContent className="pt-2">
            {appointments.length === 0 ? (
              <EmptyState icon={CalendarClock} title="No appointments" description="Site visits booked by the agent appear here." />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>When</TableHead>
                    <TableHead>Title</TableHead>
                    <TableHead>Location</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Booked by</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {appointments.map((appointment) => (
                    <TableRow key={appointment.id}>
                      <TableCell>
                        <p className="tabular text-[12px] font-medium">{formatDate(appointment.starts_at)}</p>
                        <p className="tabular text-[10.5px] text-muted-foreground">{formatTime(appointment.starts_at)}</p>
                      </TableCell>
                      <TableCell className="text-[12px]">{appointment.title}</TableCell>
                      <TableCell className="text-[11.5px] text-muted-foreground">{appointment.location?.name ?? "—"}</TableCell>
                      <TableCell>
                        <StatusBadge meta={APPOINTMENT_STATUS[appointment.status]} size="sm" showDot={false} />
                      </TableCell>
                      <TableCell className="text-right text-[11.5px] text-muted-foreground">
                        {appointment.booked_by.startsWith("user:") ? "Human" : "Agent"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </TabsContent>

      <TabsContent value="campaigns">
        <Card>
          <CardContent className="pt-2">
            {campaigns.length === 0 ? (
              <EmptyState icon={Megaphone} title="Not in a campaign" description="Add this lead to a campaign to start calling." />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Campaign</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Attempts</TableHead>
                    <TableHead>Last outcome</TableHead>
                    <TableHead>Next attempt</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {campaigns.map((row) => (
                    <TableRow key={row.campaign_id}>
                      <TableCell>
                        <Link href={`/campaigns/${row.campaign_id}`} className="text-[12.5px] font-medium hover:text-primary">
                          {row.campaign?.name ?? row.campaign_id}
                        </Link>
                      </TableCell>
                      <TableCell>
                        <Badge tone={row.status === "done" ? "success" : row.status === "do_not_call" ? "danger" : "neutral"} size="sm">
                          {row.status.replace(/_/g, " ")}
                        </Badge>
                      </TableCell>
                      <TableCell className="tabular text-right text-[12px]">{row.attempts}</TableCell>
                      <TableCell className="text-[11.5px]">
                        {row.last_outcome ? CALL_OUTCOME[row.last_outcome].label : "—"}
                      </TableCell>
                      <TableCell className="tabular text-[11.5px] text-muted-foreground">
                        {row.next_attempt_at ? formatDateTime(row.next_attempt_at) : "—"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </TabsContent>

      {/* Notes */}
      <Card className="mt-4">
        <CardContent className="pt-4">
          <p className="text-[13px] font-medium">Internal notes</p>
          <div className="mt-2 space-y-2">
            {notes.map((note) => (
              <div key={note.id} className="rounded-md border border-border bg-surface-muted/40 p-2.5">
                <div className="flex items-center justify-between">
                  <p className="text-[11.5px] font-medium">{note.author}</p>
                  <span className="text-[10.5px] text-muted-foreground">{formatDateTime(note.at)}</span>
                </div>
                <p className="mt-1 text-[12px] text-muted-foreground">{note.body}</p>
              </div>
            ))}
            {canWrite ? (
              <div className="space-y-2">
                <Label htmlFor="note" className="sr-only">
                  Add a note
                </Label>
                <textarea
                  id="note"
                  value={noteDraft}
                  onChange={(event) => setNoteDraft(event.target.value)}
                  placeholder="Add a note for your team…"
                  className="min-h-[64px] w-full rounded-md border border-input bg-card px-3 py-2 text-[12.5px] outline-none focus:border-ring focus:ring-2 focus:ring-ring/20"
                />
                <div className="flex justify-end">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!noteDraft.trim()}
                    onClick={() => {
                      setNotes((prev) => [
                        { id: String(Date.now()), body: noteDraft.trim(), author: "You", at: new Date().toISOString() },
                        ...prev,
                      ]);
                      setNoteDraft("");
                      toast.success("Note added.");
                    }}
                  >
                    Add note
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        </CardContent>
      </Card>
    </Tabs>
  );
}
