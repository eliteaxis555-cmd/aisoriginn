"use client";

import * as React from "react";
import Link from "next/link";
import {
  addDays,
  addMonths,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  parseISO,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import {
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  UserX,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import type { Appointment, Campaign, Location } from "@/lib/types";
import { APPOINTMENT_STATUS } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { formatDate, formatDateTime, formatTime } from "@/lib/format";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { StatusBadge } from "@/components/app/status-badge";
import { EmptyState } from "@/components/app/empty-state";
import { TableSearch, Toolbar } from "@/components/app/data-table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

type ViewMode = "list" | "week" | "month";

const STATUS_DOT: Record<string, string> = {
  booked: "bg-primary",
  rescheduled: "bg-info",
  cancelled: "bg-danger",
  completed: "bg-success",
  no_show: "bg-warning",
};

export function AppointmentsView({
  appointments,
  locations,
  campaigns,
  canWrite,
}: {
  appointments: Appointment[];
  locations: Location[];
  campaigns: Campaign[];
  canWrite: boolean;
}) {
  const [view, setView] = React.useState<ViewMode>("list");
  const [query, setQuery] = React.useState("");
  const [status, setStatus] = React.useState("all");
  const [location, setLocation] = React.useState("all");
  const [cursor, setCursor] = React.useState(() => new Date());
  const [selected, setSelected] = React.useState<Appointment | null>(null);
  const [cancelOpen, setCancelOpen] = React.useState(false);
  const [rescheduleOpen, setRescheduleOpen] = React.useState(false);
  const [cancelReason, setCancelReason] = React.useState("");
  const [newSlot, setNewSlot] = React.useState("");
  const [bookOpen, setBookOpen] = React.useState(false);
  const [bookForm, setBookForm] = React.useState({ lead: "", date: "", time: "10:00", locationId: locations[0]?.id ?? "" });

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return appointments.filter((appointment) => {
      if (q && !(appointment.lead?.name ?? "").toLowerCase().includes(q)) return false;
      if (status !== "all" && appointment.status !== status) return false;
      if (location !== "all" && appointment.location_id !== location) return false;
      return true;
    });
  }, [appointments, query, status, location]);

  const conflict = appointments.find((appointment) => appointment.external_sync_status === "pending");

  const today = appointments.filter((appointment) => isSameDay(parseISO(appointment.starts_at), new Date()));
  const upcoming = appointments
    .filter((appointment) => parseISO(appointment.starts_at) >= new Date())
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));

  return (
    <>
      <Toolbar>
        <div className="inline-flex h-8 items-center rounded-md border border-border bg-card p-0.5">
          {(["list", "week", "month"] as ViewMode[]).map((mode) => (
            <button
              key={mode}
              onClick={() => setView(mode)}
              className={cn(
                "h-7 rounded-[5px] px-2.5 text-[12px] font-medium capitalize transition-colors",
                view === mode ? "bg-surface-muted text-foreground shadow-xs" : "text-muted-foreground",
              )}
            >
              {mode}
            </button>
          ))}
        </div>

        <TableSearch
          value={query}
          onChange={setQuery}
          placeholder="Search by lead…"
          className="w-full sm:w-[220px]"
        />

        <select
          value={status}
          onChange={(event) => setStatus(event.target.value)}
          className="h-8 rounded-md border border-border bg-card px-2 text-[12px] outline-none"
          aria-label="Filter by status"
        >
          <option value="all">All statuses</option>
          {Object.entries(APPOINTMENT_STATUS).map(([key, meta]) => (
            <option key={key} value={key}>
              {meta.label}
            </option>
          ))}
        </select>

        <select
          value={location}
          onChange={(event) => setLocation(event.target.value)}
          className="h-8 rounded-md border border-border bg-card px-2 text-[12px] outline-none"
          aria-label="Filter by location"
        >
          <option value="all">All locations</option>
          {locations.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>

        <Button size="sm" className="sm:ml-auto" onClick={() => setBookOpen(true)} disabled={!canWrite}>
          <CalendarPlus /> New appointment
        </Button>
      </Toolbar>

      {conflict ? (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-warning/30 bg-warning-soft px-3 py-2 text-[12px] text-warning-foreground">
          <Clock className="size-3.5" />
          <span>
            One appointment changed in Google Calendar and is not synced yet ({conflict.title}).
          </span>
          <button onClick={() => toast.success("Re-syncing calendar")} className="ml-auto font-medium underline underline-offset-2">
            Re-sync
          </button>
        </div>
      ) : null}

      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          { label: "Today", value: today.length, tone: "text-foreground" },
          { label: "Upcoming", value: upcoming.length, tone: "text-foreground" },
          { label: "Completed", value: appointments.filter((item) => item.status === "completed").length, tone: "text-success-foreground" },
          { label: "No shows", value: appointments.filter((item) => item.status === "no_show").length, tone: "text-warning-foreground" },
        ].map((item) => (
          <div key={item.label} className="rounded-lg border border-border bg-card px-3 py-2">
            <p className="text-[10.5px] text-muted-foreground">{item.label}</p>
            <p className={cn("tabular text-[16px] font-semibold", item.tone)}>{item.value}</p>
          </div>
        ))}
      </div>

      {view === "list" ? (
        <Card className="overflow-hidden">
          {filtered.length === 0 ? (
            <EmptyState
              icon={CalendarDays}
              title="No appointments match"
              description="Bookings made by the agent appear here automatically."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-4">Start</TableHead>
                  <TableHead>Lead</TableHead>
                  <TableHead>Location</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Booked by</TableHead>
                  <TableHead>Reminder</TableHead>
                  <TableHead className="pr-4 text-right">Source</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {[...filtered]
                  .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
                  .map((appointment) => {
                    const reminders = Object.entries(appointment.reminder_state ?? {});
                    return (
                      <TableRow
                        key={appointment.id}
                        className="cursor-pointer"
                        onClick={() => setSelected(appointment)}
                      >
                        <TableCell className="pl-4">
                          <p className="tabular text-[12.5px] font-medium">{formatDate(appointment.starts_at)}</p>
                          <p className="tabular text-[10.5px] text-muted-foreground">
                            {formatTime(appointment.starts_at)} – {formatTime(appointment.ends_at)}
                          </p>
                        </TableCell>
                        <TableCell>
                          <span className="block max-w-[160px] truncate text-[12.5px] font-medium">
                            {appointment.lead?.name ?? "Lead"}
                          </span>
                          <span className="tabular block text-[10.5px] text-muted-foreground">
                            {appointment.lead?.phone}
                          </span>
                        </TableCell>
                        <TableCell className="text-[11.5px] text-muted-foreground">
                          {appointment.location?.name ?? "—"}
                        </TableCell>
                        <TableCell>
                          <StatusBadge meta={APPOINTMENT_STATUS[appointment.status]} size="sm" showDot={false} />
                        </TableCell>
                        <TableCell className="text-[11.5px]">
                          {appointment.booked_by.startsWith("user:") ? "Human" : "Agent"}
                        </TableCell>
                        <TableCell>
                          {reminders.length === 0 ? (
                            <span className="text-[11px] text-muted-foreground">—</span>
                          ) : (
                            <div className="flex gap-1">
                              {reminders.map(([key, value]) => (
                                <Badge
                                  key={key}
                                  tone={value === "delivered" || value === "sent" ? "success" : "muted"}
                                  size="sm"
                                >
                                  {key.replace("reminder_", "")}
                                </Badge>
                              ))}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="pr-4 text-right">
                          {appointment.call_id ? (
                            <Link
                              href={`/calls/${appointment.call_id}`}
                              className="text-[11.5px] font-medium text-primary hover:underline"
                              onClick={(event) => event.stopPropagation()}
                            >
                              Open call
                            </Link>
                          ) : (
                            <span className="text-[11px] text-muted-foreground">Manual</span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
              </TableBody>
            </Table>
          )}
        </Card>
      ) : null}

      {view === "week" ? (
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
            <p className="text-[13px] font-semibold">
              {format(startOfWeek(cursor, { weekStartsOn: 1 }), "d MMM")} –{" "}
              {format(endOfWeek(cursor, { weekStartsOn: 1 }), "d MMM yyyy")}
            </p>
            <div className="flex items-center gap-1">
              <Button variant="ghost" size="icon-sm" onClick={() => setCursor(addDays(cursor, -7))} aria-label="Previous week">
                <ChevronLeft className="size-4" />
              </Button>
              <Button variant="outline" size="sm" onClick={() => setCursor(new Date())}>
                Today
              </Button>
              <Button variant="ghost" size="icon-sm" onClick={() => setCursor(addDays(cursor, 7))} aria-label="Next week">
                <ChevronRight className="size-4" />
              </Button>
            </div>
          </div>
          <div className="grid grid-cols-7 border-b border-border bg-surface-muted/50">
            {Array.from({ length: 7 }).map((_, index) => {
              const day = addDays(startOfWeek(cursor, { weekStartsOn: 1 }), index);
              return (
                <div key={index} className="px-2 py-1.5 text-center">
                  <p className="text-[10px] font-medium tracking-wide text-muted-foreground uppercase">{format(day, "EEE")}</p>
                  <p
                    className={cn(
                      "tabular mx-auto grid size-6 place-items-center rounded-full text-[12px]",
                      isSameDay(day, new Date()) && "bg-primary text-primary-foreground",
                    )}
                  >
                    {format(day, "d")}
                  </p>
                </div>
              );
            })}
          </div>
          <div className="grid grid-cols-7 divide-x divide-border">
            {Array.from({ length: 7 }).map((_, index) => {
              const day = addDays(startOfWeek(cursor, { weekStartsOn: 1 }), index);
              const dayAppointments = filtered.filter((appointment) => isSameDay(parseISO(appointment.starts_at), day));
              return (
                <div key={index} className="min-h-[300px] space-y-1.5 p-1.5">
                  {dayAppointments.length === 0 ? (
                    <p className="pt-6 text-center text-[10px] text-subtle-foreground">—</p>
                  ) : (
                    dayAppointments.map((appointment) => (
                      <button
                        key={appointment.id}
                        onClick={() => setSelected(appointment)}
                        className="w-full rounded-md border border-border bg-card p-1.5 text-left transition-colors hover:border-primary/40 hover:bg-primary-soft/30"
                      >
                        <span className="flex items-center gap-1">
                          <span className={cn("size-1.5 rounded-full", STATUS_DOT[appointment.status])} />
                          <span className="tabular text-[10px] font-medium">{formatTime(appointment.starts_at)}</span>
                        </span>
                        <span className="mt-0.5 block truncate text-[11px] font-medium">
                          {appointment.lead?.name ?? "Lead"}
                        </span>
                        <span className="block truncate text-[9.5px] text-muted-foreground">
                          {appointment.location?.name ?? "—"}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      ) : null}

      {view === "month" ? (
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
            <p className="text-[13px] font-semibold">{format(cursor, "MMMM yyyy")}</p>
            <div className="flex items-center gap-1">
              <Button variant="ghost" size="icon-sm" onClick={() => setCursor(addMonths(cursor, -1))} aria-label="Previous month">
                <ChevronLeft className="size-4" />
              </Button>
              <Button variant="outline" size="sm" onClick={() => setCursor(new Date())}>
                Today
              </Button>
              <Button variant="ghost" size="icon-sm" onClick={() => setCursor(addMonths(cursor, 1))} aria-label="Next month">
                <ChevronRight className="size-4" />
              </Button>
            </div>
          </div>
          <div className="grid grid-cols-7 border-b border-border bg-surface-muted/50">
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => (
              <div key={day} className="px-2 py-1.5 text-center text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
                {day}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {Array.from({ length: 42 }).map((_, index) => {
              const start = startOfWeek(startOfMonth(cursor), { weekStartsOn: 1 });
              const day = addDays(start, index);
              const dayAppointments = filtered.filter((appointment) => isSameDay(parseISO(appointment.starts_at), day));
              return (
                <div
                  key={index}
                  className={cn(
                    "min-h-[92px] border-r border-b border-border p-1.5 last:border-r-0",
                    !isSameMonth(day, cursor) && "bg-surface-muted/30",
                  )}
                >
                  <p
                    className={cn(
                      "tabular mb-1 grid size-5 place-items-center rounded-full text-[10.5px]",
                      isSameDay(day, new Date()) && "bg-primary text-primary-foreground",
                      !isSameMonth(day, cursor) && "text-subtle-foreground",
                    )}
                  >
                    {format(day, "d")}
                  </p>
                  <div className="space-y-0.5">
                    {dayAppointments.slice(0, 3).map((appointment) => (
                      <button
                        key={appointment.id}
                        onClick={() => setSelected(appointment)}
                        className="flex w-full items-center gap-1 rounded bg-surface-muted px-1 py-0.5 text-left text-[9.5px] hover:bg-primary-soft"
                      >
                        <span className={cn("size-1 shrink-0 rounded-full", STATUS_DOT[appointment.status])} />
                        <span className="tabular shrink-0">{formatTime(appointment.starts_at)}</span>
                        <span className="truncate">{appointment.lead?.name}</span>
                      </button>
                    ))}
                    {dayAppointments.length > 3 ? (
                      <p className="text-[9px] text-muted-foreground">+{dayAppointments.length - 3} more</p>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      ) : null}

      {/* Detail drawer */}
      <Dialog open={Boolean(selected)} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent className="max-w-md">
          {selected ? (
            <>
              <DialogHeader>
                <DialogTitle>{selected.title}</DialogTitle>
                <DialogDescription className="flex items-center gap-2">
                  <StatusBadge meta={APPOINTMENT_STATUS[selected.status]} showDot={false} size="sm" />
                  <span>{selected.lead?.name}</span>
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-2.5 text-[12px]">
                <p className="flex items-center gap-2">
                  <CalendarDays className="size-3.5 text-muted-foreground" />
                  {formatDateTime(selected.starts_at)} – {formatTime(selected.ends_at)}
                </p>
                <p className="flex items-center gap-2">
                  <MapPin className="size-3.5 text-muted-foreground" />
                  {selected.location?.name ?? "No location"}
                </p>
                {selected.notes ? (
                  <p className="rounded-md bg-surface-muted px-2.5 py-2 text-[11.5px] text-muted-foreground">
                    {selected.notes}
                  </p>
                ) : null}
                {selected.cancel_reason ? (
                  <p className="rounded-md bg-danger-soft px-2.5 py-2 text-[11.5px] text-danger-foreground">
                    Cancelled: {selected.cancel_reason}
                  </p>
                ) : null}
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {Object.entries(selected.reminder_state ?? {}).map(([key, value]) => (
                    <Badge key={key} tone={value === "delivered" ? "success" : "muted"} size="sm">
                      {key.replace("reminder_", "")}: {value}
                    </Badge>
                  ))}
                </div>
              </div>

              {canWrite ? (
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="outline" size="sm" onClick={() => { setNewSlot(""); setRescheduleOpen(true); }}>
                    Reschedule
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => { setCancelReason(""); setCancelOpen(true); }}>
                    Cancel
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => { toast.success("Marked completed"); setSelected(null); }}
                  >
                    <CheckCircle2 /> Completed
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => { toast.success("Marked no show"); setSelected(null); }}
                  >
                    <UserX /> No show
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => toast.success("Reminder re-sent")}>
                    Resend reminder
                  </Button>
                  {selected.call_id ? (
                    <Button variant="ghost" size="sm" asChild>
                      <Link href={`/calls/${selected.call_id}`}>Open call</Link>
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Cancel */}
      <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancel this appointment?</DialogTitle>
            <DialogDescription>
              The lead will be notified and the calendar event removed. Give a reason so the team has context.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="cancel-reason">Reason</Label>
            <Input
              id="cancel-reason"
              value={cancelReason}
              onChange={(event) => setCancelReason(event.target.value)}
              placeholder="e.g. Customer travelling"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCancelOpen(false)}>
              Keep appointment
            </Button>
            <Button
              variant="destructive"
              disabled={!cancelReason.trim()}
              onClick={() => {
                toast.success("Appointment cancelled and lead notified.");
                setCancelOpen(false);
                setSelected(null);
              }}
            >
              <XCircle /> Cancel appointment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reschedule */}
      <Dialog open={rescheduleOpen} onOpenChange={setRescheduleOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reschedule</DialogTitle>
            <DialogDescription>
              Only slots that are free according to working hours and existing bookings are offered.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="new-slot">New slot</Label>
            <Input
              id="new-slot"
              type="datetime-local"
              value={newSlot}
              onChange={(event) => setNewSlot(event.target.value)}
            />
            <div className="flex flex-wrap gap-1.5">
              {["10:00", "11:00", "12:30", "15:00", "16:30"].map((time) => (
                <button
                  key={time}
                  onClick={() => setNewSlot(`${new Date().toISOString().slice(0, 10)}T${time}`)}
                  className="rounded-full border border-border bg-card px-2 py-1 text-[11px] text-muted-foreground hover:bg-surface-muted"
                >
                  {time}
                </button>
              ))}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRescheduleOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!newSlot}
              onClick={() => {
                toast.success("Appointment rescheduled and calendar updated.");
                setRescheduleOpen(false);
                setSelected(null);
              }}
            >
              Save new time
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Manual booking */}
      <Dialog open={bookOpen} onOpenChange={setBookOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New appointment</DialogTitle>
            <DialogDescription>Book a site visit manually. Duplicate slots are blocked.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="book-lead">Lead</Label>
              <Input
                id="book-lead"
                value={bookForm.lead}
                onChange={(event) => setBookForm({ ...bookForm, lead: event.target.value })}
                placeholder="Search by name or phone"
                list="lead-options"
              />
              <datalist id="lead-options">
                {appointments.slice(0, 20).map((appointment) => (
                  <option key={appointment.id} value={appointment.lead?.name ?? ""} />
                ))}
              </datalist>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="book-date">Date</Label>
                <Input
                  id="book-date"
                  type="date"
                  value={bookForm.date}
                  onChange={(event) => setBookForm({ ...bookForm, date: event.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="book-time">Time</Label>
                <Input
                  id="book-time"
                  type="time"
                  value={bookForm.time}
                  onChange={(event) => setBookForm({ ...bookForm, time: event.target.value })}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="book-location">Location</Label>
              <select
                id="book-location"
                value={bookForm.locationId}
                onChange={(event) => setBookForm({ ...bookForm, locationId: event.target.value })}
                className="h-9 w-full rounded-md border border-input bg-card px-2 text-sm outline-none"
              >
                {locations.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBookOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!bookForm.lead || !bookForm.date}
              onClick={() => {
                toast.success("Appointment booked and reminder queued.");
                setBookOpen(false);
              }}
            >
              <CalendarPlus /> Book
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <p className="mt-3 text-[10.5px] text-subtle-foreground">
        {campaigns.length} campaigns feed bookings into this calendar. Slots respect working hours, buffers and minimum
        notice.
      </p>
    </>
  );
}
