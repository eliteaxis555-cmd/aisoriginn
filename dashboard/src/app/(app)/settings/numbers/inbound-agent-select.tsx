"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { updateInboundAgentAction } from "./actions";

export function InboundAgentSelect({
  numberId,
  value,
  agents,
  disabled,
}: {
  numberId: string;
  value: string | null;
  agents: { id: string; name: string }[];
  disabled?: boolean;
}) {
  const router = useRouter();
  const [saving, setSaving] = React.useState(false);
  const [selected, setSelected] = React.useState(value ?? "__none");

  const change = async (next: string) => {
    const agentId = next === "__none" ? null : next;
    setSelected(next);
    setSaving(true);
    const result = await updateInboundAgentAction(numberId, agentId);
    setSaving(false);
    if (!result.ok) {
      toast.error(result.message);
      setSelected(value ?? "__none");
      return;
    }
    toast.success(result.message);
    router.refresh();
  };

  if (disabled) {
    return <span className="text-[11.5px] text-subtle-foreground">—</span>;
  }

  return (
    <Select value={selected} onValueChange={change} disabled={saving}>
      <SelectTrigger className="h-8 w-[170px] text-[11.5px]">
        <SelectValue placeholder="Not connected" />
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
  );
}
