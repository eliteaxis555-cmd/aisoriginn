"use client";

import * as React from "react";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown, Search } from "lucide-react";

import { cn } from "@/lib/utils";
import { Checkbox } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export interface Column<T> {
  key: string;
  header: React.ReactNode;
  cell: (row: T) => React.ReactNode;
  sortValue?: (row: T) => string | number;
  className?: string;
  headerClassName?: string;
  align?: "left" | "right";
}

interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[];
  getRowId: (row: T) => string;
  onRowClick?: (row: T) => void;
  selectable?: boolean;
  bulkActions?: (selected: T[], clear: () => void) => React.ReactNode;
  emptyState?: React.ReactNode;
  pageSize?: number;
  initialSort?: { key: string; direction: "asc" | "desc" };
  className?: string;
  footerNote?: React.ReactNode;
}

export function DataTable<T>({
  columns,
  rows,
  getRowId,
  onRowClick,
  selectable = false,
  bulkActions,
  emptyState,
  pageSize = 20,
  initialSort,
  className,
  footerNote,
}: DataTableProps<T>) {
  const [sort, setSort] = React.useState<{ key: string; direction: "asc" | "desc" } | null>(
    initialSort ?? null,
  );
  const [page, setPage] = React.useState(0);
  const [selected, setSelected] = React.useState<Set<string>>(new Set());

  React.useEffect(() => {
    setPage(0);
    setSelected(new Set());
  }, [rows.length]);

  const sorted = React.useMemo(() => {
    if (!sort) return rows;
    const column = columns.find((item) => item.key === sort.key);
    if (!column?.sortValue) return rows;
    const copy = [...rows];
    copy.sort((a, b) => {
      const left = column.sortValue!(a);
      const right = column.sortValue!(b);
      if (left === right) return 0;
      const result = left > right ? 1 : -1;
      return sort.direction === "asc" ? result : -result;
    });
    return copy;
  }, [rows, sort, columns]);

  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize));
  const current = Math.min(page, pageCount - 1);
  const visible = sorted.slice(current * pageSize, current * pageSize + pageSize);

  const toggleSort = (key: string) => {
    setSort((value) => {
      if (!value || value.key !== key) return { key, direction: "asc" };
      if (value.direction === "asc") return { key, direction: "desc" };
      return null;
    });
  };

  const allVisibleSelected =
    visible.length > 0 && visible.every((row) => selected.has(getRowId(row)));

  const toggleAll = () => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) visible.forEach((row) => next.delete(getRowId(row)));
      else visible.forEach((row) => next.add(getRowId(row)));
      return next;
    });
  };

  const selectedRows = rows.filter((row) => selected.has(getRowId(row)));

  if (rows.length === 0) {
    return <div className={cn("rounded-lg border border-border bg-card", className)}>{emptyState}</div>;
  }

  return (
    <div className={cn("overflow-hidden rounded-lg border border-border bg-card", className)}>
      {selectable && selectedRows.length > 0 && bulkActions ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-primary/20 bg-primary-soft/60 px-3 py-2">
          <span className="text-[12px] font-medium text-primary-soft-foreground">
            {selectedRows.length} selected
          </span>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {bulkActions(selectedRows, () => setSelected(new Set()))}
          </div>
        </div>
      ) : null}

      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            {selectable ? (
              <TableHead className="w-9 pl-3">
                <Checkbox
                  checked={allVisibleSelected}
                  onCheckedChange={toggleAll}
                  aria-label="Select all rows on this page"
                />
              </TableHead>
            ) : null}
            {columns.map((column) => (
              <TableHead
                key={column.key}
                className={cn(
                  column.align === "right" && "text-right",
                  column.headerClassName,
                )}
              >
                {column.sortValue ? (
                  <button
                    onClick={() => toggleSort(column.key)}
                    className={cn(
                      "inline-flex items-center gap-1 transition-colors hover:text-foreground",
                      column.align === "right" && "flex-row-reverse",
                    )}
                  >
                    {column.header}
                    {sort?.key === column.key ? (
                      sort.direction === "asc" ? (
                        <ArrowUp className="size-3" />
                      ) : (
                        <ArrowDown className="size-3" />
                      )
                    ) : (
                      <ChevronsUpDown className="size-3 opacity-40" />
                    )}
                  </button>
                ) : (
                  column.header
                )}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {visible.map((row) => {
            const id = getRowId(row);
            const isSelected = selected.has(id);
            return (
              <TableRow
                key={id}
                data-state={isSelected ? "selected" : undefined}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={cn(onRowClick && "cursor-pointer")}
              >
                {selectable ? (
                  <TableCell className="pl-3" onClick={(event) => event.stopPropagation()}>
                    <Checkbox
                      checked={isSelected}
                      onCheckedChange={() => {
                        setSelected((prev) => {
                          const next = new Set(prev);
                          if (next.has(id)) next.delete(id);
                          else next.add(id);
                          return next;
                        });
                      }}
                      aria-label={`Select row ${id}`}
                    />
                  </TableCell>
                ) : null}
                {columns.map((column) => (
                  <TableCell
                    key={column.key}
                    className={cn(column.align === "right" && "text-right", column.className)}
                  >
                    {column.cell(row)}
                  </TableCell>
                ))}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>

      <div className="flex flex-col gap-2 border-t border-border px-3 py-2 text-[11.5px] text-muted-foreground sm:flex-row sm:items-center">
        <span className="tabular">
          {current * pageSize + 1}–{Math.min((current + 1) * pageSize, sorted.length)} of{" "}
          {sorted.length.toLocaleString("en-IN")}
        </span>
        {footerNote ? <span className="sm:ml-2">{footerNote}</span> : null}
        <div className="ml-auto flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            disabled={current === 0}
            onClick={() => setPage((value) => Math.max(0, value - 1))}
            aria-label="Previous page"
          >
            <ChevronLeft className="size-4" />
          </Button>
          <span className="tabular px-1">
            Page {current + 1} / {pageCount}
          </span>
          <Button
            variant="ghost"
            size="icon-sm"
            disabled={current >= pageCount - 1}
            onClick={() => setPage((value) => Math.min(pageCount - 1, value + 1))}
            aria-label="Next page"
          >
            <ChevronRight className="size-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}

export function TableSearch({
  value,
  onChange,
  placeholder = "Search…",
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
}) {
  return (
    <div className={cn("relative", className)}>
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-subtle-foreground" />
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="h-8 w-full rounded-md border border-border bg-card pr-2.5 pl-8 text-[13px] outline-none transition-colors placeholder:text-subtle-foreground focus:border-ring focus:ring-2 focus:ring-ring/20"
      />
    </div>
  );
}

export function FilterChip({
  active,
  children,
  onClick,
  onRemove,
}: {
  active?: boolean;
  children: React.ReactNode;
  onClick?: () => void;
  onRemove?: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[11.5px] font-medium transition-colors",
        active
          ? "border-primary/25 bg-primary-soft text-primary-soft-foreground"
          : "border-border bg-card text-muted-foreground hover:bg-surface-muted hover:text-foreground",
      )}
    >
      {children}
      {onRemove ? <span className="text-[13px] leading-none opacity-60">×</span> : null}
    </button>
  );
}

export function Toolbar({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("mb-3 flex flex-col gap-2 sm:flex-row sm:items-center", className)}>{children}</div>
  );
}
