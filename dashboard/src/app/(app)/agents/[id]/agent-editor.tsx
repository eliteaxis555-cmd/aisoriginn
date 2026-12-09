"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Bot,
  Check,
  FlaskConical,
  Globe,
  KeyRound,
  Loader2,
  Mic,
  Plus,
  Save,
  Trash2,
  Upload,
  Undo2,
  Volume2,
} from "lucide-react";
import { toast } from "sonner";

import type {
  Agent,
  AgentTool,
  AgentVariable,
  AgentVersion,
  KbDocument,
  QualificationField,
} from "@/lib/types";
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
import {
  publishAgentAction,
  rollbackAgentAction,
  saveAgentDraftAction,
  type AgentSaveInput,
} from "../actions";
import { saveProviderKeysAction } from "../../settings/providers/actions";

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

const VOICE_SUGGESTIONS = [
  { id: "db704b21-d067-4cfd-8725-0816d5b29f39", label: "Telugu â€” Vaani (current key)" },
  { id: "902c6d4a-08ed-42c5-b01a-7bf8f8ce4ed3", label: "Telugu â€” Meera (legacy key)" },
  { id: "26bfa541-7cb2-49b2-a2a2-c07cfec33e9d", label: "Telugu â€” Alternate" },
];

interface ProviderStatus {
  groq?: string | null;
  soniox?: string | null;
  cartesia?: string | null;
}

interface PhoneRow {
  id: string;
  e164: string;
  label: string | null;
  agentId: string | null;
}

