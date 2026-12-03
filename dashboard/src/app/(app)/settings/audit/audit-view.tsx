"use client";

import * as React from "react";
import { Download, Search } from "lucide-react";

import type { AuditEntry } from "@/lib/types";
import { formatDateTime } from "@/lib/format";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { TableSearch } from "@/components/app/data-table";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export function AuditView({ entries }: { entries: AuditEntry[] }) {
  const [query, setQuery] = React.useState("");
  const [actorType, setActorType] = React.useState("all");

  const filtered = entries.filter((entry) => {
    const q = query.trim().toLowerCase();
    if (q && !`${entry.action} ${entry.actor_name} ${entry.entity_type}`.toLowerCase().includes(q)) return false;
    if (actorType !== "all" && entry.actor_type !== actorType) return false;
    return true;
  });

  return (
    <Card>
      <CardContent className="pt-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <TableSearch
            value={query}
            onChange={setQuery}
            placeholder="Search action, person or entity…"
            className="w-full sm:w-[280px]"
          />
          <select
            value={actorType}
            onChange={(event) => setActorType(event.target.value)}
            className="h-8 rounded-md border border-border bg-card px-2 text-[12px] outline-none"
            aria-label="Filter by actor"
          >
            <option value="all">All actors</option>
            <option value="user">People</option>
            <option value="api_key">API keys</option>
            <option value="system">System</option>
          </select>
          <Button variant="outline" size="sm" className="ml-auto">
            <Download /> Export
          </Button>
        </div>

        <div className="overflow-hidden rounded-md border border-border">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-3">Time</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Who</TableHead>
                <TableHead>Entity</TableHead>
                <TableHead>IP</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((entry) => (
                <TableRow key={entry.id}>
                  <TableCell className="pl-3 whitespace-nowrap">
                    <p className="tabular text-[11.5px]">{formatDateTime(entry.created_at)}</p>
                  </TableCell>
                  <TableCell>
                    <code className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-[10.5px]">{entry.action}</code>
                  </TableCell>
                  <TableCell>
                    <p className="text-[11.5px] font-medium">{entry.actor_name ?? "—"}</p>
                    <Badge tone="muted" size="sm">
                      {entry.actor_type}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-[11px] text-muted-foreground">
                    {entry.entity_type ?? "—"}
                    {entry.entity_id ? <span className="ml-1 font-mono text-[10px] opacity-70">{entry.entity_id}</span> : null}
                  </TableCell>
                  <TableCell className="font-mono text-[10.5px] text-muted-foreground">{entry.ip ?? "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {filtered.length === 0 ? (
            <p className="px-3 py-8 text-center text-[12px] text-muted-foreground">
              <Search className="mr-1 inline size-3" /> No audit entries match.
            </p>
          ) : null}
        </div>
        <p className="mt-2 text-[10.5px] text-subtle-foreground">
          Append-only. Recording access, exports, deletions and role changes are always logged.
        </p>
      </CardContent>
    </Card>
  );
}
