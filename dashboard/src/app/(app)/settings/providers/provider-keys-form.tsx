"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Save, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label, FieldHint } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { saveProviderKeysAction } from "./actions";

export interface ProviderKeyStatus {
  groq?: string | null;
  soniox?: string | null;
  cartesia?: string | null;
  livekitApiKey?: string | null;
  livekitApiSecret?: string | null;
  livekitUrl?: string;
  updatedAt?: string | null;
}

const FIELDS = [
  {
    key: "groq" as const,
    label: "Groq API key",
    hint: "Used by the language model (openai/gpt-oss-120b, openai/gpt-oss-20b) and Whisper fallback.",
    placeholder: "gsk_…",
  },
  {
    key: "soniox" as const,
    label: "Soniox API key",
    hint: "Telugu speech to text (stt-rt-v6).",
    placeholder: "…",
  },
  {
    key: "cartesia" as const,
    label: "Cartesia API key",
    hint: "Telugu voice synthesis.",
    placeholder: "sk_car_…",
  },
  {
    key: "livekitApiKey" as const,
    label: "LiveKit API key",
    hint: "Used by the dashboard to create test rooms and join calls.",
    placeholder: "API…",
  },
  {
    key: "livekitApiSecret" as const,
    label: "LiveKit API secret",
    hint: "Server-side only.",
    placeholder: "…",
  },
] as const;

export function ProviderKeysForm({ status: initialStatus }: { status: ProviderKeyStatus }) {
  const router = useRouter();
  const [status, setStatus] = React.useState(initialStatus);
  const [values, setValues] = React.useState({
    groq: "",
    soniox: "",
    cartesia: "",
    livekitApiKey: "",
    livekitApiSecret: "",
    livekitUrl: status.livekitUrl ?? "",
  });
  const [saving, setSaving] = React.useState(false);

  const submit = async () => {
    setSaving(true);
    const result = await saveProviderKeysAction(values);
    setSaving(false);
    if (!result.ok) {
      toast.error(result.message);
      return;
    }
    toast.success(result.message);
    setStatus((prev) => ({
      ...prev,
      groq: values.groq ? values.groq.slice(-4) : prev.groq,
      soniox: values.soniox ? values.soniox.slice(-4) : prev.soniox,
      cartesia: values.cartesia ? values.cartesia.slice(-4) : prev.cartesia,
      livekitApiKey: values.livekitApiKey ? values.livekitApiKey.slice(-4) : prev.livekitApiKey,
      livekitApiSecret: values.livekitApiSecret ? values.livekitApiSecret.slice(-4) : prev.livekitApiSecret,
      livekitUrl: values.livekitUrl || prev.livekitUrl,
    }));
    setValues((prev) => ({ ...prev, groq: "", soniox: "", cartesia: "", livekitApiKey: "", livekitApiSecret: "" }));
    router.refresh();
  };

  return (
    <div className="space-y-4">
      <Alert tone="info" title="Keys are encrypted before they are stored">
        Only the last four characters are ever shown again. The agent receives the decrypted values over its
        authenticated config call; the browser never sees them.
      </Alert>

      <Card>
        <CardHeader>
          <p className="flex items-center gap-1.5 text-[13.5px] font-semibold">
            <KeyRound className="size-3.5" /> Model and voice providers
          </p>
          <p className="text-[11.5px] text-muted-foreground">
            Leave a field empty to keep the current key. Keys take effect on the next call.
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          {FIELDS.map((field) => {
            const saved = status[field.key];
            return (
              <div key={field.key} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor={`key-${field.key}`}>{field.label}</Label>
                  {saved ? (
                    <Badge tone="success" size="sm">
                      saved ••••{saved}
                    </Badge>
                  ) : (
                    <Badge tone="muted" size="sm">
                      using .env
                    </Badge>
                  )}
                </div>
                <Input
                  id={`key-${field.key}`}
                  type="password"
                  autoComplete="off"
                  value={values[field.key]}
                  onChange={(event) => setValues({ ...values, [field.key]: event.target.value })}
                  placeholder={saved ? `••••${saved} (saved)` : field.placeholder}
                  className="font-mono text-[12px]"
                />
                <FieldHint>{field.hint}</FieldHint>
              </div>
            );
          })}

          <div className="space-y-1.5 border-t border-border pt-3">
            <Label htmlFor="key-livekit-url">LiveKit URL</Label>
            <Input
              id="key-livekit-url"
              value={values.livekitUrl}
              onChange={(event) => setValues({ ...values, livekitUrl: event.target.value })}
              placeholder="wss://your-project.livekit.cloud"
              className="font-mono text-[12px]"
            />
            <FieldHint>Not secret. Used to create browser test rooms.</FieldHint>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="flex items-center gap-1.5 text-[10.5px] text-muted-foreground">
              <ShieldCheck className="size-3" /> AES-256-GCM at rest
            </span>
            <Button onClick={submit} loading={saving}>
              <Save /> Save keys
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <p className="text-[13.5px] font-semibold">Supported providers</p>
        </CardHeader>
        <CardContent className="grid gap-2 text-[11.5px] text-muted-foreground sm:grid-cols-2">
          <p>• Speech to text: Soniox `stt-rt-v6` or Groq Whisper.</p>
          <p>• Language model: Groq `openai/gpt-oss-20b`, `llama-3.3-70b-versatile`.</p>
          <p>• Text to speech: Cartesia `sonic-3.5`.</p>
          <p>• Media: LiveKit Cloud.</p>
        </CardContent>
      </Card>
    </div>
  );
}