export function AgentEditor({
  agent,
  versions,
  tools,
  documents,
  canWrite,
  providerStatus,
  livekitUrl,
  phoneNumbers,
}: {
  agent: Agent;
  versions: AgentVersion[];
  tools: AgentTool[];
  documents: Array<KbDocument & { linked?: boolean }>;
  canWrite: boolean;
  providerStatus: ProviderStatus;
  livekitUrl: string;
  phoneNumbers: PhoneRow[];
}) {
  const router = useRouter();
  const [form, setForm] = React.useState({
    name: agent.name,
    description: agent.description ?? "",
    language: agent.language,
    firstMessage: agent.first_message ?? "",
    disclosure: agent.disclosure_text,
    prompt: agent.system_prompt,
    variables: (agent.variables ?? []) as AgentVariable[],
    sttProvider: agent.stt?.provider ?? "soniox",
    sttModel: agent.stt?.model ?? "stt-rt-v6",
    sttLanguage: agent.stt?.language ?? "te",
    llmProvider: agent.llm?.provider ?? "groq",
    llmModel: agent.llm?.model ?? "openai/gpt-oss-20b",
    temperature: String(agent.llm?.temperature ?? 0.6),
    maxTokens: String(agent.llm?.max_tokens ?? 512),
    ttsProvider: agent.tts?.provider ?? "cartesia",
    voice: agent.tts?.voice ?? "",
    speed: String(agent.tts?.speed ?? 1),
    emotion: agent.tts?.emotion ?? "",
    turnSensitivity: agent.behavior?.turn_sensitivity ?? "medium",
    interruption: agent.behavior?.interruption_allowed ?? true,
    silenceTimeout: String(agent.behavior?.silence_timeout_seconds ?? 6),
    silenceMessage: agent.behavior?.silence_message ?? "",
    voicemail: agent.behavior?.voicemail_detection ?? false,
    maxCallSeconds: String(agent.max_call_seconds ?? 600),
    endPhrases: (agent.behavior?.end_call_phrases ?? []).join(", "),
    recordingEnabled: agent.recording_enabled ?? true,
    qualificationFields: (agent.behavior?.qualification_fields ?? []) as QualificationField[],
  });
  const [toolState, setToolState] = React.useState<AgentTool[]>(tools);
  const [linkedDocs, setLinkedDocs] = React.useState(
    new Set(documents.filter((document) => document.linked).map((document) => document.id)),
  );
  const [dirty, setDirty] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [publishing, setPublishing] = React.useState(false);
  const [publishOpen, setPublishOpen] = React.useState(false);
  const [versionNote, setVersionNote] = React.useState("");
  const [testOpen, setTestOpen] = React.useState(false);
  const [testLead, setTestLead] = React.useState("Srinivas Rao Â· +919876510000");
  const [activeVersionId, setActiveVersionId] = React.useState(agent.active_version_id);
  const [savedKeys, setSavedKeys] = React.useState<ProviderStatus>(providerStatus);
  const [keyValues, setKeyValues] = React.useState({ groq: "", soniox: "", cartesia: "" });
  const [keysSaving, setKeysSaving] = React.useState(false);
  const [previewing, setPreviewing] = React.useState(false);

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setDirty(true);
  };

  const updateVariable = (index: number, key: keyof AgentVariable, value: string) => {
    setForm((prev) => {
      const variables = prev.variables.map((variable, position) =>
        position === index ? { ...variable, [key]: value } : variable,
      );
      return { ...prev, variables };
    });
    setDirty(true);
  };

  const addVariable = () => {
    setForm((prev) => ({
      ...prev,
      variables: [
        ...prev.variables,
        {
          name: "",
          label: "",
          sample: "",
          source: "lead",
        },
      ],
    }));
    setDirty(true);
  };

  const removeVariable = (index: number) => {
    setForm((prev) => ({
      ...prev,
      variables: prev.variables.filter((_, position) => position !== index),
    }));
    setDirty(true);
  };

  const updateQualificationField = (
    index: number,
    key: keyof QualificationField,
    value: string | boolean,
  ) => {
    setForm((prev) => {
      const qualificationFields = prev.qualificationFields.map((field, position) =>
        position === index ? { ...field, [key]: value } : field,
      );
      return { ...prev, qualificationFields };
    });
    setDirty(true);
  };

  const addQualificationField = () => {
    setForm((prev) => ({
      ...prev,
      qualificationFields: [
        ...prev.qualificationFields,
        { key: "", label: "", question: "", type: "text", required: true },
      ],
    }));
    setDirty(true);
  };

  const removeQualificationField = (index: number) => {
    setForm((prev) => ({
      ...prev,
      qualificationFields: prev.qualificationFields.filter((_, position) => position !== index),
    }));
    setDirty(true);
  };

  const applyAdmissionsFields = () => {
    setForm((prev) => ({
      ...prev,
      qualificationFields: [
        {
          key: "class_grade",
          label: "Class / Grade",
          question: "",
          type: "text",
          required: true,
        },
        {
          key: "syllabus",
          label: "Preferred syllabus",
          question: "",
          type: "text",
          required: true,
        },
        {
          key: "branch",
          label: "Preferred branch / location",
          question: "",
          type: "text",
          required: true,
        },
        {
          key: "visit_timeline",
          label: "Campus visit timeline",
          question: "",
          type: "text",
          required: true,
        },
        {
          key: "consent",
          label: "Consent to counselor callback",
          question: "",
          type: "boolean",
          required: true,
        },
      ],
    }));
    setDirty(true);
    toast.success("Admissions fields added");
  };

  const toggleTool = (key: string, enabled: boolean) => {
    setToolState((prev) => {
      const existing = prev.find((tool) => tool.tool_key === key);
      if (existing) {
        return prev.map((tool) => (tool.tool_key === key ? { ...tool, enabled } : tool));
      }
      const catalog = TOOL_CATALOG.find((entry) => entry.key === key);
      return [
        ...prev,
        {
          id: `local-${key}`,
          org_id: agent.org_id,
          agent_id: agent.id,
          tool_key: key,
          kind: "builtin" as const,
          enabled,
          display_name: catalog?.name ?? key,
          description: catalog?.description ?? null,
          input_schema: null,
          endpoint_url: null,
          http_method: null,
          timeout_ms: 5000,
          config: {},
        },
      ];
    });
    setDirty(true);
  };

  const sampleValues = React.useMemo(() => {
    const values: Record<string, string> = {};
    for (const variable of form.variables) {
      values[variable.name] = variable.sample || `{{${variable.name}}}`;
    }
    return values;
  }, [form.variables]);

  const renderSample = (text: string) =>
    text.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (match, key: string) => sampleValues[key] ?? match);

  const assembledPrompt = `${renderSample(form.prompt)}

---
Lead variables
name: {{lead_name}}        project: {{project}}
city: {{city}}             budget: {{budget}}

Disclosure (spoken first): ${form.disclosure}`;

  const buildInput = (): AgentSaveInput => ({
    name: form.name,
    description: form.description,
    language: form.language,
    firstMessage: form.firstMessage,
    disclosure: form.disclosure,
    prompt: form.prompt,
    variables: form.variables,
    stt: {
      provider: form.sttProvider,
      model: form.sttModel,
      language: form.sttLanguage,
    },
    llm: {
      provider: form.llmProvider,
      model: form.llmModel,
      temperature: Number(form.temperature),
      max_tokens: Number(form.maxTokens),
    },
    tts: {
      provider: form.ttsProvider,
      voice: form.voice,
      speed: Number(form.speed),
      emotion: form.emotion,
    },
    behavior: {
      turn_sensitivity: form.turnSensitivity,
      interruption_allowed: form.interruption,
      silence_timeout_seconds: Number(form.silenceTimeout),
      silence_message: form.silenceMessage,
      voicemail_detection: form.voicemail,
      end_call_phrases: form.endPhrases
        .split(",")
        .map((phrase) => phrase.trim())
        .filter(Boolean),
      transfer_enabled: Boolean(agent.behavior.transfer_enabled),
    },
    qualificationFields: form.qualificationFields,
    maxCallSeconds: Number(form.maxCallSeconds),
    recordingEnabled: form.recordingEnabled,
  });

  const toolPayload = toolState.map((tool) => ({
    tool_key: tool.tool_key,
    enabled: tool.enabled,
  }));

  const saveDraft = async () => {
    setSaving(true);
    const result = await saveAgentDraftAction(agent.id, buildInput(), toolPayload, [...linkedDocs]);
    setSaving(false);
    if (!result.ok) {
      toast.error(result.message);
      return;
    }
    setDirty(false);
    toast.success(result.message);
    router.refresh();
  };

  // A test call always uses the saved row, so save the visible form first.
  // Otherwise an edit made a second ago looks like "the setting is ignored".
  const openTestCall = async () => {
    if (canWrite) {
      setSaving(true);
      const result = await saveAgentDraftAction(agent.id, buildInput(), toolPayload, [...linkedDocs]);
      setSaving(false);
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      setDirty(false);
      router.refresh();
    }
    setTestOpen(true);
  };

  const publish = async () => {
    setPublishing(true);
    const result = await publishAgentAction(
      agent.id,
      buildInput(),
      versionNote,
      toolPayload,
      [...linkedDocs],
    );
    setPublishing(false);
    if (!result.ok) {
      toast.error(result.message);
      return;
    }
    setDirty(false);
    setPublishOpen(false);
    setVersionNote("");
    setActiveVersionId(result.versionId);
    toast.success(result.message);
    router.refresh();
  };

  const rollback = async (versionId: string, version: number) => {
    const result = await rollbackAgentAction(agent.id, versionId);
    if (!result.ok) {
      toast.error(result.message);
      return;
    }
    setActiveVersionId(versionId);
    toast.success(result.message);
    // The snapshot restored different form values; reload so the editor
    // shows exactly what was rolled back.
    window.setTimeout(() => window.location.reload(), 400);
  };

  const saveKeys = async () => {
    setKeysSaving(true);
    const result = await saveProviderKeysAction(keyValues);
    setKeysSaving(false);
    if (!result.ok) {
      toast.error(result.message);
      return;
    }
    setSavedKeys((prev) => ({
      groq: keyValues.groq ? keyValues.groq.slice(-4) : prev.groq,
      soniox: keyValues.soniox ? keyValues.soniox.slice(-4) : prev.soniox,
      cartesia: keyValues.cartesia ? keyValues.cartesia.slice(-4) : prev.cartesia,
    }));
    setKeyValues({ groq: "", soniox: "", cartesia: "" });
    toast.success(result.message);
    router.refresh();
  };

  const previewVoice = async () => {
    setPreviewing(true);
    try {
      const response = await fetch("/api/voice/preview", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          voice: form.voice,
          speed: Number(form.speed) || 1,
          emotion: form.emotion,
        }),
      });
      if (!response.ok) {
        const detail = (await response.json().catch(() => ({}))) as { error?: string };
        toast.error(detail.error ?? "Voice preview failed.");
        return;
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.onended = () => URL.revokeObjectURL(url);
      await audio.play();
    } catch {
      toast.error("Could not play the preview.");
    } finally {
      setPreviewing(false);
    }
  };

  const enabledTools = toolState.filter((tool) => tool.enabled).length;
  const routedNumbers = phoneNumbers.filter((number) => number.agentId === agent.id);
  const checks = [
    { label: "System prompt is not empty", ok: form.prompt.trim().length > 20 },
    { label: "Voice selected", ok: Boolean(form.voice) },
  ];
  const readyToPublish = checks.every((check) => check.ok);
  const disclosureMissing = form.disclosure.trim().length === 0;
  const keysMissing = !savedKeys.groq || !savedKeys.cartesia;

  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <div className="min-w-0 xl:col-span-2">
        {dirty ? (
          <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-warning/30 bg-warning-soft px-3 py-2 text-[12px] text-warning-foreground">
            <span className="size-1.5 rounded-full bg-warning" />
            Unsaved changes
            <Button
              variant="ghost"
              size="xs"
              className="ml-auto"
              onClick={() => {
                setDirty(false);
                toast.success("Changes discarded");
                window.location.reload();
              }}
            >
              <Undo2 /> Discard
            </Button>
            <Button size="xs" onClick={saveDraft} disabled={saving}>
              {saving ? <Loader2 className="animate-spin" /> : <Save />} Save draft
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
                    <Input
                      id="agent-name"
                      value={form.name}
                      onChange={(event) => set("name", event.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="agent-lang">Language</Label>
                    <Select
                      value={form.language}
                      onValueChange={(value) => {
                        set("language", value);
                        set("sttLanguage", value.split("-")[0]);
                      }}
                    >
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
                  <FieldHint>
                    Spoken exactly as written. Keep it short â€” it is read aloud before the caller replies.
                  </FieldHint>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="disclosure">Disclosure</Label>
                  <Textarea
                    id="disclosure"
                    value={form.disclosure}
                    onChange={(event) => set("disclosure", event.target.value)}
                    className="min-h-[72px] text-[13px]"
                  />
                  <FieldHint>
                    Recommended: automated assistant and recording notice. Leave empty if your
                    compliance setup handles it elsewhere.
                  </FieldHint>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label>Variables</Label>
                    <Button variant="outline" size="xs" onClick={addVariable} disabled={!canWrite}>
                      <Plus /> Add variable
                    </Button>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    These are values you already know about the lead â€” not questions. Use{" "}
                    <code className="rounded bg-surface-muted px-1 font-mono text-[10.5px]">{`{{name}}`}</code>{" "}
                    in the prompt or first message. The agent's questions come from the system prompt,
                    not from this list.
                  </p>
                  <div className="overflow-hidden rounded-md border border-border">
                    {form.variables.map((variable, index) => (
                      <div
                        key={index}
                        className="grid gap-2 border-b border-border px-2.5 py-2 last:border-b-0 sm:grid-cols-[1fr_1fr_1fr_auto]"
                      >
                        <Input
                          value={variable.name}
                          onChange={(event) => updateVariable(index, "name", event.target.value)}
                          onFocus={(event) => event.currentTarget.select()}
                          placeholder="lead_name"
                          className="font-mono text-[11.5px]"
                          aria-label="Variable name"
                        />
                        <Input
                          value={variable.label}
                          onChange={(event) => updateVariable(index, "label", event.target.value)}
                          placeholder="Caller name"
                          className="text-[11.5px]"
                          aria-label="Variable label"
                        />
                        <Input
                          value={variable.sample}
                          onChange={(event) => updateVariable(index, "sample", event.target.value)}
                          placeholder="Sample value"
                          className="text-[11.5px]"
                          aria-label="Sample value"
                        />
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() => removeVariable(index)}
                          disabled={!canWrite}
                          aria-label={`Remove ${variable.name}`}
                        >
                          <Trash2 />
                        </Button>
                      </div>
                    ))}
                    {form.variables.length === 0 ? (
                      <p className="px-2.5 py-3 text-[11.5px] text-muted-foreground">
                        No variables configured. Add one to personalise the prompt.
                      </p>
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
                    Sent on every turn. Use {`{{variable}}`} placeholders for lead data.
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
                    <span>â‰ˆ {Math.round(form.prompt.length / 4)} tokens</span>
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <p className="text-[13px] font-semibold">Assembled preview</p>
                  <p className="text-[11.5px] text-muted-foreground">
                    With your sample values, exactly as the model receives it.
                  </p>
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
                        <SelectItem value="stt-rt-v6">stt-rt-v6 (Soniox, fastest)</SelectItem>
                        <SelectItem value="stt-rt-v5">stt-rt-v5 (legacy)</SelectItem>
                        <SelectItem value="whisper-large-v3">whisper-large-v3 (Groq)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>STT language</Label>
                    <Input
                      value={form.sttLanguage}
                      onChange={(event) => set("sttLanguage", event.target.value)}
                      className="font-mono text-[11.5px]"
                    />
                    <FieldHint>Two-letter code, e.g. te.</FieldHint>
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
                        <SelectItem value="qwen/qwen3.8-27b">qwen/qwen3.8-27b (Groq, fastest)</SelectItem>
                        <SelectItem value="openai/gpt-oss-120b">openai/gpt-oss-120b (Groq, stronger)</SelectItem>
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
                    <FieldHint>0 = focused, 1 = creative. Applied on the next call.</FieldHint>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Max tokens</Label>
                    <Input
                      value={form.maxTokens}
                      onChange={(event) => set("maxTokens", event.target.value)}
                      className="tabular"
                      inputMode="numeric"
                    />
                    <FieldHint>Maximum length of one spoken reply.</FieldHint>
                  </div>
                </div>

                <Separator />

                <div className="grid gap-3 sm:grid-cols-4">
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
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="voice-id">Cartesia voice ID</Label>
                    <Input
                      id="voice-id"
                      list="cartesia-voice-options"
                      value={form.voice}
                      onChange={(event) => set("voice", event.target.value)}
                      placeholder="Paste any Cartesia voice UUID"
                      className="font-mono text-[11.5px]"
                    />
                    <datalist id="cartesia-voice-options">
                      {VOICE_SUGGESTIONS.map((voice) => (
                        <option key={voice.id} value={voice.id}>
                          {voice.label}
                        </option>
                      ))}
                    </datalist>
                    <FieldHint>
                      Paste the voice ID from Cartesia. It is passed straight to the TTS plugin.
                    </FieldHint>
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

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>Emotion (optional)</Label>
                    <Input
                      value={form.emotion}
                      onChange={(event) => set("emotion", event.target.value)}
                      placeholder="e.g. calm, cheerful"
                    />
                    <FieldHint>Leave empty to use the provider default.</FieldHint>
                  </div>
                  <div className="flex items-end gap-2">
                    <Button variant="outline" size="sm" onClick={previewVoice} disabled={previewing}>
                      {previewing ? <Loader2 className="animate-spin" /> : <Volume2 />} Preview voice
                    </Button>
                    <span className="pb-1 text-[11px] text-muted-foreground">
                      â€œà°¨à°®à°¸à±à°•à°¾à°°à°‚, à°¨à±‡à°¨à± à°ªà±à°°à°¿à°¯à°¾ à°®à°¾à°Ÿà±à°²à°¾à°¡à±à°¤à±à°¨à±à°¨à°¾à°¨à±.â€
                    </span>
                  </div>
                </div>

                <Separator />

                <div className="space-y-3 rounded-md border border-border p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="flex items-center gap-1.5 text-[12.5px] font-semibold">
                        <KeyRound className="size-3.5" /> Provider API keys
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        Stored once per organisation and sent to the agent over its authenticated config call.
                      </p>
                    </div>
                    <Button variant="ghost" size="xs" asChild>
                      <Link href="/settings/providers">Open settings</Link>
                    </Button>
                  </div>

                  {(
                    [
                      { key: "groq" as const, label: "Groq API key", hint: "LLM + Whisper", placeholder: "gsk_â€¦" },
                      { key: "soniox" as const, label: "Soniox API key", hint: "Telugu STT", placeholder: "â€¦" },
                      { key: "cartesia" as const, label: "Cartesia API key", hint: "Telugu TTS", placeholder: "sk_car_â€¦" },
                    ]
                  ).map((field) => (
                    <div key={field.key} className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <Label htmlFor={`agent-key-${field.key}`}>{field.label}</Label>
                        {savedKeys[field.key] ? (
                          <Badge tone="success" size="sm">
                            saved â€¢â€¢â€¢â€¢{savedKeys[field.key]}
                          </Badge>
                        ) : (
                          <Badge tone="muted" size="sm">
                            using .env
                          </Badge>
                        )}
                      </div>
                      <Input
                        id={`agent-key-${field.key}`}
                        type="password"
                        autoComplete="off"
                        value={keyValues[field.key]}
                        onChange={(event) =>
                          setKeyValues((prev) => ({ ...prev, [field.key]: event.target.value }))
                        }
                        placeholder={
                          savedKeys[field.key]
                            ? `â€¢â€¢â€¢â€¢${savedKeys[field.key]} (saved)`
                            : field.placeholder
                        }
                        className="font-mono text-[12px]"
                      />
                      <FieldHint>{field.hint}. Leave empty to keep the current key.</FieldHint>
                    </div>
                  ))}

                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[10.5px] text-muted-foreground">
                      Keys take effect on the next call.
                    </span>
                    <Button size="sm" onClick={saveKeys} disabled={keysSaving || !canWrite}>
                      {keysSaving ? <Loader2 className="animate-spin" /> : <Save />} Save keys
                    </Button>
                  </div>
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
                    <Select
                      value={form.turnSensitivity}
                      onValueChange={(value) =>
                        set("turnSensitivity", value as typeof form.turnSensitivity)
                      }
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="low">Low â€” wait longer</SelectItem>
                        <SelectItem value="medium">Medium</SelectItem>
                        <SelectItem value="high">High â€” respond quickly</SelectItem>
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
                  {
                    key: "interruption" as const,
                    label: "Allow interruptions (barge-in)",
                    hint: "The caller can cut the agent off mid-sentence.",
                  },
                  {
                    key: "voicemail" as const,
                    label: "Detect voicemail",
                    hint: "Stored for the dialer; LiveKit answering-machine detection is not enabled yet.",
                  },
                  {
                    key: "recordingEnabled" as const,
                    label: "Record calls",
                    hint: "Stored for the recording pipeline. Audio starts only after LiveKit Egress is configured.",
                  },
                ].map((item) => (
                  <label
                    key={item.key}
                    className="flex items-start justify-between gap-4 rounded-md border border-border p-3"
                  >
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
                    <FieldHint>How long the agent waits before the caller is marked away.</FieldHint>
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

                <div className="space-y-3 rounded-md border border-border p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-[12.5px] font-semibold">Qualification fields</p>
                      <p className="text-[11px] text-muted-foreground">
                        Leave empty for the built-in real-estate flow (location, budget, property
                        type, BHK, timeline, consent). Add fields to replace it for this agent â€”
                        e.g. class_grade, syllabus, branch, visit_timeline.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={applyAdmissionsFields}
                        disabled={!canWrite}
                      >
                        Admissions example
                      </Button>
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={addQualificationField}
                        disabled={!canWrite}
                      >
                        <Plus /> Add field
                      </Button>
                    </div>
                  </div>

                  {form.qualificationFields.length === 0 ? (
                    <p className="text-[11.5px] text-muted-foreground">
                      Using the built-in real-estate fields.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {form.qualificationFields.map((field, index) => (
                        <div
                          key={index}
                          className="space-y-2 rounded-md border border-border p-2.5"
                        >
                          <div className="grid gap-2 sm:grid-cols-2">
                            <Input
                              value={field.key}
                              onChange={(event) =>
                                updateQualificationField(index, "key", event.target.value)
                              }
                              placeholder="class_grade"
                              aria-label="Field key"
                              className="font-mono text-[11.5px]"
                            />
                            <Input
                              value={field.label}
                              onChange={(event) =>
                                updateQualificationField(index, "label", event.target.value)
                              }
                              placeholder="Class / Grade"
                              aria-label="Field label"
                              className="text-[11.5px]"
                            />
                          </div>
                          <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto]">
                            <Input
                              value={field.question}
                              onChange={(event) =>
                                updateQualificationField(index, "question", event.target.value)
                              }
                              placeholder="Optional fixed Telugu question (leave empty to let the model phrase it)"
                              aria-label="Field question"
                              className="font-telugu text-[11.5px]"
                            />
                            <Select
                              value={field.type}
                              onValueChange={(value) =>
                                updateQualificationField(index, "type", value)
                              }
                            >
                              <SelectTrigger className="w-[110px]">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="text">Text</SelectItem>
                                <SelectItem value="number">Number</SelectItem>
                                <SelectItem value="boolean">Yes / No</SelectItem>
                              </SelectContent>
                            </Select>
                            <Button
                              variant="ghost"
                              size="xs"
                              onClick={() => removeQualificationField(index)}
                              disabled={!canWrite}
                              aria-label={`Remove ${field.key}`}
                            >
                              <Trash2 />
                            </Button>
                          </div>
                          <label className="flex items-center gap-2 text-[11px] text-muted-foreground">
                            <Switch
                              checked={field.required}
                              onCheckedChange={(value) =>
                                updateQualificationField(index, "required", value)
                              }
                            />
                            Required before handoff
                          </label>
                        </div>
                      ))}
                    </div>
                  )}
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
                    {enabledTools} of {TOOL_CATALOG.length} enabled. Tools must return short, speakable results.
                  </p>
                </div>
                <Button variant="outline" size="sm" disabled>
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
                        onCheckedChange={(value) => toggleTool(catalog.key, value)}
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
                          {document.chunk_count} chunks Â· {document.language} Â· {document.status}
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
                {documents.length === 0 ? (
                  <p className="px-1 py-2 text-[11.5px] text-muted-foreground">
                    No documents yet. Upload one from the Knowledge page.
                  </p>
                ) : null}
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
                    <Input
                      value={livekitUrl || "Not set"}
                      readOnly
                      className="bg-surface-muted/50 font-mono text-[11.5px]"
                    />
                    {!livekitUrl ? (
                      <FieldHint>
                        Add it under{" "}
                        <Link href="/settings/providers" className="text-primary underline">
                          Settings â†’ Provider keys
                        </Link>
                        .
                      </FieldHint>
                    ) : null}
                  </div>
                  <div className="space-y-1.5">
                    <Label>Agent dispatch</Label>
                    <Input
                      value={agent.livekit_agent_name ?? "auto-dispatch (default worker)"}
                      readOnly
                      className="bg-surface-muted/50 font-mono text-[11.5px]"
                    />
                  </div>
                  <div className="flex items-center justify-between rounded-md border border-border px-3 py-2">
                    <span className="text-[11.5px] text-muted-foreground">Last config request</span>
                    <div className="flex items-center gap-2">
                      <Badge tone={agent.last_heartbeat_at ? "success" : "muted"} size="sm">
                        {agent.last_heartbeat_at ? "seen" : "no heartbeat"}
                      </Badge>
                      <span className="tabular text-[10.5px] text-muted-foreground">
                        {agent.last_heartbeat_at ? relativeTime(agent.last_heartbeat_at) : "start a test call"}
                      </span>
                    </div>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    The worker joins any room it is dispatched to. The room metadata tells it which agent
                    to load, so a new agent does not need a separate deployment.
                  </p>
                  <Button variant="outline" size="sm" onClick={openTestCall}>
                    <FlaskConical /> Start test call
                  </Button>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <p className="text-[13px] font-semibold">Phone numbers routed here</p>
                </CardHeader>
                <CardContent className="space-y-1.5">
                  {routedNumbers.map((number) => (
                    <div
                      key={number.id}
                      className="flex items-center justify-between rounded-md border border-border px-2.5 py-2"
                    >
                      <span className="tabular text-[11.5px]">
                        {number.e164}
                        {number.label ? ` Â· ${number.label}` : ""}
                      </span>
                      <Badge tone="success" size="sm">
                        routed
                      </Badge>
                    </div>
                  ))}
                  {routedNumbers.length === 0 ? (
                    <p className="px-1 py-2 text-[11.5px] text-muted-foreground">
                      No numbers routed yet. Add one under{" "}
                      <Link href="/settings/numbers" className="text-primary underline">
                        Settings â†’ Numbers
                      </Link>
                      .
                    </p>
                  ) : null}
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
                    Publishing snapshots these settings so you can roll back. New calls use the latest saved configuration.
                  </p>
                </div>
                <Button size="sm" onClick={() => setPublishOpen(true)} disabled={!canWrite}>
                  <Upload /> Publish new version
                </Button>
              </CardHeader>
              <CardContent className="space-y-1.5">
                {versions.map((version) => (
                  <div
                    key={version.id}
                    className="flex items-start gap-3 rounded-md border border-border p-2.5"
                  >
                    <span className="grid size-7 shrink-0 place-items-center rounded-md bg-surface-muted text-[10.5px] font-semibold">
                      v{version.version}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[12px] font-medium">{version.note ?? "No note"}</p>
                      <p className="text-[10.5px] text-muted-foreground">
                        {formatDateTime(version.published_at)}
                      </p>
                    </div>
                    {version.id === activeVersionId ? (
                      <Badge tone="success" size="sm">
                        live
                      </Badge>
                    ) : (
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() => rollback(version.id, version.version)}
                        disabled={!canWrite}
                      >
                        Rollback
                      </Button>
                    )}
                  </div>
                ))}
                {versions.length === 0 ? (
                  <p className="px-1 py-2 text-[11.5px] text-muted-foreground">
                    Nothing published yet. Publish to create version 1.
                  </p>
                ) : null}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="test">
            <Card>
              <CardHeader>
                <p className="text-[13px] font-semibold">Browser test call</p>
                <p className="text-[11.5px] text-muted-foreground">
                  Runs through LiveKit with this agent&apos;s saved settings. Test calls are excluded from
                  reports.
                </p>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="test-lead">Lead variables</Label>
                  <Input
                    id="test-lead"
                    value={testLead}
                    onChange={(event) => setTestLead(event.target.value)}
                  />
                </div>
                <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border py-10">
                  <div className="grid size-12 place-items-center rounded-full bg-primary text-primary-foreground">
                    <FlaskConical className="size-5" />
                  </div>
                  <p className="mt-3 text-[12.5px] font-medium">Start a test conversation</p>
                  <p className="mt-0.5 max-w-xs text-center text-[11px] text-muted-foreground">
                    The browser joins a LiveKit room, the agent speaks first, and the live transcript
                    appears below.
                  </p>
                  <Button className="mt-3" size="sm" onClick={openTestCall}>
                    <Mic /> Start test call
                  </Button>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        {canWrite ? (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={saveDraft} disabled={saving}>
              {saving ? <Loader2 className="animate-spin" /> : <Save />} Save draft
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
              <span className="tabular text-[12px] font-medium">v{agent.published_version ?? "â€”"}</span>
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
              <span className="font-medium">
                {form.sttProvider} {form.sttModel}
              </span>
            </p>
            <p className="flex justify-between">
              <span className="text-muted-foreground">LLM</span>
              <span className="truncate pl-2 font-medium">{form.llmModel}</span>
            </p>
            <p className="flex justify-between">
              <span className="text-muted-foreground">Temperature</span>
              <span className="font-medium">{form.temperature}</span>
            </p>
            <p className="flex justify-between">
              <span className="text-muted-foreground">TTS</span>
              <span className="truncate pl-2 font-mono text-[10.5px] font-medium">{form.voice}</span>
            </p>
            <p className="flex justify-between">
              <span className="text-muted-foreground">Barge-in</span>
              <span className="font-medium">{form.interruption ? "Allowed" : "Blocked"}</span>
            </p>
          </CardContent>
        </Card>

        {dirty ? (
          <Alert tone="warning" title="Unsaved changes">
            Publish snapshots these settings. Until you save, new calls keep using the last saved
            configuration.
          </Alert>
        ) : (
          <Alert tone="info" title="Safe to experiment">
            Save a draft to apply changes to the next call. Publish when you want a rollback point.
          </Alert>
        )}
      </aside>

      {/* Publish */}
      <Dialog open={publishOpen} onOpenChange={setPublishOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Publish version {(agent.published_version ?? 0) + 1}?</DialogTitle>
            <DialogDescription>
              Pre-flight checks run first. The new version is stored as a snapshot so you can roll back.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="rounded-md border border-border p-2.5">
              {checks.map((check) => (
                <p key={check.label} className="flex items-center gap-1.5 py-0.5 text-[11.5px]">
                  <Check className={cn("size-3.5", check.ok ? "text-success" : "text-danger")} />
                  {check.label}
                </p>
              ))}
            </div>
            {disclosureMissing ? (
              <Alert tone="warning" title="No disclosure text">
                You can publish, but automated-call rules may require a disclosure. Add one before
                calling real leads.
              </Alert>
            ) : null}
            {keysMissing ? (
              <Alert tone="warning" title="Provider keys not saved in the dashboard">
                The worker will fall back to its own .env keys. Save Groq, Soniox and Cartesia keys
                under Voice pipeline if you want this agent to use dashboard-managed keys.
              </Alert>
            ) : null}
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
            <Button onClick={publish} disabled={!readyToPublish || publishing}>
              {publishing ? <Loader2 className="animate-spin" /> : <Upload />} Publish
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

