"use client";

import * as React from "react";
import { Save, Upload } from "lucide-react";
import { toast } from "sonner";

import type { Organization } from "@/lib/types";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label, FieldHint } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";

export function OrganizationForm({ org, canWrite }: { org: Organization; canWrite: boolean }) {
  const [form, setForm] = React.useState({
    name: org.name,
    slug: org.slug,
    timezone: org.timezone,
    locale: org.locale,
    plan: org.plan,
  });

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <p className="text-[13.5px] font-semibold">Organization profile</p>
          <p className="text-[11.5px] text-muted-foreground">Shown across the console and on invoices.</p>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center gap-3">
            <div className="grid size-14 place-items-center rounded-xl bg-primary-soft text-[16px] font-semibold text-primary-soft-foreground">
              {org.name
                .split(" ")
                .slice(0, 2)
                .map((word) => word[0])
                .join("")}
            </div>
            <div>
              <Button variant="outline" size="sm" disabled={!canWrite}>
                <Upload /> Change logo
              </Button>
              <p className="mt-1 text-[10.5px] text-muted-foreground">PNG or JPG, square, at least 256px</p>
            </div>
            <Badge tone="primary" size="sm" className="ml-auto capitalize">
              {form.plan} plan
            </Badge>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="org-name">Organization name</Label>
              <Input
                id="org-name"
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                disabled={!canWrite}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="org-slug">URL slug</Label>
              <Input
                id="org-slug"
                value={form.slug}
                onChange={(event) => setForm({ ...form, slug: event.target.value })}
                disabled={!canWrite}
                className="font-mono text-[12px]"
              />
              <FieldHint>Used in links. Must be unique.</FieldHint>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="org-tz">Time zone</Label>
              <select
                id="org-tz"
                value={form.timezone}
                onChange={(event) => setForm({ ...form, timezone: event.target.value })}
                disabled={!canWrite}
                className="h-9 w-full rounded-md border border-input bg-card px-2 text-sm outline-none"
              >
                <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
                <option value="Asia/Dubai">Asia/Dubai (GST)</option>
                <option value="Asia/Singapore">Asia/Singapore (SGT)</option>
                <option value="UTC">UTC</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="org-locale">Default locale</Label>
              <select
                id="org-locale"
                value={form.locale}
                onChange={(event) => setForm({ ...form, locale: event.target.value })}
                disabled={!canWrite}
                className="h-9 w-full rounded-md border border-input bg-card px-2 text-sm outline-none"
              >
                <option value="en">English</option>
                <option value="te">Telugu</option>
              </select>
            </div>
          </div>

          {canWrite ? (
            <div className="flex justify-end">
              <Button onClick={() => toast.success("Organization updated.")}>
                <Save /> Save changes
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <p className="text-[13.5px] font-semibold">Defaults for new campaigns</p>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="default-window">Calling window</Label>
            <Input id="default-window" defaultValue="10:00–19:00" disabled={!canWrite} className="tabular" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="default-concurrency">Concurrency</Label>
            <Input id="default-concurrency" defaultValue="5" disabled={!canWrite} className="tabular" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="default-attempts">Max attempts</Label>
            <Input id="default-attempts" defaultValue="3" disabled={!canWrite} className="tabular" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="default-cap">Daily cost cap (₹)</Label>
            <Input id="default-cap" defaultValue="15000" disabled={!canWrite} className="tabular" />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
