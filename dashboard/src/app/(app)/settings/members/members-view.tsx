"use client";

import * as React from "react";
import { MoreHorizontal, Plus, ShieldCheck, UserMinus } from "lucide-react";
import { toast } from "sonner";

import type { Member, OrgRole } from "@/lib/types";
import { ROLE_LABEL } from "@/lib/constants";
import { cn, initials } from "@/lib/utils";
import { relativeTime } from "@/lib/format";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Avatar,
  AvatarFallback,
  Separator,
} from "@/components/ui/primitives";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export function MembersView({
  members,
  currentUserId,
  canManage,
}: {
  members: Member[];
  currentUserId: string;
  canManage: boolean;
}) {
  const [list, setList] = React.useState(members);
  const [inviteOpen, setInviteOpen] = React.useState(false);
  const [email, setEmail] = React.useState("");
  const [role, setRole] = React.useState<OrgRole>("agent");

  const updateRole = (userId: string, next: OrgRole) => {
    setList((prev) => prev.map((member) => (member.user_id === userId ? { ...member, role: next } : member)));
    toast.success(`Role changed to ${ROLE_LABEL[next]}.`);
  };

  return (
    <>
      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <div>
            <p className="text-[13.5px] font-semibold">Members</p>
            <p className="text-[11.5px] text-muted-foreground">
              {list.filter((member) => member.status === "active").length} active · {list.length} total
            </p>
          </div>
          {canManage ? (
            <Button size="sm" onClick={() => setInviteOpen(true)}>
              <Plus /> Invite member
            </Button>
          ) : null}
        </CardHeader>
        <CardContent className="px-0 pb-1">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-5">Person</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Last active</TableHead>
                <TableHead className="pr-5 text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.map((member) => {
                const isYou = member.user_id === currentUserId;
                return (
                  <TableRow key={member.user_id}>
                    <TableCell className="pl-5">
                      <div className="flex items-center gap-2.5">
                        <Avatar className="size-8">
                          <AvatarFallback>{initials(member.full_name)}</AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <p className="flex items-center gap-1.5 truncate text-[12.5px] font-medium">
                            {member.full_name ?? "Unnamed"}
                            {isYou ? (
                              <Badge tone="neutral" size="sm">
                                you
                              </Badge>
                            ) : null}
                          </p>
                          <p className="truncate text-[11px] text-muted-foreground">{member.email}</p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      {canManage && !isYou ? (
                        <select
                          value={member.role}
                          onChange={(event) => updateRole(member.user_id, event.target.value as OrgRole)}
                          className="h-7 rounded-md border border-border bg-card px-1.5 text-[11.5px] outline-none"
                          aria-label={`Role for ${member.full_name}`}
                        >
                          {(["owner", "admin", "agent", "viewer"] as OrgRole[]).map((item) => (
                            <option key={item} value={item}>
                              {ROLE_LABEL[item]}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <Badge tone={member.role === "owner" ? "primary" : "neutral"} size="sm">
                          {ROLE_LABEL[member.role]}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge tone={member.status === "active" ? "success" : "muted"} size="sm">
                        {member.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-[11px] text-muted-foreground">
                      {member.last_active_at ? relativeTime(member.last_active_at) : "Never"}
                    </TableCell>
                    <TableCell className="pr-5 text-right">
                      {canManage && !isYou ? (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon-sm" aria-label="Member actions">
                              <MoreHorizontal className="size-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuLabel>{member.full_name}</DropdownMenuLabel>
                            <DropdownMenuItem onSelect={() => toast.success("Invite resent")}>
                              <ShieldCheck /> Resend invite
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem variant="destructive" onSelect={() => toast.success("Member disabled")}>
                              <UserMinus /> Disable access
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      ) : null}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card className="mt-4">
        <CardHeader>
          <p className="text-[13.5px] font-semibold">Role permissions</p>
        </CardHeader>
        <CardContent className="space-y-2">
          {[
            { role: "Owner", body: "Everything, including billing, members and deleting data." },
            { role: "Admin", body: "Campaigns, leads, agent settings, knowledge and integrations." },
            { role: "Agent", body: "See leads and calls, manage own appointments, add notes." },
            { role: "Viewer", body: "Read-only dashboards and reports. Phone numbers masked." },
          ].map((item) => (
            <div key={item.role} className="flex gap-3 rounded-md border border-border px-3 py-2">
              <span className="w-16 shrink-0 text-[11.5px] font-semibold">{item.role}</span>
              <span className="text-[11.5px] text-muted-foreground">{item.body}</span>
            </div>
          ))}
        </CardContent>
      </Card>

      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Invite a teammate</DialogTitle>
            <DialogDescription>
              They receive a single-use link that expires in 7 days. The link only works for this email.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="invite-email">Email</Label>
              <Input
                id="invite-email"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="teammate@company.in"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="invite-role">Role</Label>
              <select
                id="invite-role"
                value={role}
                onChange={(event) => setRole(event.target.value as OrgRole)}
                className="h-9 w-full rounded-md border border-input bg-card px-2 text-sm outline-none"
              >
                <option value="admin">Admin</option>
                <option value="agent">Agent</option>
                <option value="viewer">Viewer</option>
              </select>
            </div>
            <Separator />
            <p className="text-[11px] text-muted-foreground">
              Only owners can invite another owner. Admins can invite admins, agents and viewers.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setInviteOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!email.includes("@")}
              onClick={() => {
                toast.success(`Invite sent to ${email}`);
                setInviteOpen(false);
                setEmail("");
              }}
            >
              Send invite
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
