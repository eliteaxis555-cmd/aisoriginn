"use client";

import * as React from "react";
import Link from "next/link";
import { FileText, RefreshCw, Save, Search, Sparkles } from "lucide-react";
import { toast } from "sonner";

import type { KbChunk, KbDocument, KbQuery } from "@/lib/types";
import { DOC_STATUS } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { formatDate, formatDateTime } from "@/lib/format";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch, Separator } from "@/components/ui/primitives";
import { Textarea } from "@/components/ui/input";
import { StatusBadge } from "@/components/app/status-badge";
import { Alert } from "@/components/ui/alert";
import { EmptyState } from "@/components/app/empty-state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface Gap {
  query: string;
  count: number;
  top_score: number;
}

export function DocumentDetail({
  document,
  chunks,
  queries,
  gaps,
  canWrite,
}: {
  document: KbDocument;
  chunks: KbChunk[];
  queries: KbQuery[];
  gaps: Gap[];
  canWrite: boolean;
}) {
  const [enabled, setEnabled] = React.useState(document.enabled);
  const [chunkState, setChunkState] = React.useState(chunks);
  const [editing, setEditing] = React.useState<string | null>(null);
  const [draft, setDraft] = React.useState("");
  const [question, setQuestion] = React.useState("నెలవారీ నిర్వహణ ఛార్జీలు ఎంత?");
  const [running, setRunning] = React.useState(false);
  const [results, setResults] = React.useState<Array<{ chunk: KbChunk; score: number }> | null>(null);

  const runTest = () => {
    setRunning(true);
    setResults(null);
    window.setTimeout(() => {
      setResults(chunkState.slice(0, 3).map((chunk, index) => ({ chunk, score: [0.82, 0.66, 0.41][index] ?? 0.4 })));
      setRunning(false);
    }, 700);
  };

  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <div className="min-w-0 space-y-4 xl:col-span-2">
        {document.status === "failed" ? (
          <Alert tone="danger" title="Processing failed" icon={undefined}>
            {document.status_detail ?? "The document could not be processed."}
            <div className="mt-2">
              <Button size="xs" variant="outline" onClick={() => toast.success("Retry queued")}>
                <RefreshCw /> Retry processing
              </Button>
            </div>
          </Alert>
        ) : null}

        {document.status === "processing" ? (
          <Alert tone="info" title="Processing">
            Text is being extracted and chunked. This usually takes under a minute.
          </Alert>
        ) : null}

        <Tabs defaultValue="content">
          <TabsList>
            <TabsTrigger value="content">Content</TabsTrigger>
            <TabsTrigger value="usage">Usage</TabsTrigger>
            <TabsTrigger value="versions">Versions</TabsTrigger>
          </TabsList>

          <TabsContent value="content">
            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <div>
                  <p className="text-[13px] font-semibold">{chunkState.length} chunks</p>
                  <p className="text-[11.5px] text-muted-foreground">
                    Disable a chunk to keep it stored but hidden from retrieval.
                  </p>
                </div>
                <label className="flex items-center gap-2 text-[11.5px] text-muted-foreground">
                  Enabled
                  <Switch
                    checked={enabled}
                    disabled={!canWrite}
                    onCheckedChange={(value) => {
                      setEnabled(value);
                      toast.success(value ? "Document enabled" : "Document disabled");
                    }}
                  />
                </label>
              </CardHeader>
              <CardContent className="space-y-2">
                {chunkState.length === 0 ? (
                  <EmptyState
                    icon={FileText}
                    title="No chunks yet"
                    description="Chunks appear after processing finishes."
                  />
                ) : (
                  chunkState.map((chunk) => (
                    <div
                      key={chunk.id}
                      className={cn(
                        "rounded-lg border p-3 transition-opacity",
                        chunk.enabled ? "border-border" : "border-border/60 bg-surface-muted/40 opacity-70",
                      )}
                    >
                      <div className="flex items-center gap-2">
                        <span className="tabular rounded bg-surface-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                          #{chunk.position}
                        </span>
                        {chunk.meta.heading ? (
                          <Badge tone="neutral" size="sm">
                            {chunk.meta.heading}
                          </Badge>
                        ) : null}
                        {chunk.meta.page ? (
                          <span className="text-[10px] text-muted-foreground">page {chunk.meta.page}</span>
                        ) : null}
                        <span className="tabular ml-auto text-[10px] text-subtle-foreground">
                          {chunk.token_count} tokens
                        </span>
                        <Switch
                          checked={chunk.enabled}
                          disabled={!canWrite}
                          onCheckedChange={(value) => {
                            setChunkState((prev) =>
                              prev.map((item) => (item.id === chunk.id ? { ...item, enabled: value } : item)),
                            );
                            toast.success(value ? "Chunk enabled" : "Chunk disabled");
                          }}
                          aria-label={`Enable chunk ${chunk.position}`}
                        />
                      </div>
                      {editing === chunk.id ? (
                        <div className="mt-2 space-y-1.5">
                          <Textarea
                            lang="te"
                            value={draft}
                            onChange={(event) => setDraft(event.target.value)}
                            className="min-h-[100px] font-telugu leading-[1.75]"
                          />
                          <div className="flex justify-end gap-1.5">
                            <Button size="xs" variant="ghost" onClick={() => setEditing(null)}>
                              Cancel
                            </Button>
                            <Button
                              size="xs"
                              onClick={() => {
                                setChunkState((prev) =>
                                  prev.map((item) => (item.id === chunk.id ? { ...item, content: draft } : item)),
                                );
                                setEditing(null);
                                toast.success("Chunk saved and re-embedded.");
                              }}
                            >
                              <Save /> Save
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <p lang="te" className="mt-2 font-telugu text-[12.5px] leading-[1.75]">
                            {chunk.content}
                          </p>
                          {canWrite ? (
                            <button
                              onClick={() => {
                                setEditing(chunk.id);
                                setDraft(chunk.content);
                              }}
                              className="mt-1 text-[10.5px] font-medium text-primary hover:underline"
                            >
                              Edit chunk
                            </button>
                          ) : null}
                        </>
                      )}
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="usage">
            <Card>
              <CardHeader>
                <p className="text-[13px] font-semibold">Where this document was used</p>
              </CardHeader>
              <CardContent className="space-y-2">
                <div className="flex items-center justify-between rounded-md border border-border px-3 py-2">
                  <span className="text-[12px]">Assigned agents</span>
                  <Badge tone="primary" size="sm">
                    {document.used_by_agents ?? 0}
                  </Badge>
                </div>
                {queries.length === 0 ? (
                  <EmptyState title="No retrieval yet" description="Queries that hit this document will be listed here." />
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Query</TableHead>
                        <TableHead className="text-right">Score</TableHead>
                        <TableHead className="text-right">When</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {queries.map((query) => (
                        <TableRow key={query.id}>
                          <TableCell lang="te" className="max-w-[320px] truncate font-telugu text-[12px]">
                            {query.query_text}
                          </TableCell>
                          <TableCell className="tabular text-right text-[11.5px]">
                            {query.top_score?.toFixed(2)}
                          </TableCell>
                          <TableCell className="text-right text-[10.5px] text-muted-foreground">
                            {formatDateTime(query.created_at)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="versions">
            <Card>
              <CardContent className="pt-4">
                <ol className="relative ml-1.5 border-l border-border">
                  {Array.from({ length: document.version }).map((_, index) => {
                    const version = document.version - index;
                    return (
                      <li key={version} className="mb-4 pl-4 last:mb-0">
                        <span className="absolute -left-[4.5px] mt-1 size-2 rounded-full border border-card bg-primary" />
                        <p className="text-[12.5px] font-medium">Version {version}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {index === 0 ? "Current" : `Replaced ${formatDate(document.updated_at)}`} ·{" "}
                          {document.chunk_count} chunks
                        </p>
                      </li>
                    );
                  })}
                </ol>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>

      <aside className="space-y-4">
        <Card>
          <CardHeader>
            <p className="text-[13.5px] font-semibold">Document</p>
          </CardHeader>
          <CardContent className="divide-y divide-border">
            {[
              ["Type", document.source_type],
              ["Language", document.language ?? "—"],
              ["Status", <StatusBadge key="s" meta={DOC_STATUS[document.status]} size="sm" />],
              ["Quality", document.quality ?? "—"],
              ["Chunks", String(document.chunk_count)],
              ["Version", String(document.version)],
              ["Size", document.size_bytes ? `${(document.size_bytes / 1024 / 1024).toFixed(1)} MB` : "—"],
              ["Updated", formatDate(document.updated_at)],
              ["Created by", document.created_by_name ?? "—"],
            ].map(([label, value]) => (
              <div key={String(label)} className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
                <span className="text-[11.5px] text-muted-foreground">{label}</span>
                <span className="text-right text-[11.5px] font-medium capitalize">{value}</span>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <p className="flex items-center gap-1.5 text-[13.5px] font-semibold">
              <Search className="size-3.5" /> Test this document
            </p>
          </CardHeader>
          <CardContent className="space-y-2">
            <Textarea
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              lang="te"
              className="min-h-[64px] font-telugu text-[12.5px] leading-[1.75]"
            />
            <Button size="sm" className="w-full" onClick={runTest} loading={running}>
              <Sparkles /> Test
            </Button>
            {results ? (
              <div className="space-y-1.5">
                {results.map((result) => (
                  <div key={result.chunk.id} className="rounded-md border border-border p-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] text-muted-foreground">chunk #{result.chunk.position}</span>
                      <span
                        className={cn(
                          "tabular rounded px-1 text-[10px]",
                          result.score > 0.7
                            ? "bg-success-soft text-success-foreground"
                            : "bg-warning-soft text-warning-foreground",
                        )}
                      >
                        {result.score.toFixed(2)}
                      </span>
                    </div>
                    <p lang="te" className="mt-1 line-clamp-2 font-telugu text-[11px] leading-[1.7] text-muted-foreground">
                      {result.chunk.content}
                    </p>
                  </div>
                ))}
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <p className="text-[13.5px] font-semibold">Knowledge gaps</p>
            <p className="text-[11px] text-muted-foreground">Weak matches across the whole base.</p>
          </CardHeader>
          <CardContent className="space-y-1.5">
            {gaps.slice(0, 4).map((gap) => (
              <div key={gap.query} className="flex items-start gap-2 rounded-md border border-border p-2">
                <span className="tabular mt-0.5 rounded bg-danger-soft px-1 text-[9.5px] text-danger-foreground">
                  {gap.count}×
                </span>
                <p lang="te" className="font-telugu text-[11px] leading-[1.6]">
                  {gap.query}
                </p>
              </div>
            ))}
            <Separator />
            <Link href="/knowledge" className="inline-flex text-[11.5px] font-medium text-primary hover:underline">
              Back to all documents
            </Link>
          </CardContent>
        </Card>
      </aside>
    </div>
  );
}
