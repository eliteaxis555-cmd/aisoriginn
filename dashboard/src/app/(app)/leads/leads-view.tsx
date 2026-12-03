"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Ban,
  Download,
  MoreHorizontal,
  Plus,
  Tag,
  Trash2,
  Upload,
  UserCheck,
  Users,
} from "lucide-react";
import { toast } from "sonner";

import type { Lead, Member, Segment } from "@/lib/types";
import { createLeadAction } from "./actions";
import { LEAD_STATUS } from "@/lib/constants";
import { formatDate, formatNumber, formatPhone, relativeTime } from "@/lib/format";
import { DataTable, FilterChip, TableSearch, Toolbar, type Column } from "@/components/app/data-table";
import { StatusBadge } from "@/components/app/status-badge";
import { EmptyState } from "@/components/app/empty-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/input";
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
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const STATUS_FILTERS = [
  { value: "all", label: "All" },
  { value: "new", label: "New" },
  { value: "contacted", label: "Contacted" },
  { value: "qualified", label: "Qualified" },
  { value: "nurturing", label: "Nurturing" },
  { value: "converted", label: "Converted" },
  { value: "lost", label: "Lost" },
] as const;

const ALL_TAGS = ["hot", "site-visit", "price-sensitive", "investor", "nri", "referral"];
const CITIES = ["Vijayawada", "Hyderabad", "Guntur", "Visakhapatnam"];

function IntentScore({ score }: { score: number | null }) {
  if (score == null) return <span className="text-[11.5px] text-muted-foreground">—</span>;
  const tone = score >= 70 ? "bg-success" : score >= 45 ? "bg-warning" : "bg-danger";
  return (
    <div className="flex w-[74px] items-center gap-1.5">
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-muted">
        <div className={`h-full rounded-full ${tone}`} style={{ width: `${score}%` }} />
      </div>
      <span className="tabular text-[11px] text-muted-foreground">{score}</span>
    </div>
  );
}

