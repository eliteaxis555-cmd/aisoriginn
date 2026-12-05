import type { Metadata } from "next";
import { CheckCircle2, Phone, Plus, ShieldAlert } from "lucide-react";

import { listAgents, listPhoneNumbers, getSessionContext } from "@/lib/data";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatPhone } from "@/lib/format";
import { AddNumberDialog } from "./add-number-dialog";
import { InboundAgentSelect } from "./inbound-agent-select";
import { livekitSipEndpoint } from "@/lib/livekit-sip";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export const metadata: Metadata = { title: "Phone numbers" };

export default async function NumbersSettingsPage() {
  const [numbers, agents, session] = await Promise.all([
    listPhoneNumbers(),
    listAgents(),
    getSessionContext(),
  ]);
  const canManage = ["owner", "admin"].includes(session.user.role);
  const sipEndpoint = livekitSipEndpoint();

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <div>
            <p className="text-[13.5px] font-semibold">Phone numbers</p>
            <p className="text-[11.5px] text-muted-foreground">
              Caller IDs must be registered before they can be used in outbound campaigns.
            </p>
          </div>
          {canManage ? <AddNumberDialog agents={agents.map((agent) => ({ id: agent.id, name: agent.name }))} /> : null}
        </CardHeader>
        <CardContent className="px-0 pb-1">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-5">Number</TableHead>
                <TableHead>Provider</TableHead>
                <TableHead>Direction</TableHead>
                <TableHead>Caller ID</TableHead>
                <TableHead>Inbound agent</TableHead>
                <TableHead>Routing</TableHead>
                <TableHead className="pr-5 text-right">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {numbers.map((number) => (
                <TableRow key={number.id}>
                  <TableCell className="pl-5">
                    <div className="flex items-center gap-2">
                      <span className="grid size-7 place-items-center rounded-md bg-surface-muted text-muted-foreground">
                        <Phone className="size-3.5" />
                      </span>
                      <div>
                        <p className="tabular text-[12.5px] font-medium">{formatPhone(number.e164)}</p>
                        <p className="text-[10.5px] text-muted-foreground">{number.label}</p>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="text-[11.5px] capitalize">{number.provider}</TableCell>
                  <TableCell>
                    <Badge tone={number.direction === "inbound" ? "info" : "neutral"} size="sm" className="capitalize">
                      {number.direction}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    {number.caller_id_registered ? (
                      <span className="flex items-center gap-1 text-[11px] text-success-foreground">
                        <CheckCircle2 className="size-3" /> Registered
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 text-[11px] text-warning-foreground">
                        <ShieldAlert className="size-3" /> Pending
                      </span>
                    )}
                  </TableCell>
                  <TableCell>
                    <InboundAgentSelect
                      numberId={number.id}
                      value={number.inbound_agent_id}
                      agents={agents.map((agent) => ({ id: agent.id, name: agent.name }))}
                      disabled={!canManage || number.direction === "outbound"}
                    />
                  </TableCell>
                  <TableCell>
                    {number.direction === "outbound" ? (
                      <span className="text-[11px] text-subtle-foreground">Outbound only</span>
                    ) : number.sip_trunk_ref ? (
                      <span className="flex items-center gap-1 text-[11px] text-success-foreground">
                        <CheckCircle2 className="size-3" /> Connected
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 text-[11px] text-warning-foreground">
                        <ShieldAlert className="size-3" /> Not connected
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="pr-5 text-right">
                    <Badge tone={number.status === "active" ? "success" : "muted"} size="sm">
                      {number.status}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <p className="text-[13.5px] font-semibold">Before dialing</p>
        </CardHeader>
        <CardContent className="space-y-2 text-[11.5px] text-muted-foreground">
          <p>• Numbers are attached to a SIP trunk and shown as caller ID on every outbound call.</p>
          <p>• Unregistered numbers are blocked in the campaign wizard so you cannot launch by mistake.</p>
          <p>• Inbound numbers route to one agent each and are available 24/7 unless a window is set.</p>
          <p>• Keep per-number usage below provider limits; the engine queues calls when concurrency is reached.</p>
          {sipEndpoint ? (
            <div className="mt-3 rounded-md border border-border bg-surface-muted/40 px-3 py-2.5">
              <p className="text-[11px] font-medium text-foreground">Inbound setup</p>
              <p className="mt-1">
                In your SIP provider, point the number&apos;s inbound trunk to:
              </p>
              <p className="mt-1 font-mono text-[11px] text-foreground">{sipEndpoint}</p>
              <p className="mt-1">
                Then choose the agent in the <span className="font-medium text-foreground">Inbound agent</span> column.
                We create the LiveKit inbound trunk and dispatch rule for you.
              </p>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
