"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  CalendarClock,
  Check,
  CircleAlert,
  FlaskConical,
  Megaphone,
  PhoneCall,
  Rocket,
  Save,
  Sparkles,
  Users,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";

import type { Agent, KbDocument, PhoneNumber, Segment } from "@/lib/types";
import { cn, initials } from "@/lib/utils";
import { formatCurrency, formatPercent } from "@/lib/format";
import { WEEKDAYS } from "@/lib/constants";
import { createCampaignAction } from "../actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { Label, FieldError, FieldHint } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { Switch, Checkbox, Progress } from "@/components/ui/primitives";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/primitives";

interface WizardProps {
  agents: Agent[];
  numbers: PhoneNumber[];
  segments: Segment[];
  documents: KbDocument[];
  leadCount: number;
  dncCount: number;
}

interface FormState {
  name: string;
  description: string;
  direction: "outbound" | "inbound";
  phoneNumberId: string;
  agentId: string;
  versionMode: "latest" | "pinned";
  leadSource: "segment" | "all" | "import";
  segmentId: string;
  excludeDnc: boolean;
  excludeActive: boolean;
  excludeCalledDays: string;
  timezone: string;
  windowStart: string;
  windowEnd: string;
  days: number[];
  startMode: "now" | "schedule";
  startAt: string;
  endAt: string;
  concurrency: string;
  maxAttempts: string;
  retryGap: string;
  dailyCap: string;
}

const STEPS = [
  { key: "basics", label: "Basics", icon: Megaphone },
  { key: "agent", label: "Agent", icon: Sparkles },
  { key: "leads", label: "Leads", icon: Users },
  { key: "schedule", label: "Schedule", icon: CalendarClock },
  { key: "review", label: "Review", icon: BadgeCheck },
] as const;

