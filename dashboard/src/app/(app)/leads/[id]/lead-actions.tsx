"use client";

import * as React from "react";
import { Ban, MoreHorizontal, PhoneCall, Trash2 } from "lucide-react";
import { toast } from "sonner";

import type { Lead, LeadStatus } from "@/lib/types";
import { LEAD_STATUS } from "@/lib/constants";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch, Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/primitives";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export function LeadActions({ lead, canWrite }: { lead: Lead; canWrite: boolean }) {
  const [status, setStatus] = React.useState<LeadStatus>(lead.status);
  const [dnc, setDnc] = React.useState(lead.do_not_call);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Tooltip>
        <TooltipTrigger asChild>
          <span>
            <Button size="sm" variant="outline" disabled>
              <PhoneCall /> Call lead
            </Button>
          </span>
        </TooltipTrigger>
        <TooltipContent>
          Calling a single lead needs a manual campaign or a test call from the agent editor.
        </TooltipContent>
      </Tooltip>

      {canWrite ? (
        <Select
          value={status}
          onValueChange={(value) => {
            setStatus(value as LeadStatus);
            toast.success(`Status changed to ${LEAD_STATUS[value as LeadStatus].label}.`);
          }}
        >
          <SelectTrigger className="h-9 w-[150px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(LEAD_STATUS) as LeadStatus[]).map((key) => (
              <SelectItem key={key} value={key}>
                {LEAD_STATUS[key].label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <Badge tone={LEAD_STATUS[status].tone}>{LEAD_STATUS[status].label}</Badge>
      )}

      {canWrite ? (
        <label className="flex h-9 items-center gap-2 rounded-md border border-border bg-card px-2.5">
          <Ban className={`size-3.5 ${dnc ? "text-danger" : "text-muted-foreground"}`} />
          <span className="text-[11.5px] text-muted-foreground">Do not call</span>
          <Switch
            checked={dnc}
            onCheckedChange={(value) => {
              setDnc(value);
              toast.success(value ? "Lead marked do not call." : "Do-not-call flag removed.");
            }}
          />
        </label>
      ) : null}

      {canWrite ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="More actions">
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => toast.success("Assigned to you")}>Assign to me</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => toast.success("Added to campaign queue")}>Add to campaign</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => toast.success("Note saved")}>Add note</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => toast.success("Lead deleted")}>
              <Trash2 /> Delete lead
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </div>
  );
}
