"use client";

import * as React from "react";
import {
  addDays,
  format,
  isWeekend,
  setHours,
  setMinutes,
  startOfDay,
} from "date-fns";
import { CalendarCheck2, Check, Plus, RefreshCw, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";

import type { Appointment, AvailabilityRule, CalendarConnection, Location, NotificationTemplate } from "@/lib/types";
import { WEEKDAYS } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { formatDate, formatTime } from "@/lib/format";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch, Separator } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/app/status-badge";

export function AvailabilitySettings({
  rules,
  locations,
  calendar,
  templates,
  appointments,
  canWrite,
}: {
  rules: AvailabilityRule[];
  locations: Location[];
  calendar: CalendarConnection | null;
  templates: NotificationTemplate[];
  appointments: Appointment[];
  canWrite: boolean;
}) {
  const [weekly, setWeekly] = React.useState(() =>
    WEEKDAYS.map((day) => {
      const rule = rules.find((item) => item.weekday === day.value);
      return {
        weekday: day.value,
        enabled: Boolean(rule),
        start: rule?.start_time?.slice(0, 5) ?? "10:00",
        end: rule?.end_time?.slice(0, 5) ?? "18:30",
      };
    }),
  );
  const [slotMinutes, setSlotMinutes] = React.useState(String(rules[0]?.slot_minutes ?? 30));
  const [buffer, setBuffer] = React.useState(String(rules[0]?.buffer_minutes ?? 15));
  const [notice, setNotice] = React.useState(String(rules[0]?.min_notice_minutes ?? 120));
  const [maxPerDay, setMaxPerDay] = React.useState(String(rules[0]?.max_per_day ?? 12));
  const [holidays, setHolidays] = React.useState<Array<{ date: string; label: string }>>([
    { date: "2026-12-25", label: "Christmas" },
    { date: "2027-01-14", label: "Sankranti" },
  ]);
  const [holidayDate, setHolidayDate] = React.useState("");
  const [reminders, setReminders] = React.useState({ h24: true, h2: true, channel: "whatsapp" });
  const [reminderLang, setReminderLang] = React.useState<"te" | "en">("te");

  const bookedTimes = new Set(
    appointments
      .filter((appointment) => ["booked", "rescheduled"].includes(appointment.status))
      .map((appointment) => new Date(appointment.starts_at).toISOString()),
  );

  const previewDays = Array.from({ length: 7 }).map((_, index) => {
    const day = addDays(startOfDay(new Date()), index + 1);
    const isoWeekday = day.getDay() === 0 ? 7 : day.getDay();
    const entry = weekly.find((item) => item.weekday === isoWeekday);
    const active = entry?.enabled;
    const slots: string[] = [];
    if (active && entry) {
      const [startHour, startMinute] = entry.start.split(":").map(Number);
      const [endHour, endMinute] = entry.end.split(":").map(Number);
      let cursor = setMinutes(setHours(day, startHour), startMinute);
      const end = setMinutes(setHours(day, endHour), endMinute);
      while (cursor.getTime() + Number(slotMinutes) * 60_000 <= end.getTime() && slots.length < 8) {
        const iso = cursor.toISOString();
        if (!bookedTimes.has(iso)) {
          slots.push(format(cursor, "HH:mm"));
        }
        cursor = new Date(cursor.getTime() + (Number(slotMinutes) + Number(buffer)) * 60_000);
      }
    }
    return { day, active, slots, holiday: holidays.find((item) => item.date === format(day, "yyyy-MM-dd")) };
  });

  const template = templates.find((item) => item.key === "reminder_24h");

  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <div className="space-y-4 xl:col-span-2">
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <div>
              <p className="text-[13.5px] font-semibold">Connected calendars</p>
              <p className="text-[11.5px] text-muted-foreground">Bookings write to the calendar and changes sync back.</p>
            </div>
            <Button variant="outline" size="sm">
              <Plus /> Connect
            </Button>
          </CardHeader>
          <CardContent>
            {calendar ? (
              <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border p-3">
                <div className="grid size-9 place-items-center rounded-lg bg-surface-muted">
                  <CalendarCheck2 className="size-4" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-[12.5px] font-medium">Google Calendar · {calendar.account_email}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {calendar.timezone} · last synced{" "}
                    {calendar.last_synced_at ? formatDate(calendar.last_synced_at) : "never"}
                  </p>
                </div>
                <div className="ml-auto flex items-center gap-2">
                  <StatusBadge meta={{ label: "Connected", tone: "success" }} size="sm" />
                  <Button variant="ghost" size="sm">
                    <RefreshCw /> Reconnect
                  </Button>
                </div>
              </div>
            ) : (
              <p className="text-[12px] text-muted-foreground">No calendar connected yet.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <p className="text-[13.5px] font-semibold">Weekly working hours</p>
            <p className="text-[11.5px] text-muted-foreground">
              The agent only offers slots inside these hours. Times use Asia/Kolkata.
            </p>
          </CardHeader>
          <CardContent className="space-y-1.5">
            {weekly.map((day) => {
              const label = WEEKDAYS.find((item) => item.value === day.weekday)!;
              return (
                <div
                  key={day.weekday}
                  className={cn(
                    "flex flex-wrap items-center gap-2 rounded-md border px-2.5 py-1.5",
                    day.enabled ? "border-border bg-card" : "border-border/60 bg-surface-muted/40",
                  )}
                >
                  <Switch
                    checked={day.enabled}
                    disabled={!canWrite}
                    onCheckedChange={(value) =>
                      setWeekly((prev) => prev.map((item) => (item.weekday === day.weekday ? { ...item, enabled: value } : item)))
                    }
                    aria-label={`Toggle ${label.long}`}
                  />
                  <span className={cn("w-20 text-[12px] font-medium", !day.enabled && "text-muted-foreground")}>
                    {label.long}
                  </span>
                  {day.enabled ? (
                    <div className="ml-auto flex items-center gap-1.5">
                      <Input
                        type="time"
                        value={day.start}
                        disabled={!canWrite}
                        onChange={(event) =>
                          setWeekly((prev) =>
                            prev.map((item) => (item.weekday === day.weekday ? { ...item, start: event.target.value } : item)),
                          )
                        }
                        className="h-7 w-[104px] text-[11.5px]"
                      />
                      <span className="text-[11px] text-muted-foreground">to</span>
                      <Input
                        type="time"
                        value={day.end}
                        disabled={!canWrite}
                        onChange={(event) =>
                          setWeekly((prev) =>
                            prev.map((item) => (item.weekday === day.weekday ? { ...item, end: event.target.value } : item)),
                          )
                        }
                        className="h-7 w-[104px] text-[11.5px]"
                      />
                    </div>
                  ) : (
                    <span className="ml-auto text-[11px] text-muted-foreground">Closed</span>
                  )}
                </div>
              );
            })}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <p className="text-[13.5px] font-semibold">Slot rules</p>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            {[
              { id: "slot", label: "Slot length (minutes)", value: slotMinutes, set: setSlotMinutes },
              { id: "buffer", label: "Buffer between visits", value: buffer, set: setBuffer },
              { id: "notice", label: "Minimum notice (minutes)", value: notice, set: setNotice },
              { id: "max", label: "Maximum visits per day", value: maxPerDay, set: setMaxPerDay },
            ].map((field) => (
              <div key={field.id} className="space-y-1.5">
                <Label htmlFor={field.id}>{field.label}</Label>
                <Input
                  id={field.id}
                  value={field.value}
                  onChange={(event) => field.set(event.target.value)}
                  disabled={!canWrite}
                  className="tabular"
                  inputMode="numeric"
                />
              </div>
            ))}
            <div className="sm:col-span-2">
              <p className="mb-1.5 text-[11px] font-medium">Locations</p>
              <div className="flex flex-wrap gap-1.5">
                {locations.map((location) => (
                  <Badge key={location.id} tone={location.active ? "neutral" : "muted"} size="lg">
                    {location.name}
                    {!location.active ? " (inactive)" : ""}
                  </Badge>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <p className="text-[13.5px] font-semibold">Holidays and blocked dates</p>
          </CardHeader>
          <CardContent className="space-y-2">
            {holidays.map((holiday) => (
              <div key={holiday.date} className="flex items-center gap-2 rounded-md border border-border px-2.5 py-1.5">
                <span className="tabular text-[12px] font-medium">{formatDate(holiday.date)}</span>
                <span className="text-[11.5px] text-muted-foreground">{holiday.label}</span>
                {canWrite ? (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="ml-auto"
                    aria-label="Remove holiday"
                    onClick={() => setHolidays((prev) => prev.filter((item) => item.date !== holiday.date))}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                ) : null}
              </div>
            ))}
            {canWrite ? (
              <div className="flex items-end gap-2">
                <div className="space-y-1">
                  <Label htmlFor="holiday-date" className="text-[10.5px]">
                    Add a date
                  </Label>
                  <Input
                    id="holiday-date"
                    type="date"
                    value={holidayDate}
                    onChange={(event) => setHolidayDate(event.target.value)}
                    className="h-8 w-[150px]"
                  />
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!holidayDate}
                  onClick={() => {
                    setHolidays((prev) => [...prev, { date: holidayDate, label: "Blocked" }]);
                    setHolidayDate("");
                  }}
                >
                  <Plus /> Add
                </Button>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <p className="text-[13.5px] font-semibold">Reminder rules</p>
            <p className="text-[11.5px] text-muted-foreground">Messages go out from the template below in the lead&apos;s language.</p>
          </CardHeader>
          <CardContent className="space-y-3">
            <label className="flex items-center justify-between">
              <span className="text-[12px]">Send a reminder 24 hours before</span>
              <Switch checked={reminders.h24} disabled={!canWrite} onCheckedChange={(value) => setReminders({ ...reminders, h24: value })} />
            </label>
            <label className="flex items-center justify-between">
              <span className="text-[12px]">Send a reminder 2 hours before</span>
              <Switch checked={reminders.h2} disabled={!canWrite} onCheckedChange={(value) => setReminders({ ...reminders, h2: value })} />
            </label>
            <div className="flex items-center justify-between">
              <span className="text-[12px]">Channel</span>
              <select
                value={reminders.channel}
                onChange={(event) => setReminders({ ...reminders, channel: event.target.value })}
                className="h-8 rounded-md border border-border bg-card px-2 text-[12px] outline-none"
              >
                <option value="whatsapp">WhatsApp</option>
                <option value="sms">SMS</option>
                <option value="email">Email</option>
              </select>
            </div>
            <Separator />
            <div>
              <div className="mb-1.5 flex items-center gap-2">
                <p className="text-[11px] font-medium">Template preview</p>
                <div className="ml-auto inline-flex h-6 items-center rounded border border-border bg-card p-0.5">
                  {[
                    { value: "te", label: "తెలుగు" },
                    { value: "en", label: "English" },
                  ].map((option) => (
                    <button
                      key={option.value}
                      onClick={() => setReminderLang(option.value as "te" | "en")}
                      className={cn(
                        "h-5 rounded-[3px] px-1.5 text-[10px] font-medium",
                        reminderLang === option.value ? "bg-surface-muted text-foreground" : "text-muted-foreground",
                      )}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="rounded-md border border-border bg-surface-muted/40 p-2.5">
                <p lang={reminderLang} className={cn("text-[12px]", reminderLang === "te" && "font-telugu leading-[1.75]")}>
                  {reminderLang === "te"
                    ? "గుర్తు చేస్తున్నాము: రేపు {{time}} కి మీ సైట్ విజిట్ ఉంది. {{location}}. రాకపోతే ఈ నంబర్‌కు కాల్ చేయండి."
                    : template?.body ??
                      "Reminder: your site visit is tomorrow at {{time}} at {{location}}. Reply to reschedule."}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        {canWrite ? (
          <div className="flex justify-end">
            <Button onClick={() => toast.success("Availability saved.")}>
              <Save /> Save changes
            </Button>
          </div>
        ) : null}
      </div>

      <aside className="space-y-4">
        <Card>
          <CardHeader>
            <p className="text-[13.5px] font-semibold">Next 7 days as the agent sees them</p>
            <p className="text-[11.5px] text-muted-foreground">Booked slots are hidden automatically.</p>
          </CardHeader>
          <CardContent className="space-y-3">
            {previewDays.map((day) => (
              <div key={day.day.toISOString()}>
                <div className="flex items-center justify-between">
                  <p className="text-[11.5px] font-medium">{format(day.day, "EEE d MMM")}</p>
                  {day.holiday ? (
                    <Badge tone="danger" size="sm">
                      {day.holiday.label}
                    </Badge>
                  ) : !day.active ? (
                    <Badge tone="muted" size="sm">
                      Closed
                    </Badge>
                  ) : (
                    <span className="tabular text-[10.5px] text-muted-foreground">{day.slots.length} open</span>
                  )}
                </div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {day.holiday || !day.active ? (
                    <span className="text-[10.5px] text-subtle-foreground">No slots offered</span>
                  ) : day.slots.length === 0 ? (
                    <span className="text-[10.5px] text-subtle-foreground">Fully booked</span>
                  ) : (
                    day.slots.map((slot) => (
                      <span
                        key={slot}
                        className="tabular rounded border border-border bg-card px-1.5 py-0.5 text-[10px] text-muted-foreground"
                      >
                        {slot}
                      </span>
                    ))
                  )}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <p className="text-[13.5px] font-semibold">Why these rules matter</p>
          </CardHeader>
          <CardContent className="space-y-2 text-[11.5px] text-muted-foreground">
            <p className="flex items-start gap-1.5">
              <Check className="mt-0.5 size-3.5 shrink-0 text-success" />
              The agent checks real availability before offering a slot, so it never invents a time.
            </p>
            <p className="flex items-start gap-1.5">
              <Check className="mt-0.5 size-3.5 shrink-0 text-success" />
              Booking is atomic: two callers cannot take the same slot.
            </p>
            <p className="flex items-start gap-1.5">
              <Check className="mt-0.5 size-3.5 shrink-0 text-success" />
              Buffer time prevents back-to-back visits at the site office.
            </p>
          </CardContent>
        </Card>
      </aside>
    </div>
  );
}
