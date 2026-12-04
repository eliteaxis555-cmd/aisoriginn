"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Bot, Check, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";

import { createAgentAction } from "../actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { Label, FieldHint } from "@/components/ui/label";
import { Alert } from "@/components/ui/alert";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const TEMPLATE = {
  firstMessage:
    "నమస్కారం అండి! నేను శ్రీ వాస్తు రియల్టీ నుండి ప్రియా మాట్లాడుతున్నాను. ఈ కాల్ ఆటోమేటేడ్ అసిస్టెంట్ ద్వారా జరుగుతోంది మరియు రికార్డ్ అవుతుంది.",
  disclosure:
    "This call is handled by an automated assistant and is recorded for quality and training purposes. ఈ కాల్ రికార్డ్ కావడానికి మీరు అంగీకరిస్తున్నారా?",
  prompt: `You are a Telugu-speaking real-estate lead qualification agent for Sri Vaastu Realty.

Your job:
1. Greet the caller warmly (the greeting is played separately — do not repeat it).
2. Qualify the lead: location, budget, property type, BHK, purchase timeline and consent to be contacted.
3. Use the lead variables when they are provided:
   - Caller name: {{lead_name}}
   - City: {{city}}
   - Project: {{project}}
   - Budget: {{budget}}

Rules:
- Always respond in Telugu. English words are fine when the caller uses them.
- Sound like a warm, natural person. Never read a script.
- Ask only one question per response and keep it to one or two sentences.
- Never invent prices, approvals, amenities or availability.
- If the caller is not interested or asks to stop, say goodbye politely.`,
};

export function NewAgentForm() {
  const router = useRouter();
  const [saving, setSaving] = React.useState(false);
  const [form, setForm] = React.useState({
    name: "",
    description: "",
    language: "te-IN",
    firstMessage: "",
    disclosure: "",
    prompt: "",
  });

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const applyTemplate = () => {
    setForm((prev) => ({
      ...prev,
      firstMessage: prev.firstMessage || TEMPLATE.firstMessage,
      disclosure: prev.disclosure || TEMPLATE.disclosure,
      prompt: prev.prompt || TEMPLATE.prompt,
    }));
    toast.success("Telugu real-estate template applied");
  };

  const submit = async () => {
    if (form.name.trim().length < 3) {
      toast.error("Give the agent a name of at least 3 characters.");
      return;
    }
    if (form.prompt.trim().length < 20) {
      toast.error("Write a system prompt of at least 20 characters.");
      return;
    }
    setSaving(true);
    const result = await createAgentAction(form);
    setSaving(false);
    if (!result.ok) {
      toast.error(result.message);
      return;
    }
    toast.success("Agent created. Add variables and publish when ready.");
    router.push(`/agents/${result.agentId}`);
  };

  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <div className="space-y-4 xl:col-span-2">
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <div>
              <p className="text-[13px] font-semibold">Basics</p>
              <p className="text-[11.5px] text-muted-foreground">
                The name is shown in campaigns and call reports.
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={applyTemplate}>
              <Sparkles /> Use Telugu template
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="new-agent-name">
                  Name <span className="text-danger">*</span>
                </Label>
                <Input
                  id="new-agent-name"
                  value={form.name}
                  onChange={(event) => set("name", event.target.value)}
                  placeholder="Priya — Site Visit Qualifier"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-agent-language">Language</Label>
                <Select value={form.language} onValueChange={(value) => set("language", value)}>
                  <SelectTrigger id="new-agent-language">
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
              <Label htmlFor="new-agent-description">Description</Label>
              <Input
                id="new-agent-description"
                value={form.description}
                onChange={(event) => set("description", event.target.value)}
                placeholder="What this agent is for"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="new-agent-first">First message</Label>
              <Textarea
                id="new-agent-first"
                lang="te"
                value={form.firstMessage}
                onChange={(event) => set("firstMessage", event.target.value)}
                className="min-h-[90px] font-telugu text-[13px] leading-[1.8]"
                placeholder={TEMPLATE.firstMessage}
              />
              <FieldHint>Spoken exactly as written before the caller replies.</FieldHint>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="new-agent-disclosure">
                Disclosure <span className="text-danger">*</span>
              </Label>
              <Textarea
                id="new-agent-disclosure"
                value={form.disclosure}
                onChange={(event) => set("disclosure", event.target.value)}
                className="min-h-[72px] text-[13px]"
                placeholder={TEMPLATE.disclosure}
              />
              <FieldHint>Automated assistant and recording notice. Required to publish.</FieldHint>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <p className="text-[13px] font-semibold">System prompt</p>
            <p className="text-[11.5px] text-muted-foreground">
              This is the instruction the model follows on every turn. Use{" "}
              {`{{variable}}`} placeholders for lead data.
            </p>
          </CardHeader>
          <CardContent>
            <Textarea
              value={form.prompt}
              onChange={(event) => set("prompt", event.target.value)}
              className="min-h-[300px] font-mono text-[12px] leading-relaxed"
              placeholder={TEMPLATE.prompt}
            />
            <div className="mt-1.5 flex items-center justify-between text-[10.5px] text-muted-foreground">
              <span>{form.prompt.length} characters</span>
              <span>≈ {Math.round(form.prompt.length / 4)} tokens</span>
            </div>
          </CardContent>
        </Card>

        <div className="flex items-center gap-2">
          <Button onClick={submit} disabled={saving}>
            {saving ? <Loader2 className="animate-spin" /> : <Bot />}
            Create agent
          </Button>
          <Button variant="ghost" onClick={() => router.push("/agents")}>
            Cancel
          </Button>
        </div>
      </div>

      <aside className="space-y-4">
        <Card>
          <CardHeader>
            <p className="text-[13.5px] font-semibold">What happens next</p>
          </CardHeader>
          <CardContent className="space-y-2.5 text-[11.5px] text-muted-foreground">
            {[
              "The agent is created as a draft — no calls use it yet.",
              "Open Voice pipeline to choose Soniox / Groq / Cartesia and paste API keys.",
              "Add variables, tools and knowledge in the editor.",
              "Publish to create version 1, then run a browser test call.",
            ].map((line) => (
              <p key={line} className="flex gap-2">
                <Check className="mt-0.5 size-3.5 shrink-0 text-success" />
                {line}
              </p>
            ))}
          </CardContent>
        </Card>

        <Alert tone="info" title="Keys are organisation-wide">
          Groq, Soniox, Cartesia and LiveKit keys are stored once under Settings → Provider keys.
          Every agent in the organisation reuses them, and the agent receives them over an
          authenticated config call.
        </Alert>
      </aside>
    </div>
  );
}
