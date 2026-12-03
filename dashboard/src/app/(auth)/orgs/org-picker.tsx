"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Building2, Plus } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/primitives";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const ORGS = [
  { id: "org_sri_vaastu", name: "Sri Vaastu Realty", role: "Owner", plan: "growth", members: 5 },
  { id: "org_urban", name: "Urban Nest Ventures", role: "Admin", plan: "trial", members: 3 },
];

export function OrgPicker() {
  const router = useRouter();
  const [createOpen, setCreateOpen] = React.useState(false);
  const [name, setName] = React.useState("");

  return (
    <div>
      <h1 className="text-[22px] font-semibold tracking-tight">Choose an organization</h1>
      <p className="mt-1 text-[13px] text-muted-foreground">
        You belong to more than one workspace. Everything is scoped to the organization you pick.
      </p>

      <div className="mt-5 space-y-2">
        {ORGS.map((org) => (
          <button
            key={org.id}
            onClick={() => {
              toast.success(`Switched to ${org.name}`);
              router.push("/overview");
            }}
            className="flex w-full items-center gap-3 rounded-lg border border-border bg-card p-3 text-left transition-colors hover:border-primary/40 hover:bg-primary-soft/30"
          >
            <Avatar className="size-9 rounded-md">
              <AvatarFallback className="rounded-md">
                {org.name
                  .split(" ")
                  .slice(0, 2)
                  .map((word) => word[0])
                  .join("")}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-medium">{org.name}</p>
              <p className="text-[11px] text-muted-foreground">
                {org.members} members · {org.role}
              </p>
            </div>
            <Badge tone={org.plan === "growth" ? "primary" : "neutral"} size="sm">
              {org.plan}
            </Badge>
            <ArrowRight className="size-4 text-muted-foreground" />
          </button>
        ))}

        <button
          onClick={() => setCreateOpen(true)}
          className="flex w-full items-center gap-3 rounded-lg border border-dashed border-border p-3 text-left transition-colors hover:border-primary/40 hover:bg-primary-soft/20"
        >
          <div className="grid size-9 place-items-center rounded-md bg-surface-muted text-muted-foreground">
            <Plus className="size-4" />
          </div>
          <div>
            <p className="text-[13px] font-medium">Create an organization</p>
            <p className="text-[11px] text-muted-foreground">Separate leads, agents, numbers and billing.</p>
          </div>
        </button>
      </div>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New organization</DialogTitle>
            <DialogDescription>
              Each organization has its own leads, campaigns, agents and calendar connections.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="org-name">Organization name</Label>
            <Input
              id="org-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. Urban Nest Ventures"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!name.trim()}
              onClick={() => {
                toast.success(`${name} created on the trial plan.`);
                setCreateOpen(false);
                router.push("/overview");
              }}
            >
              <Building2 /> Create
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <p className="mt-6 text-[11px] text-muted-foreground">
        Platform admins never get default access to call content. Support access is time-limited and logged.
      </p>
    </div>
  );
}