export function LeadsView({
  leads,
  members,
  segments,
  canWrite,
  canSeePhone,
}: {
  leads: Lead[];
  members: Member[];
  segments: Segment[];
  canWrite: boolean;
  canSeePhone: boolean;
}) {
  const router = useRouter();
  const [query, setQuery] = React.useState("");
  const [status, setStatus] = React.useState("all");
  const [city, setCity] = React.useState("all");
  const [tag, setTag] = React.useState("all");
  const [dnc, setDnc] = React.useState("all");
  const [addOpen, setAddOpen] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [newLead, setNewLead] = React.useState({ name: "", phone: "", city: "Vijayawada", source: "manual", notes: "" });

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return leads.filter((lead) => {
      if (q && !(lead.name ?? "").toLowerCase().includes(q) && !lead.phone.includes(q)) return false;
      if (status !== "all" && lead.status !== status) return false;
      if (city !== "all" && lead.city !== city) return false;
      if (tag !== "all" && !lead.tags.includes(tag)) return false;
      if (dnc === "yes" && !lead.do_not_call) return false;
      if (dnc === "no" && lead.do_not_call) return false;
      return true;
    });
  }, [leads, query, status, city, tag, dnc]);

  const columns: Column<Lead>[] = [
    {
      key: "name",
      header: "Name",
      sortValue: (row) => row.name ?? "",
      cell: (row) => (
        <div className="min-w-[150px] max-w-[220px]">
          <Link
            href={`/leads/${row.id}`}
            className="flex items-center gap-1.5 truncate text-[13px] font-medium hover:text-primary"
            onClick={(event) => event.stopPropagation()}
          >
            {row.name ?? "Unnamed lead"}
            {row.do_not_call ? <Ban className="size-3 shrink-0 text-danger" /> : null}
          </Link>
          <p className="truncate text-[11px] text-muted-foreground">{row.city ?? "—"}</p>
        </div>
      ),
    },
    {
      key: "phone",
      header: "Phone",
      sortValue: (row) => row.phone,
      cell: (row) => (
        <span className="tabular text-[12px]">{formatPhone(row.phone, !canSeePhone)}</span>
      ),
    },
    {
      key: "status",
      header: "Status",
      sortValue: (row) => row.status,
      cell: (row) => <StatusBadge meta={LEAD_STATUS[row.status]} size="sm" />,
    },
    {
      key: "intent",
      header: "Intent",
      sortValue: (row) => row.intent_score ?? 0,
      cell: (row) => <IntentScore score={row.intent_score} />,
    },
    {
      key: "source",
      header: "Source",
      sortValue: (row) => row.source ?? "",
      cell: (row) => <span className="text-[11.5px] text-muted-foreground capitalize">{row.source ?? "—"}</span>,
    },
    {
      key: "tags",
      header: "Tags",
      cell: (row) => (
        <div className="flex max-w-[170px] flex-wrap gap-1">
          {row.tags.slice(0, 2).map((item) => (
            <Badge key={item} tone="neutral" size="sm">
              {item}
            </Badge>
          ))}
          {row.tags.length > 2 ? <span className="text-[10px] text-muted-foreground">+{row.tags.length - 2}</span> : null}
        </div>
      ),
    },
    {
      key: "owner",
      header: "Owner",
      cell: (row) => {
        const owner = members.find((member) => member.user_id === row.owner_id);
        return <span className="text-[11.5px]">{owner?.full_name ?? <span className="text-muted-foreground">Unassigned</span>}</span>;
      },
    },
    {
      key: "calls",
      header: "Calls",
      align: "right",
      sortValue: (row) => row.call_count,
      cell: (row) => <span className="tabular text-[12px]">{row.call_count}</span>,
    },
    {
      key: "lastCall",
      header: "Last call",
      sortValue: (row) => row.last_call_at ?? "",
      cell: (row) => (
        <span className="text-[11px] text-muted-foreground">{row.last_call_at ? relativeTime(row.last_call_at) : "—"}</span>
      ),
    },
    {
      key: "created",
      header: "Created",
      sortValue: (row) => row.created_at,
      cell: (row) => <span className="tabular text-[11px] text-muted-foreground">{formatDate(row.created_at)}</span>,
    },
    {
      key: "actions",
      header: "",
      cell: (row) => (
        <div onClick={(event) => event.stopPropagation()}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${row.name}`}>
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem asChild>
                <Link href={`/leads/${row.id}`}>Open</Link>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => toast.success("Lead assigned to you")}>
                <UserCheck /> Assign to me
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => toast.success("Added to campaign queue")}>Add to campaign</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => toast.success("Tag added")}>
                <Tag /> Add tag
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onSelect={() => toast.success(`${row.name} marked do not call`)}
              >
                <Ban /> Mark do not call
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onSelect={() => toast.success("Lead deleted")}>
                <Trash2 /> Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ),
    },
  ];

  return (
    <>
      <Toolbar>
        <TableSearch
          value={query}
          onChange={setQuery}
          placeholder="Search name or phone…"
          className="w-full sm:w-[250px]"
        />
        <div className="flex flex-wrap items-center gap-1.5">
          {STATUS_FILTERS.map((item) => (
            <FilterChip key={item.value} active={status === item.value} onClick={() => setStatus(item.value)}>
              {item.label}
            </FilterChip>
          ))}
        </div>
        <div className="flex items-center gap-2 sm:ml-auto">
          <select
            value={city}
            onChange={(event) => setCity(event.target.value)}
            className="h-8 rounded-md border border-border bg-card px-2 text-[12px] outline-none"
            aria-label="Filter by city"
          >
            <option value="all">All cities</option>
            {CITIES.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
          <select
            value={tag}
            onChange={(event) => setTag(event.target.value)}
            className="h-8 rounded-md border border-border bg-card px-2 text-[12px] outline-none"
            aria-label="Filter by tag"
          >
            <option value="all">All tags</option>
            {ALL_TAGS.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
          <select
            value={dnc}
            onChange={(event) => setDnc(event.target.value)}
            className="h-8 rounded-md border border-border bg-card px-2 text-[12px] outline-none"
            aria-label="Filter do not call"
          >
            <option value="all">DNC: all</option>
            <option value="yes">DNC only</option>
            <option value="no">Not DNC</option>
          </select>
          {canWrite ? (
            <Button size="sm" onClick={() => setAddOpen(true)}>
              <Plus /> Add lead
            </Button>
          ) : null}
        </div>
      </Toolbar>

      <DataTable
        columns={columns}
        rows={filtered}
        getRowId={(row) => row.id}
        selectable={canWrite}
        onRowClick={(row) => router.push(`/leads/${row.id}`)}
        initialSort={{ key: "created", direction: "desc" }}
        emptyState={
          <EmptyState
            icon={Users}
            title={leads.length === 0 ? "No leads yet" : "No leads match these filters"}
            description={
              leads.length === 0
                ? "Import a CSV, add a lead manually, or let inbound calls create leads."
                : "Try a different status, city, tag or search term."
            }
            action={
              leads.length === 0 ? (
                <Button asChild>
                  <Link href="/leads/import">
                    <Upload /> Import leads
                  </Link>
                </Button>
              ) : (
                <Button variant="outline" onClick={() => { setQuery(""); setStatus("all"); setCity("all"); setTag("all"); setDnc("all"); }}>
                  Clear filters
                </Button>
              )
            }
          />
        }
        bulkActions={(selected, clear) => (
          <>
            <Button size="sm" variant="outline" onClick={() => toast.success(`Tag added to ${selected.length} leads`)}>
              <Tag /> Add tag
            </Button>
            <Button size="sm" variant="outline" onClick={() => toast.success(`Assigned ${selected.length} leads`)}>
              <UserCheck /> Assign
            </Button>
            <Button size="sm" variant="outline" onClick={() => toast.success(`Marked ${selected.length} as do not call`)}>
              <Ban /> Do not call
            </Button>
            <Button size="sm" variant="destructive-outline" onClick={() => toast.success(`Deleted ${selected.length} leads`)}>
              <Trash2 /> Delete
            </Button>
            <Button size="sm" variant="ghost" onClick={clear}>
              Clear
            </Button>
          </>
        )}
        footerNote={<span>{segments.length} saved segments</span>}
      />

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add a lead</DialogTitle>
            <DialogDescription>
              Add one lead manually. For many leads, use the CSV import.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="lead-name">Name</Label>
              <Input
                id="lead-name"
                value={newLead.name}
                onChange={(event) => setNewLead({ ...newLead, name: event.target.value })}
                placeholder="Srinivas Rao"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lead-phone">Phone (E.164)</Label>
              <Input
                id="lead-phone"
                value={newLead.phone}
                onChange={(event) => setNewLead({ ...newLead, phone: event.target.value })}
                placeholder="+919876543210"
              />
              <p className="text-[11px] text-muted-foreground">Must include the country code, for example +91.</p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="lead-city">City</Label>
                <select
                  id="lead-city"
                  value={newLead.city}
                  onChange={(event) => setNewLead({ ...newLead, city: event.target.value })}
                  className="h-9 w-full rounded-md border border-input bg-card px-2 text-sm outline-none"
                >
                  {CITIES.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="lead-source">Source</Label>
                <select
                  id="lead-source"
                  value={newLead.source}
                  onChange={(event) => setNewLead({ ...newLead, source: event.target.value })}
                  className="h-9 w-full rounded-md border border-input bg-card px-2 text-sm outline-none"
                >
                  {["manual", "facebook", "website", "referral", "api", "inbound"].map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lead-notes">Note (optional)</Label>
              <Textarea
                id="lead-notes"
                value={newLead.notes}
                onChange={(event) => setNewLead({ ...newLead, notes: event.target.value })}
                className="min-h-[60px]"
                placeholder="Where did this lead come from?"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button
              loading={saving}
              disabled={newLead.phone.replace(/\D/g, "").length < 10}
              onClick={async () => {
                setSaving(true);
                const result = await createLeadAction(newLead);
                setSaving(false);
                if (!result.ok) {
                  toast.error(result.message);
                  return;
                }
                setAddOpen(false);
                setNewLead({ name: "", phone: "", city: "Vijayawada", source: "manual", notes: "" });
                toast.success(result.message);
                router.refresh();
              }}
            >
              <Plus /> Add lead
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <div className="sr-only">
        <button>
          <Download /> Export
        </button>
      </div>
    </>
  );
}

export { ALL_TAGS };
