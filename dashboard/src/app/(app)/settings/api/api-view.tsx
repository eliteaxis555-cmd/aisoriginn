"use client";

import * as React from "react";
import { Copy, KeyRound, Plus, RefreshCw, Trash2, Webhook } from "lucide-react";
import { toast } from "sonner";

import type { ApiKey } from "@/lib/types";
import { formatDateTime, relativeTime } from "@/lib/format";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/primitives";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const SCOPES = [
  "leads:read",
  "leads:write",
  "calls:read",
  "calls:write",
  "campaigns:read",
  "campaigns:write",
  "reports:read",
];

const OUTGOING = [
  { id: "wh_1", url: "https://hooks.zapier.com/hooks/catch/8842/call-ended", events: ["call.ended", "appointment.booked"], active: true },
];

const DELIVERIES = [
  { id: "d1", event: "call.ended", status: 200, attempts: 1, at: new Date(Date.now() - 2 * 60_000).toISOString() },
  { id: "d2", event: "appointment.booked", status: 200, attempts: 1, at: new Date(Date.now() - 9 * 60_000).toISOString() },
  { id: "d3", event: "call.ended", status: 500, attempts: 3, at: new Date(Date.now() - 34 * 60_000).toISOString() },
];

export function ApiView({
  keys,
  canManage,
}: {
  keys: ApiKey[];
  canManage: boolean;
}) {
  const [keyList, setKeyList] = React.useState(keys);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [name, setName] = React.useState("");
  const [scopes, setScopes] = React.useState<string[]>(["leads:write"]);
  const [revealed, setRevealed] = React.useState<string | null>(null);

  const masked = "vna_live_" + "•".repeat(24);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <div>
            <p className="text-[13.5px] font-semibold">API keys</p>
            <p className="text-[11.5px] text-muted-foreground">
              Keys are shown once when created and stored as a hash. Revoke any key you no longer trust.
            </p>
          </div>
          {canManage ? (
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus /> Create key
            </Button>
          ) : null}
        </CardHeader>
        <CardContent className="px-0 pb-1">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-5">Name</TableHead>
                <TableHead>Key</TableHead>
                <TableHead>Scopes</TableHead>
                <TableHead>Last used</TableHead>
                <TableHead className="pr-5 text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {keyList.map((apiKey) => (
                <TableRow key={apiKey.id}>
                  <TableCell className="pl-5">
                    <p className="flex items-center gap-1.5 text-[12.5px] font-medium">
                      <KeyRound className="size-3.5 text-muted-foreground" />
                      {apiKey.name}
                    </p>
                    <p className="text-[10.5px] text-muted-foreground">Created {formatDateTime(apiKey.created_at)}</p>
                  </TableCell>
                  <TableCell>
                    <code className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-[10.5px]">
                      {apiKey.prefix}••••••••
                    </code>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {apiKey.scopes.map((scope) => (
                        <Badge key={scope} tone="neutral" size="sm">
                          {scope}
                        </Badge>
                      ))}
                    </div>
                  </TableCell>
                  <TableCell className="text-[11px] text-muted-foreground">
                    {apiKey.last_used_at ? relativeTime(apiKey.last_used_at) : "Never"}
                  </TableCell>
                  <TableCell className="pr-5 text-right">
                    <Button
                      variant="ghost"
                      size="xs"
                      disabled={!canManage}
                      onClick={() => {
                        setKeyList((prev) => prev.filter((item) => item.id !== apiKey.id));
                        toast.success("Key revoked.");
                      }}
                    >
                      <Trash2 /> Revoke
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <div>
            <p className="text-[13.5px] font-semibold">Outgoing webhooks</p>
            <p className="text-[11.5px] text-muted-foreground">
              We POST signed JSON to these endpoints with retries and a delivery log.
            </p>
          </div>
          <Button variant="outline" size="sm" disabled={!canManage}>
            <Plus /> Add endpoint
          </Button>
        </CardHeader>
        <CardContent className="space-y-2">
          {OUTGOING.map((endpoint) => (
            <div key={endpoint.id} className="flex flex-wrap items-center gap-2 rounded-md border border-border p-2.5">
              <Webhook className="size-3.5 shrink-0 text-muted-foreground" />
              <code className="truncate font-mono text-[11px]">{endpoint.url}</code>
              <div className="flex flex-wrap gap-1">
                {endpoint.events.map((event) => (
                  <Badge key={event} tone="info" size="sm">
                    {event}
                  </Badge>
                ))}
              </div>
              <div className="ml-auto flex items-center gap-2">
                <Switch checked={endpoint.active} aria-label="Endpoint active" />
                <Button variant="ghost" size="xs">
                  <RefreshCw /> Test
                </Button>
              </div>
            </div>
          ))}

          <div className="mt-2 rounded-md border border-border">
            <div className="border-b border-border px-3 py-2 text-[11.5px] font-medium">Recent deliveries</div>
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-3">Event</TableHead>
                  <TableHead className="text-right">Status</TableHead>
                  <TableHead className="text-right">Attempts</TableHead>
                  <TableHead className="pr-3 text-right">When</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {DELIVERIES.map((delivery) => (
                  <TableRow key={delivery.id}>
                    <TableCell className="pl-3 font-mono text-[11px]">{delivery.event}</TableCell>
                    <TableCell className="text-right">
                      <Badge tone={delivery.status < 300 ? "success" : "danger"} size="sm">
                        {delivery.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="tabular text-right text-[11px]">{delivery.attempts}</TableCell>
                    <TableCell className="pr-3 text-right text-[10.5px] text-muted-foreground">
                      {relativeTime(delivery.at)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <p className="text-[13.5px] font-semibold">Agent-facing endpoints</p>
        </CardHeader>
        <CardContent className="space-y-1.5 font-mono text-[11px] text-muted-foreground">
          {[
            "GET  /v1/agent/config",
            "GET  /v1/agent/lead-context",
            "POST /v1/agent/knowledge/search",
            "POST /v1/agent/availability",
            "POST /v1/agent/appointments/book",
            "POST /v1/agent/events",
          ].map((endpoint) => (
            <p key={endpoint} className="rounded bg-surface-muted/60 px-2 py-1">
              {endpoint}
            </p>
          ))}
          <p className="pt-1 font-sans text-[10.5px]">
            Authenticated with a per-agent secret and HMAC signature. Idempotency keys are required on writes.
          </p>
        </CardContent>
      </Card>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create an API key</DialogTitle>
            <DialogDescription>
              The key is shown once. Store it in your server environment, never in the browser.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="key-name">Name</Label>
              <Input
                id="key-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Website lead form"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Scopes</Label>
              <div className="flex flex-wrap gap-1.5">
                {SCOPES.map((scope) => {
                  const active = scopes.includes(scope);
                  return (
                    <button
                      key={scope}
                      onClick={() =>
                        setScopes((prev) => (active ? prev.filter((item) => item !== scope) : [...prev, scope]))
                      }
                      className={`rounded-full border px-2 py-0.5 text-[10.5px] font-medium ${
                        active
                          ? "border-primary/30 bg-primary-soft text-primary-soft-foreground"
                          : "border-border bg-card text-muted-foreground"
                      }`}
                    >
                      {scope}
                    </button>
                  );
                })}
              </div>
            </div>
            {revealed ? (
              <div className="rounded-md border border-success/30 bg-success-soft p-2.5">
                <p className="text-[10.5px] font-medium text-success-foreground">Copy this key now</p>
                <div className="mt-1 flex items-center gap-2">
                  <code className="min-w-0 flex-1 truncate rounded bg-card px-2 py-1 font-mono text-[11px]">
                    {revealed}
                  </code>
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      void navigator.clipboard?.writeText(revealed);
                      toast.success("Copied");
                    }}
                  >
                    <Copy /> Copy
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
          <DialogFooter>
            {revealed ? (
              <Button
                onClick={() => {
                  setCreateOpen(false);
                  setRevealed(null);
                  setName("");
                }}
              >
                Done
              </Button>
            ) : (
              <>
                <Button variant="outline" onClick={() => setCreateOpen(false)}>
                  Cancel
                </Button>
                <Button
                  disabled={!name.trim() || scopes.length === 0}
                  onClick={() => {
                    const key = `vna_live_${Math.random().toString(36).slice(2, 10)}${Math.random().toString(36).slice(2, 10)}`;
                    setRevealed(key);
                    setKeyList((prev) => [
                      {
                        id: String(Date.now()),
                        org_id: "demo",
                        name,
                        prefix: key.slice(0, 14),
                        scopes,
                        last_used_at: null,
                        created_at: new Date().toISOString(),
                        revoked_at: null,
                      },
                      ...prev,
                    ]);
                  }}
                >
                  Create key
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <p className="text-[10.5px] text-subtle-foreground">
        Example key format: <span className="font-mono">{masked}</span>. Rotate keys if they appear in logs.
      </p>
    </div>
  );
}
