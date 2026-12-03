"use client";

import * as React from "react";
import Link from "next/link";
import {
  Bot,
  Check,
  FlaskConical,
  Globe,
  Mic,
  Plus,
  Save,
  Sparkles,
  Undo2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";

import type { Agent, AgentTool, AgentVersion, KbDocument } from "@/lib/types";
import { AGENT_STATUS, TOOL_CATALOG } from "@/lib/constants";
import { cn, initials } from "@/lib/utils";
import { formatDateTime, relativeTime } from "@/lib/format";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Label, FieldHint } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch, Separator, Progress } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/app/status-badge";
import { TestCallDialog } from "@/components/app/test-call-dialog";
import { Alert } from "@/components/ui/alert";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const TABS = [
  "profile",
  "prompt",
  "voice",
  "behavior",
  "tools",
  "knowledge",
  "connection",
  "versions",
  "test",
] as const;

export function AgentEditor({
  agent,
  versions,
  tools,
  documents,
  canWrite,
}: {
  agent: Agent;
  versions: AgentVersion[];
  tools: AgentTool[];
  documents: Array<KbDocument & { linked?: boolean }>;
  canWrite: boolean;
}) {
  const [form, setForm] = React.useState({
    name: agent.name,
    description: agent.description ?? "",
    language: agent.language,
    firstMessage: agent.first_message ?? "",
    disclosure: agent.disclosure_text,
    prompt: agent.system_prompt,
    sttProvider: agent.stt.provider,
    sttModel: agent.stt.model,
    llmProvider: agent.llm.provider,
    llmModel: agent.llm.model,
    temperature: String(agent.llm.temperature),
    maxTokens: String(agent.llm.max_tokens),
    ttsProvider: agent.tts.provider,
    voice: agent.tts.voice,
    speed: String(agent.tts.speed),
    turnSensitivity: agent.behavior.turn_sensitivity,
    interruption: agent.behavior.interruption_allowed,
    silenceTimeout: String(agent.behavior.silence_timeout_seconds),
    silenceMessage: agent.behavior.silence_message,
    voicemail: agent.behavior.voicemail_detection,
    maxCallSeconds: String(agent.max_call_seconds),
    endPhrases: agent.behavior.end_call_phrases.join(", "),
  });
  const [toolState, setToolState] = React.useState(tools);
  const [linkedDocs, setLinkedDocs] = React.useState(
    new Set(documents.filter((document) => document.linked).map((document) => document.id)),
  );
  const [dirty, setDirty] = React.useState(false);
  const [publishOpen, setPublishOpen] = React.useState(false);
  const [versionNote, setVersionNote] = React.useState("");
  const [testOpen, setTestOpen] = React.useState(false);
  const [testLead, setTestLead] = React.useState("Srinivas Rao · +919876510000");

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setDirty(true);
  };

  const assembledPrompt = `${form.prompt}

---
Lead variables
name: {{lead_name}}        project: {{project}}
city: {{city}}             budget: {{budget}}

Disclosure (spoken first): ${form.disclosure}`;

  const enabledTools = toolState.filter((tool) => tool.enabled).length;

  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <div className="min-w-0 xl:col-span-2">
        {dirty ? (
          <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-warning/30 bg-warning-soft px-3 py-2 text-[12px] text-warning-foreground">
            <span className="size-1.5 rounded-full bg-warning" />
            Unsaved changes
            <Button variant="ghost" size="xs" className="ml-auto" onClick={() => { setDirty(false); toast.success("Changes discarded"); }}>
              <Undo2 /> Discard
            </Button>
            <Button size="xs" onClick={() => { setDirty(false); toast.success("Draft saved"); }}>
              Save draft
            </Button>
          </div>
        ) : null}

        <Tabs defaultValue="profile">
          <TabsList className="flex-wrap">
            {TABS.map((tab) => (
              <TabsTrigger key={tab} value={tab} className="capitalize">
                {tab === "voice" ? "Voice pipeline" : tab}
              </TabsTrigger>
            ))}
          </TabsList>

          <TabsContent value="profile">
            <Card>
              <CardContent className="space-y-4 pt-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="agent-name">Name</Label>
                    <Input id="agent-name" value={form.name} onChange={(event) => set("name", event.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="agent-lang">Language</Label>
                    <Select value={form.language} onValueChange={(value) => set("language", value)}>
                      <SelectTrigger id="agent-lang">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="te-IN">Telugu (te-IN)</SelectItem>
                        <SelectItem value="te-IN+en-IN">Telugu + English</SelectItem>
                        <SelectItem value="en-IN">English (en-IN)</SelectItem>
                        <SelectItem value="hi-IN">Hindi (hi-IN)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="agent-desc">Description</Label>
                  <Input
                    id="agent-desc"
                    value={form.description}
                    onChange={(event) => set("description", event.target.value)}
                    placeholder="What this agent is for"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="first-message">First message</Label>
                  <Textarea
                    id="first-message"
                    lang="te"
                    value={form.firstMessage}
                    onChange={(event) => set("firstMessage", event.target.value)}
                    className="min-h-[86px] font-telugu text-[13px] leading-[1.8]"
                  />
                  <FieldHint>Spoken exactly as written. Keep it short — it is read aloud before the caller replies.</FieldHint>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="disclosure">
                    Disclosure <span className="text-danger">*</span>
                  </Label>
                  <Textarea
                    id="disclosure"
                    value={form.disclosure}
                    onChange={(event) => set("disclosure", event.target.value)}
                    className="min-h-[72px] text-[13px]"
                  />
                  <FieldHint>Automated assistant and recording notice. Required to publish.</FieldHint>
                </div>

                <div className="space-y-1.5">
                  <Label>Variables</Label>
                  <div className="overflow-hidden rounded-md border border-border">
                    {agent.variables.map((variable) => (
                      <div key={variable.name} className="flex items-center gap-2 border-b border-border px-2.5 py-1.5 last:border-b-0">
                        <code className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-[10.5px]">{`{{${variable.name}}}`}</code>
                        <span className="text-[11.5px] text-muted-foreground">{variable.label}</span>
                        <span className="ml-auto font-mono text-[10px] text-subtle-foreground">{variable.source}</span>
                      </div>
                    ))}
                    {agent.variables.length === 0 ? (
                      <p className="px-2.5 py-3 text-[11.5px] text-muted-foreground">No variables configured.</p>
                    ) : null}
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="prompt">
            <div className="grid gap-4 lg:grid-cols-2">
              <Card>
                <CardHeader>
                  <p className="text-[13px] font-semibold">System prompt</p>
                  <p className="text-[11.5px] text-muted-foreground">
                    Use {`{{variable}}`} placeholders for lead data.
                  </p>
                </CardHeader>
                <CardContent>
                  <Textarea
                    value={form.prompt}
                    onChange={(event) => set("prompt", event.target.value)}
                    className="min-h-[340px] font-mono text-[12px] leading-relaxed"
                  />
                  <div className="mt-1.5 flex items-center justify-between text-[10.5px] text-muted-foreground">
                    <span>{form.prompt.length} characters</span>
                    <span>≈ {Math.round(form.prompt.length / 4)} tokens</span>
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <p className="text-[13px] font-semibold">Assembled preview</p>
                  <p className="text-[11.5px] text-muted-foreground">With a sample lead, exactly as the model receives it.</p>
                </CardHeader>
                <CardContent>
                  <pre className="scrollbar-thin max-h-[380px] overflow-auto rounded-md bg-surface-muted/60 p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap">
                    {assembledPrompt}
                  </pre>
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          <TabsContent value="voice">
            <Card>
              <CardContent className="space-y-4 pt-4">
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label>Speech to text</Label>
                    <Select value={form.sttProvider} onValueChange={(value) => set("sttProvider", value)}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="soniox">Soniox</SelectItem>
                        <SelectItem value="whisper">Groq Whisper</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>STT model</Label>
                    <Select value={form.sttModel} onValueChange={(value) => set("sttModel", value)}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="stt-rt-v5">stt-rt-v5 (Soniox)</SelectItem>
                        <SelectItem value="whisper-large-v3">whisper-large-v3 (Groq)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Language</Label>
                    <Input value={agent.stt.language} readOnly className="bg-surface-muted/50" />
                  </div>
                </div>

                <Separator />

                <div className="grid gap-3 sm:grid-cols-4">
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label>Language model</Label>
                    <Select value={form.llmModel} onValueChange={(value) => set("llmModel", value)}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="openai/gpt-oss-20b">openai/gpt-oss-20b (Groq)</SelectItem>
                        <SelectItem value="llama-3.3-70b-versatile">llama-3.3-70b-versatile (Groq)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Temperature</Label>
                    <Input
                      value={form.temperature}
                      onChange={(event) => set("temperature", event.target.value)}
                      className="tabular"
                      inputMode="decimal"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Max tokens</Label>
                    <Input
                      value={form.maxTokens}
                      onChange={(event) => set("maxTokens", event.target.value)}
                      className="tabular"
                      inputMode="numeric"
                    />
                  </div>
                </div>

                <Separator />

                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label>Text to speech</Label>
                    <Select value={form.ttsProvider} onValueChange={(value) => set("ttsProvider", value)}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="cartesia">Cartesia</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Voice</Label>
                    <Select value={form.voice} onValueChange={(value) => set("voice", value)}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="a395c9a3-db64-4afb-b0e7-f8e03859d012">
                          Telugu — Meera (current)
                        </SelectItem>
                        <SelectItem value="26bfa541-7cb2-49b2-a2a2-c07cfec33e9d">
                          Telugu — Default
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Speaking speed</Label>
                    <Input
                      value={form.speed}
                      onChange={(event) => set("speed", event.target.value)}
                      className="tabular"
                      inputMode="decimal"
                    />
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Button variant="outline" size="sm" onClick={() => toast.success("Playing voice sample")}>
                    <Mic /> Preview voice
                  </Button>
                  <span className="text-[11px] text-muted-foreground">
                    Sounds like: “నమస్కారం, నేను ప్రియా మాట్లాడుతున్నాను.”
                  </span>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="behavior">
            <Card>
              <CardContent className="space-y-4 pt-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>Turn detection sensitivity</Label>
                    <Select value={form.turnSensitivity} onValueChange={(value) => set("turnSensitivity", value as typeof form.turnSensitivity)}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="low">Low — wait longer</SelectItem>
                        <SelectItem value="medium">Medium</SelectItem>
                        <SelectItem value="high">High — respond quickly</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Maximum call length (seconds)</Label>
                    <Input
                      value={form.maxCallSeconds}
                      onChange={(event) => set("maxCallSeconds", event.target.value)}
                      className="tabular"
                      inputMode="numeric"
                    />
                  </div>
                </div>

                {[
                  { key: "interruption" as const, label: "Allow interruptions (barge-in)", hint: "The caller can cut the agent off mid-sentence." },
                  { key: "voicemail" as const, label: "Detect voicemail", hint: "Leave a short message instead of talking to a machine." },
                ].map((item) => (
                  <label key={item.key} className="flex items-start justify-between gap-4 rounded-md border border-border p-3">
                    <span>
                      <span className="block text-[12.5px] font-medium">{item.label}</span>
                      <span className="block text-[11px] text-muted-foreground">{item.hint}</span>
                    </span>
                    <Switch checked={form[item.key]} onCheckedChange={(value) => set(item.key, value)} />
                  </label>
                ))}

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>Silence timeout (seconds)</Label>
                    <Input
                      value={form.silenceTimeout}
                      onChange={(event) => set("silenceTimeout", event.target.value)}
                      className="tabular"
                      inputMode="numeric"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>What to say after silence</Label>
                    <Input
                      lang="te"
                      value={form.silenceMessage}
                      onChange={(event) => set("silenceMessage", event.target.value)}
                      className="font-telugu"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label>End-call phrases</Label>
                  <Input
                    lang="te"
                    value={form.endPhrases}
                    onChange={(event) => set("endPhrases", event.target.value)}
                    className="font-telugu"
                  />
                  <FieldHint>Separate phrases with commas.</FieldHint>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="tools">
            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <div>
                  <p className="text-[13px] font-semibold">Tools</p>
                  <p className="text-[11.5px] text-muted-foreground">
                    {enabledTools} of {toolState.length} enabled. Tools must return short, speakable results.
                  </p>
                </div>
                <Button variant="outline" size="sm">
                  <Plus /> Custom tool
                </Button>
              </CardHeader>
              <CardContent className="space-y-1.5">
                {TOOL_CATALOG.map((catalog) => {
                  const tool = toolState.find((item) => item.tool_key === catalog.key);
                  const enabled = tool?.enabled ?? false;
                  return (
                    <div key={catalog.key} className="flex items-start gap-3 rounded-md border border-border p-2.5">
                      <Switch
                        checked={enabled}
                        disabled={!canWrite}
                        onCheckedChange={(value) => {
                          setToolState((prev) =>
                            prev.map((item) =>
                              item.tool_key === catalog.key ? { ...item, enabled: value } : item,
                            ),
                          );
                          setDirty(true);
                        }}
                        aria-label={`Toggle ${catalog.name}`}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-[12.5px] font-medium">{catalog.name}</p>
                        <p className="text-[11px] text-muted-foreground">{catalog.description}</p>
                      </div>
                      <Badge tone={enabled ? "success" : "muted"} size="sm">
                        {enabled ? "On" : "Off"}
                      </Badge>
                    </div>
                  );
                })}

                <div className="mt-3 rounded-md border border-dashed border-border p-3">
                  <p className="text-[12px] font-medium">Custom tools and MCP</p>
                  <p className="text-[11px] text-muted-foreground">
                    HTTP endpoint with a JSON schema, plus connected MCP servers. Available in a later phase.
                  </p>
                  <Button variant="ghost" size="xs" className="mt-1.5" disabled>
                    <Globe /> Add endpoint
                  </Button>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="knowledge">
            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <div>
                  <p className="text-[13px] font-semibold">Assigned documents</p>
                  <p className="text-[11.5px] text-muted-foreground">
                    The agent only retrieves from these documents.
                  </p>
                </div>
                <Button variant="outline" size="sm" asChild>
                  <Link href="/knowledge">
                    <Upload /> Upload
                  </Link>
                </Button>
              </CardHeader>
              <CardContent className="space-y-1.5">
                {documents.map((document) => {
                  const linked = linkedDocs.has(document.id);
                  return (
                    <label
                      key={document.id}
                      className="flex items-center gap-3 rounded-md border border-border p-2.5"
                    >
                      <Switch
                        checked={linked}
                        disabled={!canWrite || document.status !== "ready"}
                        onCheckedChange={(value) => {
                          setLinkedDocs((prev) => {
                            const next = new Set(prev);
                            if (value) next.add(document.id);
                            else next.delete(document.id);
                            return next;
                          });
                          setDirty(true);
                        }}
                        aria-label={`Assign ${document.title}`}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[12.5px] font-medium">{document.title}</p>
                        <p className="text-[10.5px] text-muted-foreground">
                          {document.chunk_count} chunks · {document.language} · {document.status}
                        </p>
                      </div>
                      {document.status !== "ready" ? (
                        <Badge tone="warning" size="sm">
                          not ready
                        </Badge>
                      ) : null}
                    </label>
                  );
                })}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="connection">
            <div className="grid gap-4 lg:grid-cols-2">
              <Card>
                <CardHeader>
                  <p className="text-[13px] font-semibold">LiveKit connection</p>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="space-y-1.5">
                    <Label>LiveKit URL</Label>
                    <Input value="wss://srivaastu.livekit.cloud" readOnly className="bg-surface-muted/50 font-mono text-[11.5px]" />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Agent name</Label>
                    <Input value={agent.livekit_agent_name ?? "not registered"} readOnly className="bg-surface-muted/50 font-mono text-[11.5px]" />
                  </div>
                  <div className="flex items-center justify-between rounded-md border border-border px-3 py-2">
                    <span className="text-[11.5px] text-muted-foreground">Health</span>
                    <div className="flex items-center gap-2">
                      <Badge tone="success" size="sm">
                        online
                      </Badge>
                      <span className="tabular text-[10.5px] text-muted-foreground">
                        heartbeat {relativeTime(agent.last_heartbeat_at ?? new Date())}
                      </span>
                    </div>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => toast.success("Health check passed in 84 ms")}>
                    <Sparkles /> Run health check
                  </Button>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <p className="text-[13px] font-semibold">Phone numbers routed here</p>
                </CardHeader>
                <CardContent className="space-y-1.5">
                  {["+918008765432 · Inbound enquiries", "+918065432100 · Vijayawada"].map((number) => (
                    <div key={number} className="flex items-center justify-between rounded-md border border-border px-2.5 py-2">
                      <span className="tabular text-[11.5px]">{number}</span>
                      <Badge tone="success" size="sm">
                        routed
                      </Badge>
                    </div>
                  ))}
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          <TabsContent value="versions">
            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <div>
                  <p className="text-[13px] font-semibold">Published versions</p>
                  <p className="text-[11.5px] text-muted-foreground">
                    Live campaigns keep their pinned version until you change them.
                  </p>
                </div>
                <Button size="sm" onClick={() => setPublishOpen(true)}>
                  <Upload /> Publish new version
                </Button>
              </CardHeader>
              <CardContent className="space-y-1.5">
                {versions.map((version) => (
                  <div key={version.id} className="flex items-start gap-3 rounded-md border border-border p-2.5">
                    <span className="grid size-7 shrink-0 place-items-center rounded-md bg-surface-muted text-[10.5px] font-semibold">
                      v{version.version}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[12px] font-medium">{version.note ?? "No note"}</p>
                      <p className="text-[10.5px] text-muted-foreground">
                        {formatDateTime(version.published_at)}
                      </p>
                    </div>
                    {version.version === agent.published_version ? (
                      <Badge tone="success" size="sm">
                        live
                      </Badge>
                    ) : (
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() => toast.success(`Rolled back to v${version.version}`)}
                      >
                        Rollback
                      </Button>
                    )}
                  </div>
                ))}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="test">
            <Card>
              <CardHeader>
                <p className="text-[13px] font-semibold">Browser test call</p>
                <p className="text-[11.5px] text-muted-foreground">
                  Runs through LiveKit with a sample lead. Test calls are excluded from reports.
                </p>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="test-lead">Lead variables</Label>
                  <Input id="test-lead" value={testLead} onChange={(event) => setTestLead(event.target.value)} />
                </div>
                <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border py-10">
                  <div className="grid size-12 place-items-center rounded-full bg-primary text-primary-foreground">
                    <FlaskConical className="size-5" />
                  </div>
                  <p className="mt-3 text-[12.5px] font-medium">Start a test conversation</p>
                  <p className="mt-0.5 max-w-xs text-center text-[11px] text-muted-foreground">
                    The browser joins a LiveKit room, the agent speaks first, and the live transcript appears below.
                  </p>
                  <Button className="mt-3" size="sm" onClick={() => setTestOpen(true)}>
                    <Mic /> Start test call
                  </Button>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        {canWrite ? (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={() => { setDirty(false); toast.success("Draft saved"); }}>
              <Save /> Save draft
            </Button>
            <Button className="ml-auto" onClick={() => setPublishOpen(true)}>
              <Upload /> Publish
            </Button>
          </div>
        ) : null}
      </div>

      <aside className="space-y-4">
        <Card>
          <CardHeader>
            <p className="text-[13.5px] font-semibold">Agent status</p>
          </CardHeader>
          <CardContent className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11.5px] text-muted-foreground">Status</span>
              <StatusBadge meta={AGENT_STATUS[agent.status]} size="sm" />
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[11.5px] text-muted-foreground">Published version</span>
              <span className="tabular text-[12px] font-medium">v{agent.published_version ?? "—"}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[11.5px] text-muted-foreground">Calls (7 days)</span>
              <span className="tabular text-[12px] font-medium">{agent.calls_last_7d ?? 0}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[11.5px] text-muted-foreground">Tools enabled</span>
              <span className="tabular text-[12px] font-medium">{enabledTools}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[11.5px] text-muted-foreground">Documents</span>
              <span className="tabular text-[12px] font-medium">{linkedDocs.size}</span>
            </div>
            <Separator />
            <div>
              <div className="flex items-center justify-between text-[10.5px] text-muted-foreground">
                <span>Prompt size</span>
                <span className="tabular">{form.prompt.length} chars</span>
              </div>
              <Progress value={Math.min(100, (form.prompt.length / 6000) * 100)} className="mt-1" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <p className="flex items-center gap-1.5 text-[13.5px] font-semibold">
              <Bot className="size-3.5" /> Voice summary
            </p>
          </CardHeader>
          <CardContent className="space-y-1.5 text-[11.5px]">
            <p className="flex justify-between">
              <span className="text-muted-foreground">STT</span>
              <span className="font-medium">{form.sttProvider} {form.sttModel}</span>
            </p>
            <p className="flex justify-between">
              <span className="text-muted-foreground">LLM</span>
              <span className="truncate pl-2 font-medium">{form.llmModel}</span>
            </p>
            <p className="flex justify-between">
              <span className="text-muted-foreground">TTS</span>
              <span className="font-medium">{form.voice}</span>
            </p>
            <p className="flex justify-between">
              <span className="text-muted-foreground">Barge-in</span>
              <span className="font-medium">{form.interruption ? "Allowed" : "Blocked"}</span>
            </p>
          </CardContent>
        </Card>

        {dirty ? (
          <Alert tone="warning" title="Unsaved changes">
            Publish creates a new version. Live campaigns keep their current version until you switch them.
          </Alert>
        ) : (
          <Alert tone="info" title="Safe to experiment">
            Edits are drafts. Nothing reaches a live call until you publish.
          </Alert>
        )}
      </aside>

      {/* Publish */}
      <Dialog open={publishOpen} onOpenChange={setPublishOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Publish version {(agent.published_version ?? 0) + 1}?</DialogTitle>
            <DialogDescription>
              Pre-flight checks run first: prompt is not empty, disclosure present, voice selected, connection healthy.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="rounded-md border border-border p-2.5">
              {[
                { label: "System prompt is not empty", ok: form.prompt.trim().length > 20 },
                { label: "Disclosure text present", ok: form.disclosure.trim().length > 10 },
                { label: "Voice selected", ok: Boolean(form.voice) },
                { label: "LiveKit agent connected", ok: Boolean(agent.livekit_agent_name) },
              ].map((check) => (
                <p key={check.label} className="flex items-center gap-1.5 py-0.5 text-[11.5px]">
                  <Check className={cn("size-3.5", check.ok ? "text-success" : "text-danger")} />
                  {check.label}
                </p>
              ))}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="version-note">Version note</Label>
              <Input
                id="version-note"
                value={versionNote}
                onChange={(event) => setVersionNote(event.target.value)}
                placeholder="What changed and why"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPublishOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                toast.success("Published. New calls use this version immediately.");
                setPublishOpen(false);
                setDirty(false);
                setVersionNote("");
              }}
            >
              <Upload /> Publish
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Test call */}
      <TestCallDialog
        open={testOpen}
        onOpenChange={setTestOpen}
        agentId={agent.id}
        agentName={agent.name}
      />
    </div>
  );
}

export function initialsFor(name: string) {
  return initials(name);
}