export function CampaignWizard({ agents, numbers, segments, documents, leadCount, dncCount }: WizardProps) {
  const router = useRouter();
  const [step, setStep] = React.useState(0);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [submitting, setSubmitting] = React.useState<"draft" | "start" | "schedule" | null>(null);

  const [form, setForm] = React.useState<FormState>({
    name: "",
    description: "",
    direction: "outbound",
    phoneNumberId: "",
    agentId: agents[0]?.id ?? "",
    versionMode: "latest",
    leadSource: "segment",
    segmentId: segments[0]?.id ?? "",
    excludeDnc: true,
    excludeActive: true,
    excludeCalledDays: "30",
    timezone: "Asia/Kolkata",
    windowStart: "10:00",
    windowEnd: "19:00",
    days: [1, 2, 3, 4, 5, 6],
    startMode: "now",
    startAt: "",
    endAt: "",
    concurrency: "5",
    maxAttempts: "3",
    retryGap: "180",
    dailyCap: "200",
  });

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const selectedAgent = agents.find((agent) => agent.id === form.agentId);
  const selectedNumber = numbers.find((number) => number.id === form.phoneNumberId);
  const selectedSegment = segments.find((segment) => segment.id === form.segmentId);

  const estimatedLeads =
    form.leadSource === "all"
      ? Math.max(0, leadCount - dncCount)
      : form.leadSource === "segment"
        ? Math.round(Math.max(0, leadCount - dncCount) * 0.6)
        : 0;

  const estimatedMinutes = Math.round(estimatedLeads * 2.9);
  const estimatedCost = estimatedMinutes * 1.15;
  const hoursOutsideWindow = form.windowStart < "09:00" || form.windowEnd > "21:00";

  const validateStep = (index: number) => {
    const next: Record<string, string> = {};
    if (index === 0) {
      if (!form.name.trim()) next.name = "Give the campaign a name.";
      else if (form.name.trim().length < 3) next.name = "Use at least 3 characters.";
      if (!form.phoneNumberId) next.phoneNumberId = "Choose a caller ID.";
    }
    if (index === 1) {
      if (!form.agentId) next.agentId = "Choose an agent.";
    }
    if (index === 3) {
      if (form.windowStart >= form.windowEnd) next.windowEnd = "The window must end after it starts.";
      if (form.days.length === 0) next.days = "Pick at least one calling day.";
      const concurrency = Number(form.concurrency);
      if (!concurrency || concurrency < 1 || concurrency > 100) next.concurrency = "Use 1 to 100.";
      const attempts = Number(form.maxAttempts);
      if (!attempts || attempts < 1 || attempts > 10) next.maxAttempts = "Use 1 to 10.";
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const next = () => {
    if (!validateStep(step)) return;
    setStep((value) => Math.min(STEPS.length - 1, value + 1));
  };

  const back = () => setStep((value) => Math.max(0, value - 1));

  const submit = async (mode: "draft" | "start" | "schedule") => {
    const lastStep = mode === "draft" ? 0 : 3;
    for (let index = 0; index <= lastStep; index += 1) {
      if (!validateStep(index)) {
        setStep(index);
        toast.error("Fix the highlighted fields first.");
        return;
      }
    }

    setSubmitting(mode);
    const result = await createCampaignAction({
      name: form.name,
      description: form.description,
      direction: form.direction,
      agentId: form.agentId,
      phoneNumberId: form.phoneNumberId || undefined,
      timezone: form.timezone,
      windowStart: form.windowStart,
      windowEnd: form.windowEnd,
      days: form.days,
      startMode: form.startMode,
      startAt: form.startAt || undefined,
      endAt: form.endAt || undefined,
      concurrency: Number(form.concurrency) || 5,
      maxAttempts: Number(form.maxAttempts) || 3,
      retryGap: Number(form.retryGap) || 120,
      dailyCap: form.dailyCap ? Number(form.dailyCap) : null,
      excludeCalledDays: form.excludeCalledDays ? Number(form.excludeCalledDays) : null,
      leadSource: form.leadSource,
      segmentId: form.segmentId || undefined,
      saveAs: mode === "start" ? "start" : mode === "schedule" ? "schedule" : "draft",
    });
    setSubmitting(null);

    if (!result.ok) {
      toast.error(result.message);
      return;
    }

    toast.success(result.message);
    router.push(`/campaigns/${result.id}`);
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_300px]">
      <div>
        {/* Stepper */}
        <ol className="mb-5 flex items-center gap-1 overflow-x-auto">
          {STEPS.map((item, index) => {
            const Icon = item.icon;
            const active = index === step;
            const complete = index < step;
            return (
              <li key={item.key} className="flex min-w-0 flex-1 items-center gap-1.5">
                <button
                  onClick={() => {
                    if (index <= step) setStep(index);
                    else {
                      for (let check = step; check < index; check += 1) {
                        if (!validateStep(check)) return;
                      }
                      setStep(index);
                    }
                  }}
                  className={cn(
                    "flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-left transition-colors",
                    active && "bg-primary-soft text-primary-soft-foreground",
                    !active && "hover:bg-surface-muted",
                  )}
                >
                  <span
                    className={cn(
                      "grid size-6 shrink-0 place-items-center rounded-full border text-[10.5px] font-semibold",
                      active && "border-primary bg-primary text-primary-foreground",
                      complete && "border-success/30 bg-success-soft text-success-foreground",
                      !active && !complete && "border-border bg-card text-muted-foreground",
                    )}
                  >
                    {complete ? <Check className="size-3" /> : <Icon className="size-3" />}
                  </span>
                  <span
                    className={cn(
                      "hidden truncate text-[12px] font-medium sm:block",
                      active ? "text-foreground" : "text-muted-foreground",
                    )}
                  >
                    {item.label}
                  </span>
                </button>
                {index < STEPS.length - 1 ? <span className="h-px min-w-2 flex-1 bg-border" /> : null}
              </li>
            );
          })}
        </ol>

        {Object.keys(errors).length > 0 ? (
          <Alert tone="danger" title="Check these fields" className="mb-4">
            <ul className="list-inside list-disc space-y-0.5">
              {Object.values(errors).map((error) => (
                <li key={error}>{error}</li>
              ))}
            </ul>
          </Alert>
        ) : null}

        <Card>
          <CardHeader>
            <p className="text-[14px] font-semibold">
              {step === 0 && "Campaign basics"}
              {step === 1 && "Choose the agent"}
              {step === 2 && "Choose the leads"}
              {step === 3 && "Schedule and limits"}
              {step === 4 && "Review and launch"}
            </p>
            <p className="text-[12px] text-muted-foreground">
              {step === 0 && "Name the campaign, pick a direction and the number that will be shown."}
              {step === 1 && "The agent carries the prompt, voice and tools used on every call."}
              {step === 2 && "A campaign can use a saved segment, every eligible lead, or a fresh import."}
              {step === 3 && "Calling window, days, concurrency and retry policy."}
              {step === 4 && "Check everything below, then start or save."}
            </p>
          </CardHeader>
          <CardContent className="space-y-4">
            {step === 0 ? (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="name">Campaign name</Label>
                  <Input
                    id="name"
                    value={form.name}
                    onChange={(event) => set("name", event.target.value)}
                    placeholder="e.g. Vijayawada 3BHK Launch"
                    aria-invalid={Boolean(errors.name)}
                  />
                  {errors.name ? <FieldError>{errors.name}</FieldError> : <FieldHint>Unique inside your organization.</FieldHint>}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="description">Description (optional)</Label>
                  <Textarea
                    id="description"
                    value={form.description}
                    onChange={(event) => set("description", event.target.value)}
                    placeholder="What is this campaign for?"
                    className="min-h-[64px]"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label>Direction</Label>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {[
                      { value: "outbound", title: "Outbound", body: "The agent dials leads from a list." },
                      { value: "inbound", title: "Inbound", body: "Leads call a number and the agent answers." },
                    ].map((option) => (
                      <button
                        key={option.value}
                        onClick={() => set("direction", option.value as "outbound" | "inbound")}
                        className={cn(
                          "rounded-lg border p-3 text-left transition-colors",
                          form.direction === option.value
                            ? "border-primary bg-primary-soft/60"
                            : "border-border bg-card hover:bg-surface-muted",
                        )}
                      >
                        <span className="flex items-center gap-2 text-[12.5px] font-medium">
                          <span
                            className={cn(
                              "grid size-3.5 place-items-center rounded-full border",
                              form.direction === option.value ? "border-primary" : "border-border",
                            )}
                          >
                            {form.direction === option.value ? <span className="size-2 rounded-full bg-primary" /> : null}
                          </span>
                          {option.title}
                        </span>
                        <span className="mt-1 block text-[11.5px] text-muted-foreground">{option.body}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="number">Outbound phone number</Label>
                  <Select value={form.phoneNumberId} onValueChange={(value) => set("phoneNumberId", value)}>
                    <SelectTrigger id="number" aria-invalid={Boolean(errors.phoneNumberId)}>
                      <SelectValue placeholder="Select a caller ID" />
                    </SelectTrigger>
                    <SelectContent>
                      {numbers.map((number) => (
                        <SelectItem key={number.id} value={number.id} disabled={!number.caller_id_registered}>
                          <span className="flex items-center gap-2">
                            <span className="tabular">{number.e164}</span>
                            <span className="text-muted-foreground">· {number.label}</span>
                            {!number.caller_id_registered ? (
                              <Badge tone="warning" size="sm">
                                Registration pending
                              </Badge>
                            ) : null}
                          </span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {errors.phoneNumberId ? (
                    <FieldError>{errors.phoneNumberId}</FieldError>
                  ) : selectedNumber && !selectedNumber.caller_id_registered ? (
                    <FieldError>This number cannot be used yet — caller ID registration is pending.</FieldError>
                  ) : (
                    <FieldHint>Only numbers with a registered caller ID can place outbound calls.</FieldHint>
                  )}
                </div>
              </>
            ) : null}

            {step === 1 ? (
              <>
                <div className="space-y-2">
                  {agents.map((agent) => {
                    const selected = form.agentId === agent.id;
                    return (
                      <button
                        key={agent.id}
                        onClick={() => set("agentId", agent.id)}
                        className={cn(
                          "flex w-full items-start gap-3 rounded-lg border p-3 text-left transition-colors",
                          selected ? "border-primary bg-primary-soft/50" : "border-border bg-card hover:bg-surface-muted",
                        )}
                      >
                        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary-soft-foreground">
                          <span className="text-[11px] font-semibold">{initials(agent.name.split("—")[0])}</span>
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-[13px] font-medium">{agent.name}</span>
                            <Badge tone={agent.status === "published" ? "success" : "muted"} size="sm">
                              {agent.status}
                            </Badge>
                            <span className="text-[10.5px] text-muted-foreground">
                              v{agent.published_version ?? "—"}
                            </span>
                          </span>
                          <span className="mt-0.5 block truncate text-[11.5px] text-muted-foreground">
                            {agent.language} · {agent.tts.voice} · {agent.tools_count ?? 0} tools ·{" "}
                            {agent.knowledge_count ?? 0} documents
                          </span>
                        </span>
                        <span
                          className={cn(
                            "mt-1 grid size-4 shrink-0 place-items-center rounded-full border",
                            selected ? "border-primary bg-primary text-primary-foreground" : "border-border",
                          )}
                        >
                          {selected ? <Check className="size-2.5" /> : null}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {errors.agentId ? <FieldError>{errors.agentId}</FieldError> : null}

                {selectedAgent && selectedAgent.status !== "published" ? (
                  <Alert tone="warning" title="This agent is still a draft">
                    You can save the campaign now. Publish the agent before starting real calls.
                  </Alert>
                ) : null}

                {selectedAgent ? (
                  <div className="rounded-lg border border-border bg-surface-muted/40 p-3">
                    <div className="flex items-center justify-between">
                      <p className="text-[12px] font-medium">Prompt variables</p>
                      <Button variant="ghost" size="xs">
                        <FlaskConical /> Test call
                      </Button>
                    </div>
                    <p className="mt-1 text-[11.5px] text-muted-foreground">
                      These lead fields fill the prompt for every call.
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {selectedAgent.variables.length === 0 ? (
                        <span className="text-[11.5px] text-muted-foreground">No variables configured.</span>
                      ) : (
                        selectedAgent.variables.map((variable) => (
                          <span
                            key={variable.name}
                            className="rounded-md border border-border bg-card px-1.5 py-0.5 font-mono text-[10.5px] text-muted-foreground"
                            title={`${variable.label} · ${variable.source}`}
                          >
                            {`{{${variable.name}}}`}
                            <span className="ml-1 font-sans text-muted-foreground/70">{variable.sample}</span>
                          </span>
                        ))
                      )}
                    </div>
                  </div>
                ) : null}

                <div className="space-y-1.5">
                  <Label>Version</Label>
                  <div className="flex flex-wrap gap-2">
                    {[
                      { value: "latest", label: "Latest published", hint: "Follows future publishes" },
                      { value: "pinned", label: "Pin current version", hint: "Stays on this version" },
                    ].map((option) => (
                      <button
                        key={option.value}
                        onClick={() => set("versionMode", option.value as "latest" | "pinned")}
                        className={cn(
                          "rounded-md border px-2.5 py-1.5 text-left text-[11.5px]",
                          form.versionMode === option.value
                            ? "border-primary bg-primary-soft/60 text-foreground"
                            : "border-border bg-card text-muted-foreground",
                        )}
                      >
                        <span className="block font-medium">{option.label}</span>
                        <span className="block text-[10.5px] text-muted-foreground">{option.hint}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </>
            ) : null}

            {step === 2 ? (
              <>
                <div className="grid gap-2 sm:grid-cols-3">
                  {[
                    { value: "segment", title: "Saved segment", hint: `${segments.length} available` },
                    { value: "all", title: "All eligible leads", hint: `${leadCount} leads` },
                    { value: "import", title: "Import now", hint: "CSV or XLSX" },
                  ].map((option) => (
                    <button
                      key={option.value}
                      onClick={() => set("leadSource", option.value as FormState["leadSource"])}
                      className={cn(
                        "rounded-lg border p-2.5 text-left transition-colors",
                        form.leadSource === option.value
                          ? "border-primary bg-primary-soft/60"
                          : "border-border bg-card hover:bg-surface-muted",
                      )}
                    >
                      <span className="block text-[12px] font-medium">{option.title}</span>
                      <span className="block text-[10.5px] text-muted-foreground">{option.hint}</span>
                    </button>
                  ))}
                </div>

                {form.leadSource === "segment" ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="segment">Segment</Label>
                    <Select value={form.segmentId} onValueChange={(value) => set("segmentId", value)}>
                      <SelectTrigger id="segment">
                        <SelectValue placeholder="Choose a segment" />
                      </SelectTrigger>
                      <SelectContent>
                        {segments.map((segment) => (
                          <SelectItem key={segment.id} value={segment.id}>
                            {segment.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {selectedSegment ? (
                      <FieldHint>
                        Dynamic segment — membership is recalculated when the campaign starts.
                      </FieldHint>
                    ) : null}
                  </div>
                ) : null}

                {form.leadSource === "import" ? (
                  <Alert tone="info" title="Import runs before the campaign starts">
                    The wizard will save the campaign as a draft. After the import finishes you can review the
                    valid rows and start the campaign.
                  </Alert>
                ) : null}

                <div className="space-y-2 rounded-lg border border-border p-3">
                  <p className="text-[12px] font-medium">Exclusions</p>
                  <label className="flex items-center justify-between gap-3">
                    <span className="text-[12px] text-muted-foreground">
                      Exclude leads flagged do not call ({dncCount})
                    </span>
                    <Switch checked={form.excludeDnc} onCheckedChange={(value) => set("excludeDnc", value)} />
                  </label>
                  <label className="flex items-center justify-between gap-3">
                    <span className="text-[12px] text-muted-foreground">Exclude leads in another active campaign</span>
                    <Switch checked={form.excludeActive} onCheckedChange={(value) => set("excludeActive", value)} />
                  </label>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[12px] text-muted-foreground">Exclude leads called in the last</span>
                    <div className="flex items-center gap-1.5">
                      <Input
                        value={form.excludeCalledDays}
                        onChange={(event) => set("excludeCalledDays", event.target.value)}
                        className="h-8 w-16 text-right tabular"
                        inputMode="numeric"
                      />
                      <span className="text-[11.5px] text-muted-foreground">days</span>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 rounded-lg bg-surface-muted/50 p-3 text-center">
                  <div>
                    <p className="tabular text-[18px] font-semibold">{estimatedLeads}</p>
                    <p className="text-[10.5px] text-muted-foreground">leads to call</p>
                  </div>
                  <div>
                    <p className="tabular text-[18px] font-semibold">{dncCount}</p>
                    <p className="text-[10.5px] text-muted-foreground">excluded (DNC)</p>
                  </div>
                  <div>
                    <p className="tabular text-[18px] font-semibold">{estimatedLeads - dncCount > 0 ? estimatedLeads - dncCount : 0}</p>
                    <p className="text-[10.5px] text-muted-foreground">eligible</p>
                  </div>
                </div>
              </>
            ) : null}

            {step === 3 ? (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="tz">Time zone</Label>
                    <Select value={form.timezone} onValueChange={(value) => set("timezone", value)}>
                      <SelectTrigger id="tz">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Asia/Kolkata">Asia/Kolkata (IST)</SelectItem>
                        <SelectItem value="Asia/Dubai">Asia/Dubai (GST)</SelectItem>
                        <SelectItem value="Asia/Singapore">Asia/Singapore (SGT)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Start</Label>
                    <div className="flex h-9 items-center rounded-md border border-input bg-card p-0.5">
                      {[
                        { value: "now", label: "Start now" },
                        { value: "schedule", label: "Schedule" },
                      ].map((option) => (
                        <button
                          key={option.value}
                          onClick={() => set("startMode", option.value as "now" | "schedule")}
                          className={cn(
                            "h-7 flex-1 rounded-[5px] text-[11.5px] font-medium transition-colors",
                            form.startMode === option.value
                              ? "bg-surface-muted text-foreground"
                              : "text-muted-foreground",
                          )}
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {form.startMode === "schedule" ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="startAt">Start at</Label>
                      <Input
                        id="startAt"
                        type="datetime-local"
                        value={form.startAt}
                        onChange={(event) => set("startAt", event.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="endAt">End by (optional)</Label>
                      <Input
                        id="endAt"
                        type="datetime-local"
                        value={form.endAt}
                        onChange={(event) => set("endAt", event.target.value)}
                      />
                    </div>
                  </div>
                ) : null}

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="windowStart">Calling window starts</Label>
                    <Input
                      id="windowStart"
                      type="time"
                      value={form.windowStart}
                      onChange={(event) => set("windowStart", event.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="windowEnd">Calling window ends</Label>
                    <Input
                      id="windowEnd"
                      type="time"
                      value={form.windowEnd}
                      onChange={(event) => set("windowEnd", event.target.value)}
                      aria-invalid={Boolean(errors.windowEnd)}
                    />
                  </div>
                </div>
                {errors.windowEnd ? <FieldError>{errors.windowEnd}</FieldError> : null}

                {hoursOutsideWindow ? (
                  <Alert tone="warning" title="Outside standard calling hours">
                    Commercial calls are normally allowed between 09:00 and 21:00 local time. Keep the window inside
                    that range unless legal has approved an exception.
                  </Alert>
                ) : null}

                <div className="space-y-1.5">
                  <Label>Days of week</Label>
                  <div className="flex flex-wrap gap-1.5">
                    {WEEKDAYS.map((day) => {
                      const active = form.days.includes(day.value);
                      return (
                        <button
                          key={day.value}
                          onClick={() =>
                            set(
                              "days",
                              active ? form.days.filter((value) => value !== day.value) : [...form.days, day.value],
                            )
                          }
                          className={cn(
                            "h-7 min-w-10 rounded-md border px-2 text-[11.5px] font-medium transition-colors",
                            active
                              ? "border-primary/30 bg-primary-soft text-primary-soft-foreground"
                              : "border-border bg-card text-muted-foreground",
                          )}
                        >
                          {day.short}
                        </button>
                      );
                    })}
                  </div>
                  {errors.days ? <FieldError>{errors.days}</FieldError> : null}
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="concurrency">Concurrent calls</Label>
                    <Input
                      id="concurrency"
                      value={form.concurrency}
                      onChange={(event) => set("concurrency", event.target.value)}
                      inputMode="numeric"
                      className="tabular"
                      aria-invalid={Boolean(errors.concurrency)}
                    />
                    {errors.concurrency ? <FieldError>{errors.concurrency}</FieldError> : <FieldHint>1–100</FieldHint>}
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="attempts">Max attempts per lead</Label>
                    <Input
                      id="attempts"
                      value={form.maxAttempts}
                      onChange={(event) => set("maxAttempts", event.target.value)}
                      inputMode="numeric"
                      className="tabular"
                      aria-invalid={Boolean(errors.maxAttempts)}
                    />
                    {errors.maxAttempts ? <FieldError>{errors.maxAttempts}</FieldError> : <FieldHint>1–10</FieldHint>}
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="gap">Retry gap (minutes)</Label>
                    <Input
                      id="gap"
                      value={form.retryGap}
                      onChange={(event) => set("retryGap", event.target.value)}
                      inputMode="numeric"
                      className="tabular"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="dailyCap">Daily cap</Label>
                    <Input
                      id="dailyCap"
                      value={form.dailyCap}
                      onChange={(event) => set("dailyCap", event.target.value)}
                      inputMode="numeric"
                      className="tabular"
                    />
                    <FieldHint>Leave blank for no cap.</FieldHint>
                  </div>
                </div>
              </>
            ) : null}

            {step === 4 ? (
              <>
                <div className="rounded-lg border border-border">
                  {[
                    ["Name", form.name || "—"],
                    ["Direction", form.direction],
                    ["Caller ID", selectedNumber?.e164 ?? "Not selected"],
                    ["Agent", `${selectedAgent?.name ?? "—"} · ${form.versionMode === "latest" ? "latest" : "pinned"}`],
                    ["Leads", form.leadSource === "segment" ? selectedSegment?.name ?? "Segment" : form.leadSource === "all" ? `All eligible (${leadCount})` : "Import before start"],
                    ["Window", `${form.windowStart}–${form.windowEnd}, ${form.days.length} days`],
                    ["Concurrency", `${form.concurrency} at once`],
                    ["Attempts", `${form.maxAttempts}, retry after ${form.retryGap} minutes`],
                    ["Daily cap", form.dailyCap || "None"],
                    ["Estimated cost", formatCurrency(estimatedCost)],
                  ].map(([label, value]) => (
                    <div key={label} className="flex items-center justify-between gap-4 border-b border-border px-3 py-2 last:border-b-0">
                      <span className="text-[11.5px] text-muted-foreground">{label}</span>
                      <span className="max-w-[60%] text-right text-[12px] font-medium capitalize">{value}</span>
                    </div>
                  ))}
                </div>

                <div className="rounded-lg border border-border p-3">
                  <p className="mb-2 text-[12px] font-medium">Pre-flight checks</p>
                  <ul className="space-y-1.5">
                    {[
                      { label: "Agent is published", ok: selectedAgent?.status === "published" },
                      { label: "Caller ID is registered", ok: Boolean(selectedNumber?.caller_id_registered) },
                      { label: "Campaign engine reachable", ok: true },
                      { label: "Calendar connected (booking tool enabled)", ok: documents.length > 0 },
                      { label: "Disclosure text present", ok: Boolean(selectedAgent?.disclosure_text) },
                    ].map((check) => (
                      <li key={check.label} className="flex items-center gap-2 text-[12px]">
                        {check.ok ? (
                          <Check className="size-3.5 text-success" />
                        ) : (
                          <CircleAlert className="size-3.5 text-warning" />
                        )}
                        <span className={check.ok ? "text-muted-foreground" : "text-foreground"}>{check.label}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <Alert tone="info" title="Starting is asynchronous">
                  The dashboard saves the campaign and asks the engine to start dialing. Counters update as webhooks
                  arrive, so the first calls can take a few seconds to appear.
                </Alert>
              </>
            ) : null}
          </CardContent>
        </Card>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button variant="ghost" onClick={back} disabled={step === 0}>
            <ArrowLeft /> Back
          </Button>
          <Button variant="outline" onClick={() => submit("draft")} loading={submitting === "draft"}>
            <Save /> Save draft
          </Button>
          <div className="ml-auto flex items-center gap-2">
            {step < STEPS.length - 1 ? (
              <Button onClick={next}>
                Continue <ArrowRight />
              </Button>
            ) : (
              <>
                <Button variant="outline" onClick={() => submit("schedule")} loading={submitting === "schedule"}>
                  <CalendarClock /> Schedule
                </Button>
                <Button onClick={() => submit("start")} loading={submitting === "start"}>
                  <Rocket /> Start now
                </Button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Summary rail */}
      <aside className="space-y-4">
        <Card>
          <CardHeader>
            <p className="text-[13px] font-semibold">Estimated impact</p>
            <p className="text-[11.5px] text-muted-foreground">Rough numbers before launch.</p>
          </CardHeader>
          <CardContent className="space-y-3">
            <div>
              <div className="flex items-center justify-between text-[11.5px]">
                <span className="text-muted-foreground">Leads</span>
                <span className="tabular font-medium">{estimatedLeads}</span>
              </div>
              <Progress value={Math.min(100, (estimatedLeads / Math.max(1, leadCount)) * 100)} className="mt-1.5" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-md bg-surface-muted/60 p-2">
                <p className="flex items-center gap-1 text-[10.5px] text-muted-foreground">
                  <PhoneCall className="size-3" /> Talk time
                </p>
                <p className="tabular mt-0.5 text-[15px] font-semibold">{estimatedMinutes} min</p>
              </div>
              <div className="rounded-md bg-surface-muted/60 p-2">
                <p className="flex items-center gap-1 text-[10.5px] text-muted-foreground">
                  <Wallet className="size-3" /> Est. cost
                </p>
                <p className="tabular mt-0.5 text-[15px] font-semibold">{formatCurrency(estimatedCost)}</p>
              </div>
            </div>
            <div className="space-y-1.5 text-[11px] text-muted-foreground">
              <p className="flex items-center justify-between">
                <span>Answer rate assumption</span>
                <span className="tabular font-medium text-foreground">{formatPercent(62, 0)}</span>
              </p>
              <p className="flex items-center justify-between">
                <span>Booking rate assumption</span>
                <span className="tabular font-medium text-foreground">{formatPercent(18, 0)}</span>
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <p className="text-[13px] font-semibold">Before you start</p>
          </CardHeader>
          <CardContent className="space-y-2 text-[11.5px] text-muted-foreground">
            <p className="flex items-start gap-2">
              <Check className="mt-0.5 size-3.5 shrink-0 text-success" /> Disclosure plays before the first question.
            </p>
            <p className="flex items-start gap-2">
              <Check className="mt-0.5 size-3.5 shrink-0 text-success" /> Do-not-call leads are excluded automatically.
            </p>
            <p className="flex items-start gap-2">
              <Check className="mt-0.5 size-3.5 shrink-0 text-success" /> Calls are recorded only when the agent allows it.
            </p>
            <p className="flex items-start gap-2">
              <CircleAlert className="mt-0.5 size-3.5 shrink-0 text-warning" /> Keep the window inside 09:00–21:00.
            </p>
          </CardContent>
        </Card>
      </aside>
    </div>
  );
}
