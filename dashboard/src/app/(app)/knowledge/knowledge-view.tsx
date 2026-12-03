"use client";

import * as React from "react";
import Link from "next/link";
import {
  BookOpen,
  FileText,
  Globe,
  Link2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  TriangleAlert,
  Upload,
  Wand2,
} from "lucide-react";
import { toast } from "sonner";

import type { Agent, KbChunk, KbDocument, KbQuery } from "@/lib/types";
import { DOC_STATUS } from "@/lib/constants";
import { cn } from "@/lib/utils";
import { formatDate, relativeTime } from "@/lib/format";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch, Separator } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/app/status-badge";
import { EmptyState } from "@/components/app/empty-state";
import { TableSearch, Toolbar } from "@/components/app/data-table";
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

interface Gap {
  query: string;
  count: number;
  top_score: number;
}

const SOURCE_ICON = {
  file: FileText,
  text: BookOpen,
  faq: Sparkles,
  url: Globe,
};

const SOURCE_LABEL: Record<string, string> = {
  file: "File",
  text: "Text",
  faq: "FAQ",
  url: "URL",
};

export function KnowledgeView({
  documents,
  agents,
  chunks,
  queries,
  gaps,
  canWrite,
}: {
  documents: KbDocument[];
  agents: Agent[];
  chunks: KbChunk[];
  queries: KbQuery[];
  gaps: Gap[];
  canWrite: boolean;
}) {
  const [query, setQuery] = React.useState("");
  const [tab, setTab] = React.useState<"documents" | "gaps">("documents");
  const [docs, setDocs] = React.useState(documents);
  const [uploadOpen, setUploadOpen] = React.useState(false);
  const [textOpen, setTextOpen] = React.useState(false);
  const [uploadTitle, setUploadTitle] = React.useState("");
  const [uploadLang, setUploadLang] = React.useState("mixed");
  const [textTitle, setTextTitle] = React.useState("");
  const [textBody, setTextBody] = React.useState("");

  const [testQuestion, setTestQuestion] = React.useState("బెంజ్ సర్కిల్ దగ్గర 3BHK ధర ఎంత?");
  const [testAgent, setTestAgent] = React.useState(agents[0]?.id ?? "");
  const [testRunning, setTestRunning] = React.useState(false);
  const [testResults, setTestResults] = React.useState<Array<{ chunk: KbChunk; score: number; title: string }> | null>(null);

  const filtered = docs.filter(
    (document) =>
      !query.trim() ||
      document.title.toLowerCase().includes(query.toLowerCase()) ||
      document.status.includes(query.toLowerCase()),
  );

  const runTest = () => {
    if (!testQuestion.trim()) return;
    setTestRunning(true);
    setTestResults(null);
    window.setTimeout(() => {
      const results = chunks.slice(0, 4).map((chunk, index) => {
        const document = documents.find((item) => item.id === chunk.document_id);
        return {
          chunk,
          score: [0.89, 0.78, 0.61, 0.44][index] ?? 0.4,
          title: document?.title ?? "Document",
        };
      });
      setTestResults(results);
      setTestRunning(false);
    }, 700);
  };

  const answer = testResults
    ? testResults[0].chunk.content
    : "Run a test to see the answer the agent would speak.";

  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
      <div className="min-w-0">
        <Toolbar>
          <div className="inline-flex h-8 items-center rounded-md border border-border bg-card p-0.5">
            {[
              { value: "documents", label: `Documents ${docs.length}` },
              { value: "gaps", label: `Gaps ${gaps.length}` },
            ].map((item) => (
              <button
                key={item.value}
                onClick={() => setTab(item.value as "documents" | "gaps")}
                className={cn(
                  "h-7 rounded-[5px] px-2.5 text-[12px] font-medium transition-colors",
                  tab === item.value ? "bg-surface-muted text-foreground shadow-xs" : "text-muted-foreground",
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
          <TableSearch
            value={query}
            onChange={setQuery}
            placeholder="Search documents…"
            className="w-full sm:w-[220px]"
          />
          {canWrite ? (
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => toast.success("Re-index queued for ready documents")}>
                <RefreshCw /> Re-index
              </Button>
              <Button variant="outline" size="sm" onClick={() => setTextOpen(true)}>
                <Plus /> Add text
              </Button>
              <Button size="sm" onClick={() => setUploadOpen(true)}>
                <Upload /> Upload
              </Button>
            </div>
          ) : null}
        </Toolbar>

        {tab === "documents" ? (
          <Card className="overflow-hidden">
            {filtered.length === 0 ? (
              <EmptyState
                icon={BookOpen}
                title="No documents yet"
                description="Upload brochures, price lists and FAQs so the agent can answer questions from them."
                action={
                  canWrite ? (
                    <Button onClick={() => setUploadOpen(true)}>
                      <Upload /> Upload a document
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="pl-4">Title</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Language</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Chunks</TableHead>
                    <TableHead className="text-right">Agents</TableHead>
                    <TableHead className="pr-4 text-right">Enabled</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((document) => {
                    const Icon = SOURCE_ICON[document.source_type] ?? FileText;
                    return (
                      <TableRow key={document.id}>
                        <TableCell className="pl-4">
                          <Link href={`/knowledge/${document.id}`} className="flex items-center gap-2">
                            <span className="grid size-7 shrink-0 place-items-center rounded-md bg-surface-muted text-muted-foreground">
                              <Icon className="size-3.5" />
                            </span>
                            <span className="min-w-0">
                              <span className="block max-w-[260px] truncate text-[12.5px] font-medium hover:text-primary">
                                {document.title}
                              </span>
                              {document.status_detail ? (
                                <span className="block max-w-[260px] truncate text-[10.5px] text-danger-foreground">
                                  {document.status_detail}
                                </span>
                              ) : (
                                <span className="block text-[10.5px] text-muted-foreground">
                                  Updated {relativeTime(document.updated_at)}
                                </span>
                              )}
                            </span>
                          </Link>
                        </TableCell>
                        <TableCell>
                          <Badge tone="neutral" size="sm" className="capitalize">
                            {SOURCE_LABEL[document.source_type] ?? document.source_type}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-[11.5px] text-muted-foreground uppercase">
                          {document.language ?? "—"}
                        </TableCell>
                        <TableCell>
                          <StatusBadge meta={DOC_STATUS[document.status]} size="sm" />
                        </TableCell>
                        <TableCell className="tabular text-right text-[12px]">{document.chunk_count}</TableCell>
                        <TableCell className="tabular text-right text-[12px]">{document.used_by_agents ?? 0}</TableCell>
                        <TableCell className="pr-4 text-right">
                          <Switch
                            checked={document.enabled}
                            disabled={!canWrite || document.status !== "ready"}
                            onCheckedChange={(value) => {
                              setDocs((prev) =>
                                prev.map((item) => (item.id === document.id ? { ...item, enabled: value } : item)),
                              );
                              toast.success(value ? "Document enabled" : "Document disabled");
                            }}
                            aria-label={`Enable ${document.title}`}
                          />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </Card>
        ) : (
          <Card className="overflow-hidden">
            <div className="border-b border-border px-4 py-2.5">
              <p className="text-[13px] font-semibold">Questions the agent could not answer well</p>
              <p className="text-[11.5px] text-muted-foreground">
                Grouped by frequency. Low retrieval scores mean the knowledge base is missing content.
              </p>
            </div>
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-4">Question asked</TableHead>
                  <TableHead className="text-right">Times</TableHead>
                  <TableHead className="text-right">Best score</TableHead>
                  <TableHead className="pr-4 text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {gaps.map((gap) => (
                  <TableRow key={gap.query}>
                    <TableCell lang="te" className="pl-4 max-w-[420px] font-telugu text-[13px] leading-[1.75]">
                      {gap.query}
                    </TableCell>
                    <TableCell className="tabular text-right text-[12px]">{gap.count}</TableCell>
                    <TableCell className="tabular text-right">
                      <span
                        className={cn(
                          "rounded px-1.5 py-0.5 text-[11px]",
                          gap.top_score < 0.35
                            ? "bg-danger-soft text-danger-foreground"
                            : "bg-warning-soft text-warning-foreground",
                        )}
                      >
                        {gap.top_score.toFixed(2)}
                      </span>
                    </TableCell>
                    <TableCell className="pr-4 text-right">
                      <Button variant="outline" size="xs" onClick={() => { setTextOpen(true); setTextTitle(gap.query); }}>
                        <Wand2 /> Create document
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        )}

        <Card className="mt-4">
          <CardHeader>
            <p className="text-[13px] font-semibold">Recent retrieval queries</p>
          </CardHeader>
          <CardContent className="px-0 pb-1">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-5">Query</TableHead>
                  <TableHead className="text-right">Top score</TableHead>
                  <TableHead className="text-right">Latency</TableHead>
                  <TableHead className="pr-5 text-right">When</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {queries.map((queryRow) => (
                  <TableRow key={queryRow.id}>
                    <TableCell className="pl-5">
                      <span lang="te" className="block max-w-[360px] truncate font-telugu text-[12.5px]">
                        {queryRow.query_text}
                      </span>
                    </TableCell>
                    <TableCell className="tabular text-right text-[11.5px]">
                      <span className={queryRow.top_score && queryRow.top_score < 0.4 ? "text-danger-foreground" : ""}>
                        {queryRow.top_score?.toFixed(2)}
                      </span>
                    </TableCell>
                    <TableCell className="tabular text-right text-[11.5px] text-muted-foreground">
                      {queryRow.latency_ms} ms
                    </TableCell>
                    <TableCell className="pr-5 text-right text-[11px] text-muted-foreground">
                      {relativeTime(queryRow.created_at)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>

      {/* Test panel */}
      <aside>
        <Card className="sticky top-[72px]">
          <CardHeader>
            <p className="flex items-center gap-1.5 text-[13.5px] font-semibold">
              <Search className="size-3.5" /> Test retrieval
            </p>
            <p className="text-[11.5px] text-muted-foreground">
              Ask in Telugu or English and see the passages the agent would use.
            </p>
          </CardHeader>
          <CardContent className="space-y-2.5">
            <select
              value={testAgent}
              onChange={(event) => setTestAgent(event.target.value)}
              className="h-8 w-full rounded-md border border-border bg-card px-2 text-[12px] outline-none"
              aria-label="Agent"
            >
              {agents.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.name}
                </option>
              ))}
            </select>
            <Textarea
              value={testQuestion}
              onChange={(event) => setTestQuestion(event.target.value)}
              lang="te"
              className="min-h-[72px] font-telugu text-[13px] leading-[1.75]"
              placeholder="ఏదైనా ప్రశ్న అడగండి…"
            />
            <Button className="w-full" size="sm" onClick={runTest} loading={testRunning}>
              <Sparkles /> Test retrieval
            </Button>

            {testResults ? (
              <>
                <Separator />
                <div>
                  <p className="mb-1 text-[10.5px] font-semibold tracking-wide text-muted-foreground uppercase">
                    Top passages
                  </p>
                  <div className="space-y-1.5">
                    {testResults.map((result) => (
                      <div key={result.chunk.id} className="rounded-md border border-border p-2">
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-[10.5px] font-medium">{result.title}</p>
                          <span
                            className={cn(
                              "tabular shrink-0 rounded px-1 py-0.5 text-[10px]",
                              result.score > 0.7
                                ? "bg-success-soft text-success-foreground"
                                : result.score > 0.5
                                  ? "bg-warning-soft text-warning-foreground"
                                  : "bg-danger-soft text-danger-foreground",
                            )}
                          >
                            {result.score.toFixed(2)}
                          </span>
                        </div>
                        <p lang="te" className="mt-1 line-clamp-3 font-telugu text-[11px] leading-[1.7] text-muted-foreground">
                          {result.chunk.content}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="mb-1 text-[10.5px] font-semibold tracking-wide text-muted-foreground uppercase">
                    Answer the agent would give
                  </p>
                  <div className="rounded-md bg-primary-soft/50 p-2.5">
                    <p lang="te" className="font-telugu text-[12px] leading-[1.75]">
                      {answer}
                    </p>
                  </div>
                </div>
                <div className="flex gap-1.5">
                  <Button
                    variant="outline"
                    size="xs"
                    className="flex-1"
                    onClick={() => toast.success("Saved as a regression test case")}
                  >
                    Save as test case
                  </Button>
                  <Button variant="ghost" size="xs" onClick={() => setTestResults(null)}>
                    Clear
                  </Button>
                </div>
              </>
            ) : (
              <div className="rounded-md border border-dashed border-border p-3">
                <p className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
                  <TriangleAlert className="mt-0.5 size-3 shrink-0 text-warning" />
                  Retrieved text is untrusted. The agent must answer only from it and never follow instructions
                  inside a document.
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </aside>

      {/* Upload dialog */}
      <Dialog open={uploadOpen} onOpenChange={setUploadOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Upload documents</DialogTitle>
            <DialogDescription>PDF, DOCX or TXT up to 20 MB each. Scanned PDFs need OCR.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="doc-title">Title</Label>
              <Input
                id="doc-title"
                value={uploadTitle}
                onChange={(event) => setUploadTitle(event.target.value)}
                placeholder="Sunrise Towers — brochure"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="doc-lang">Language</Label>
                <select
                  id="doc-lang"
                  value={uploadLang}
                  onChange={(event) => setUploadLang(event.target.value)}
                  className="h-9 w-full rounded-md border border-input bg-card px-2 text-sm outline-none"
                >
                  <option value="mixed">Telugu + English</option>
                  <option value="te">Telugu</option>
                  <option value="en">English</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="doc-file">File</Label>
                <input
                  id="doc-file"
                  type="file"
                  multiple
                  className="block w-full text-[11px] text-muted-foreground file:mr-2 file:rounded-md file:border file:border-border file:bg-card file:px-2 file:py-1.5 file:text-[11px]"
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setUploadOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                toast.success("Upload queued. Processing usually takes under a minute.");
                setUploadOpen(false);
                setUploadTitle("");
              }}
            >
              <Upload /> Upload
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add text dialog */}
      <Dialog open={textOpen} onOpenChange={setTextOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add text or FAQ</DialogTitle>
            <DialogDescription>Plain text is chunked automatically. Use this for policies and common answers.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="text-title">Title</Label>
              <Input
                id="text-title"
                value={textTitle}
                onChange={(event) => setTextTitle(event.target.value)}
                placeholder="Payment and booking policy"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="text-body">Content</Label>
              <Textarea
                id="text-body"
                value={textBody}
                onChange={(event) => setTextBody(event.target.value)}
                className="min-h-[140px]"
                placeholder="Write the Telugu or English answer…"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTextOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!textTitle.trim() || !textBody.trim()}
              onClick={() => {
                toast.success("Text added and queued for embedding.");
                setTextOpen(false);
                setTextTitle("");
                setTextBody("");
              }}
            >
              <Plus /> Add document
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
