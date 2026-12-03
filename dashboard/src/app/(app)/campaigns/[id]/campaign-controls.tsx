"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Copy, Pause, Pencil, Play, Square } from "lucide-react";
import { toast } from "sonner";

import type { Campaign } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { setCampaignStatusAction, type CampaignAction } from "../actions";

export function CampaignControls({ campaign }: { campaign: Campaign }) {
  const router = useRouter();
  const [pending, startTransition] = React.useTransition();
  const [status, setStatus] = React.useState(campaign.status);
  const [stopOpen, setStopOpen] = React.useState(false);
  const [confirmText, setConfirmText] = React.useState("");

  const run = (action: CampaignAction) => {
    startTransition(async () => {
      const result = await setCampaignStatusAction(campaign.id, action);
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      if (result.status) setStatus(result.status as Campaign["status"]);
      toast.success(result.message);
      router.refresh();
    });
  };

  const canEdit = status === "draft" || status === "paused";
  const canStop = status === "running" || status === "paused" || status === "starting" || status === "scheduled";

  return (
    <div className="flex flex-wrap items-center gap-2">
      {status === "draft" || status === "scheduled" ? (
        <Button size="sm" loading={pending} onClick={() => run("start")}>
          <Play /> Start campaign
        </Button>
      ) : null}

      {status === "running" || status === "starting" ? (
        <Button size="sm" variant="outline" loading={pending} onClick={() => run("pause")}>
          <Pause /> Pause
        </Button>
      ) : null}

      {status === "paused" ? (
        <Button size="sm" loading={pending} onClick={() => run("resume")}>
          <Play /> Resume
        </Button>
      ) : null}

      {canEdit ? (
        <Button size="sm" variant="outline" disabled>
          <Pencil /> Edit
        </Button>
      ) : null}

      <Button size="sm" variant="outline" onClick={() => toast.info("Cloning is not available yet.")}>
        <Copy /> Clone
      </Button>

      {canStop ? (
        <>
          <Button size="sm" variant="destructive-outline" disabled={pending} onClick={() => setStopOpen(true)}>
            <Square /> Stop
          </Button>
          <Dialog open={stopOpen} onOpenChange={setStopOpen}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Stop this campaign?</DialogTitle>
                <DialogDescription>
                  Stopping ends the campaign for good. The {campaign.total_leads - campaign.dialed} leads that have not
                  been called will not be dialed, and the campaign cannot be resumed.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-2">
                <Label htmlFor="confirm-stop">
                  Type <span className="font-semibold text-foreground">{campaign.name}</span> to confirm
                </Label>
                <Input
                  id="confirm-stop"
                  value={confirmText}
                  onChange={(event) => setConfirmText(event.target.value)}
                  placeholder={campaign.name}
                  autoComplete="off"
                />
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setStopOpen(false)}>
                  Keep running
                </Button>
                <Button
                  variant="destructive"
                  loading={pending}
                  disabled={confirmText !== campaign.name}
                  onClick={() => {
                    setStopOpen(false);
                    setConfirmText("");
                    run("stop");
                  }}
                >
                  Stop campaign
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </>
      ) : null}
    </div>
  );
}
