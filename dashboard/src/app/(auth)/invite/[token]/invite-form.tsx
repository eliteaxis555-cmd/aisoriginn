"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, UserPlus } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label, FieldHint } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/primitives";
import { Alert } from "@/components/ui/alert";

export function InviteForm({ token }: { token: string }) {
  const router = useRouter();
  const [name, setName] = React.useState("");
  const [password, setPassword] = React.useState("");
  const expired = token === "expired";

  if (expired) {
    return (
      <div>
        <h1 className="text-[22px] font-semibold tracking-tight">Invite expired</h1>
        <p className="mt-1 text-[13px] text-muted-foreground">
          This invitation is no longer valid. Ask an owner or admin to send a new one from Settings → Members.
        </p>
        <Alert tone="warning" className="mt-4">
          Invitations expire after 7 days and can only be used once.
        </Alert>
        <Button className="mt-4 w-full" onClick={() => router.push("/login")}>
          Back to sign in
        </Button>
      </div>
    );
  }

  return (
    <div>
      <h1 className="text-[22px] font-semibold tracking-tight">You&apos;re invited</h1>
      <p className="mt-1 text-[13px] text-muted-foreground">Set up your account to join the workspace.</p>

      <div className="mt-4 flex items-center gap-3 rounded-lg border border-border bg-card p-3">
        <Avatar className="size-9 rounded-md">
          <AvatarFallback className="rounded-md">SV</AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-medium">Sri Vaastu Realty</p>
          <p className="text-[11px] text-muted-foreground">Teammate invitation</p>
        </div>
        <Badge tone="primary">Agent</Badge>
      </div>

      <form
        className="mt-4 space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          toast.success("Welcome! Your account is ready.");
          router.push("/overview");
        }}
      >
        <div className="space-y-1.5">
          <Label htmlFor="invite-name">Your name</Label>
          <Input
            id="invite-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Kiran Reddy"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="invite-password">Password</Label>
          <Input
            id="invite-password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
          <FieldHint>At least 10 characters.</FieldHint>
        </div>
        <Button type="submit" className="w-full" disabled={!name.trim() || password.length < 10}>
          <UserPlus /> Join workspace
        </Button>
      </form>

      <ul className="mt-4 space-y-1 text-[11px] text-muted-foreground">
        {["The invite is tied to this email address", "You can leave the organization later", "Your role controls what you can change"].map((item) => (
          <li key={item} className="flex items-center gap-1.5">
            <Check className="size-3 text-success" /> {item}
          </li>
        ))}
      </ul>
    </div>
  );
}
