"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Phone, Plus } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label, FieldHint } from "@/components/ui/label";
import { Switch } from "@/components/ui/primitives";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { createPhoneNumberAction } from "./actions";

export function AddNumberDialog({
  agents,
}: {
  agents: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [form, setForm] = React.useState({
    e164: "",
    label: "",
    provider: "vobiz",
    direction: "both" as "inbound" | "outbound" | "both",
    callerIdRegistered: true,
    inboundAgentId: "",
  });

  const submit = async () => {
    setSaving(true);
    const result = await createPhoneNumberAction(form);
    setSaving(false);
    if (!result.ok) {
      toast.error(result.message);
      return;
    }
    toast.success(result.message);
    setOpen(false);
    setForm({
      e164: "",
      label: "",
      provider: "vobiz",
      direction: "both",
      callerIdRegistered: true,
      inboundAgentId: "",
    });
    router.refresh();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">
          <Plus /> Add number
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add a phone number</DialogTitle>
          <DialogDescription>
            Register the caller ID with your telephony provider first. Outbound campaigns are blocked until the
            caller ID is registered.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="number-e164">Number</Label>
            <Input
              id="number-e164"
              value={form.e164}
              onChange={(event) => setForm({ ...form, e164: event.target.value })}
              placeholder="+918065432100"
              className="tabular"
            />
            <FieldHint>A 10-digit Indian number is converted to +91 automatically.</FieldHint>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="number-label">Label</Label>
            <Input
              id="number-label"
              value={form.label}
              onChange={(event) => setForm({ ...form, label: event.target.value })}
              placeholder="Vijayawada outbound"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Provider</Label>
              <Select value={form.provider} onValueChange={(value) => setForm({ ...form, provider: value })}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="vobiz">Vobiz</SelectItem>
                  <SelectItem value="exotel">Exotel</SelectItem>
                  <SelectItem value="plivo">Plivo</SelectItem>
                  <SelectItem value="twilio">Twilio</SelectItem>
                  <SelectItem value="other">Other</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Direction</Label>
              <Select
                value={form.direction}
                onValueChange={(value) => setForm({ ...form, direction: value as typeof form.direction })}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="both">Inbound + outbound</SelectItem>
                  <SelectItem value="outbound">Outbound only</SelectItem>
                  <SelectItem value="inbound">Inbound only</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {form.direction !== "outbound" ? (
            <div className="space-y-1.5">
              <Label>Inbound agent</Label>
              <Select
                value={form.inboundAgentId || "__none"}
                onValueChange={(value) =>
                  setForm({ ...form, inboundAgentId: value === "__none" ? "" : value })
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="Choose the agent that answers" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none">Not connected</SelectItem>
                  {agents.map((agent) => (
                    <SelectItem key={agent.id} value={agent.id}>
                      {agent.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldHint>
                Inbound calls are routed to this agent. Leave empty to add the number first and connect it later.
              </FieldHint>
            </div>
          ) : null}

          <label className="flex items-center justify-between rounded-md border border-border px-3 py-2.5">
            <span>
              <span className="block text-[12.5px] font-medium">Caller ID registered</span>
              <span className="block text-[11px] text-muted-foreground">
                Turn off if the provider has not approved it yet.
              </span>
            </span>
            <Switch
              checked={form.callerIdRegistered}
              onCheckedChange={(value) => setForm({ ...form, callerIdRegistered: value })}
            />
          </label>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button onClick={submit} loading={saving} disabled={form.e164.replace(/\D/g, "").length < 10}>
            <Phone /> Add number
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
