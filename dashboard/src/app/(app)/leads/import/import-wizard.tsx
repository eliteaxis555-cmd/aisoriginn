"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileUp,
  RefreshCw,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { importLeadsAction, type ImportResult } from "../actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/primitives";
import { Alert } from "@/components/ui/alert";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const TARGET_FIELDS = [
  { key: "phone", label: "Phone", required: true, hint: "E.164 or 10-digit Indian number" },
  { key: "name", label: "Full name", required: false },
  { key: "email", label: "Email", required: false },
  { key: "city", label: "City", required: false },
  { key: "source", label: "Source", required: false },
  { key: "tags", label: "Tags", required: false },
  { key: "budget_min", label: "Budget min", required: false },
  { key: "budget_max", label: "Budget max", required: false },
  { key: "location", label: "Preferred location", required: false },
  { key: "property_type", label: "Property type", required: false },
  { key: "timeline", label: "Timeline", required: false },
] as const;

type TargetKey = (typeof TARGET_FIELDS)[number]["key"];

const ALIASES: Record<TargetKey, string[]> = {
  phone: ["phone", "mobile", "number", "whatsapp", "phone_number", "contact"],
  name: ["name", "full_name", "fullname", "lead", "customer", "contact_name"],
  email: ["email", "mail", "e_mail"],
  city: ["city", "location_city", "town"],
  source: ["source", "channel", "medium", "utm_source"],
  tags: ["tags", "tag", "labels", "segment"],
  budget_min: ["budget_min", "min_budget", "budget_from"],
  budget_max: ["budget_max", "max_budget", "budget", "budget_to"],
  location: ["location", "preferred_location", "area", "locality"],
  property_type: ["property_type", "property", "type", "unit_type"],
  timeline: ["timeline", "timeframe", "when", "urgency"],
};

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (inQuotes) {
      if (char === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(field);
      field = "";
      if (row.some((value) => value.trim() !== "")) rows.push(row);
      row = [];
    } else {
      field += char;
    }
  }
  if (field !== "" || row.length) {
    row.push(field);
    if (row.some((value) => value.trim() !== "")) rows.push(row);
  }
  return rows;
}

function normalizePhone(raw: string) {
  const digits = raw.replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) return digits;
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 11 && digits.startsWith("0")) return `+91${digits.slice(1)}`;
  if (digits.length === 12 && digits.startsWith("91")) return `+${digits}`;
  return digits;
}

const PHONE_RE = /^\+[1-9][0-9]{7,14}$/;

export function ImportWizard({ existingPhones }: { existingPhones: string[] }) {
  const router = useRouter();
  const [step, setStep] = React.useState(0);
  const [fileName, setFileName] = React.useState("");
  const [rows, setRows] = React.useState<string[][]>([]);
  const [mapping, setMapping] = React.useState<Partial<Record<TargetKey, number>>>({});
  const [duplicateStrategy, setDuplicateStrategy] = React.useState<"skip" | "update">("skip");
  const [validating, setValidating] = React.useState(false);
  const [progress, setProgress] = React.useState(0);
  const [saving, setSaving] = React.useState(false);
  const [result, setResult] = React.useState<ImportResult | null>(null);
  const [report, setReport] = React.useState<{
    total: number;
    valid: number;
    duplicates: number;
    invalid: number;
    errors: Array<{ row: number; reason: string; value: string }>;
  } | null>(null);
  const [dragging, setDragging] = React.useState(false);

  const headers = rows[0] ?? [];
  const dataRows = rows.slice(1);

  const autoMap = React.useCallback((headerRow: string[]) => {
    const next: Partial<Record<TargetKey, number>> = {};
    headerRow.forEach((header, index) => {
      const normalized = header.trim().toLowerCase().replace(/[\s-]+/g, "_");
      (Object.keys(ALIASES) as TargetKey[]).forEach((key) => {
        if (next[key] != null) return;
        if (ALIASES[key].includes(normalized)) next[key] = index;
      });
    });
    setMapping(next);
  }, []);

  const readFile = async (file: File) => {
    if (!/\.(csv|txt)$/i.test(file.name)) {
      toast.error("Use a CSV file. Export XLSX to CSV first.");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error("File is larger than 10 MB.");
      return;
    }
    const text = await file.text();
    const parsed = parseCsv(text);
    if (parsed.length < 2) {
      toast.error("That file has no data rows.");
      return;
    }
    setFileName(file.name);
    setRows(parsed);
    autoMap(parsed[0]);
    setStep(1);
    setReport(null);
  };

  const validate = () => {
    if (mapping.phone == null) {
      toast.error("Map the phone column before validating.");
      return;
    }
    setValidating(true);
    setProgress(0);
    setStep(2);

    const timer = window.setInterval(() => {
      setProgress((value) => {
        if (value >= 100) {
          window.clearInterval(timer);
          return 100;
        }
        return Math.min(100, value + 12);
      });
    }, 90);

    window.setTimeout(() => {
      window.clearInterval(timer);
      setProgress(100);
      const seen = new Set<string>();
      const existing = new Set(existingPhones);
      let valid = 0;
      let duplicates = 0;
      let invalid = 0;
      const errors: Array<{ row: number; reason: string; value: string }> = [];

      dataRows.forEach((row, index) => {
        const rawPhone = row[mapping.phone!] ?? "";
        const phone = normalizePhone(rawPhone);
        if (!PHONE_RE.test(phone)) {
          invalid += 1;
          errors.push({ row: index + 2, reason: "Phone is not a valid E.164 number", value: rawPhone });
          return;
        }
        if (seen.has(phone)) {
          duplicates += 1;
          errors.push({ row: index + 2, reason: "Duplicate inside this file", value: rawPhone });
          return;
        }
        if (existing.has(phone)) {
          duplicates += 1;
          errors.push({ row: index + 2, reason: "Already exists in your leads", value: rawPhone });
          return;
        }
        seen.add(phone);
        valid += 1;
      });

      setReport({ total: dataRows.length, valid, duplicates, invalid, errors });
      setValidating(false);
    }, 900);
  };

  const downloadTemplate = () => {
    const csv = "phone,name,email,city,source,budget_max,property_type,timeline\n+919876543210,Srinivas Rao,srinivas@example.com,Vijayawada,facebook,6500000,3BHK,1-3 months\n";
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "leads-template.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const reset = () => {
    setStep(0);
    setRows([]);
    setFileName("");
    setReport(null);
    setResult(null);
    setMapping({});
  };

  const runImport = async () => {
    if (!report) return;
    setSaving(true);
    try {
      const response = await importLeadsAction({
        fileName,
        headers,
        rows: dataRows,
        mapping,
        duplicateStrategy,
      });
      setResult(response);
      if (response.ok) {
        toast.success(response.message);
        router.refresh();
      } else {
        toast.error(response.message);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Import failed.");
    } finally {
      setSaving(false);
    }
  };

  const STEPS = ["Upload", "Map columns", "Validate", "Confirm"];

  return (
    <div>
      <ol className="mb-5 flex items-center gap-1">
        {STEPS.map((label, index) => (
          <li key={label} className="flex flex-1 items-center gap-1.5">
            <span
              className={cn(
                "grid size-6 shrink-0 place-items-center rounded-full border text-[10.5px] font-semibold",
                index === step && "border-primary bg-primary text-primary-foreground",
                index < step && "border-success/30 bg-success-soft text-success-foreground",
                index > step && "border-border bg-card text-muted-foreground",
              )}
            >
              {index < step ? <Check className="size-3" /> : index + 1}
            </span>
            <span className={cn("hidden text-[12px] sm:block", index === step ? "font-medium" : "text-muted-foreground")}>
              {label}
            </span>
            {index < STEPS.length - 1 ? <span className="h-px flex-1 bg-border" /> : null}
          </li>
        ))}
      </ol>

      {step === 0 ? (
        <Card>
          <CardContent className="pt-4">
            <label
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                const file = event.dataTransfer.files?.[0];
                if (file) void readFile(file);
              }}
              className={cn(
                "flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-6 py-14 text-center transition-colors",
                dragging ? "border-primary bg-primary-soft/40" : "border-border bg-surface-muted/30 hover:bg-surface-muted/60",
              )}
            >
              <input
                type="file"
                accept=".csv,text/csv"
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void readFile(file);
                }}
              />
              <div className="mb-3 grid size-11 place-items-center rounded-xl border border-border bg-card text-muted-foreground">
                <FileUp className="size-5" />
              </div>
              <p className="text-[13px] font-medium">Drop a CSV here or click to choose</p>
              <p className="mt-1 text-[11.5px] text-muted-foreground">
                Up to 10 MB · UTF-8 · Telugu column names are supported
              </p>
              <Button type="button" variant="outline" size="sm" className="mt-4">
                <Upload /> Choose file
              </Button>
            </label>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-muted-foreground">
              <span>Required: a phone column. Everything else is optional.</span>
              <Button variant="ghost" size="sm" onClick={downloadTemplate}>
                <Download /> Download template
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {step === 1 ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <div>
                <p className="text-[13.5px] font-semibold">Your file</p>
                <p className="text-[11.5px] text-muted-foreground">
                  {fileName} · {dataRows.length} rows · {headers.length} columns
                </p>
              </div>
              <Button variant="ghost" size="sm" onClick={() => { setStep(0); setRows([]); setFileName(""); }}>
                <RefreshCw /> Change
              </Button>
            </CardHeader>
            <CardContent className="px-0">
              <div className="max-h-[360px] overflow-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      {headers.map((header, index) => (
                        <TableHead key={`${header}-${index}`} className="whitespace-nowrap">
                          {header || `Column ${index + 1}`}
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {dataRows.slice(0, 6).map((row, rowIndex) => (
                      <TableRow key={rowIndex}>
                        {headers.map((_, columnIndex) => (
                          <TableCell key={columnIndex} className="max-w-[160px] truncate text-[11.5px] text-muted-foreground">
                            {row[columnIndex] ?? ""}
                          </TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <p className="text-[13.5px] font-semibold">Map columns</p>
              <p className="text-[11.5px] text-muted-foreground">
                We matched what we could. Check the phone column carefully.
              </p>
            </CardHeader>
            <CardContent className="space-y-2">
              {TARGET_FIELDS.map((field) => (
                <div key={field.key} className="flex items-center gap-2">
                  <div className="w-[132px] shrink-0">
                    <span className="flex items-center gap-1 text-[11.5px] font-medium">
                      {field.label}
                      {field.required ? <span className="text-danger">*</span> : null}
                    </span>
                  </div>
                  <select
                    value={mapping[field.key] ?? ""}
                    onChange={(event) => {
                      const value = event.target.value;
                      setMapping((prev) => ({
                        ...prev,
                        [field.key]: value === "" ? undefined : Number(value),
                      }));
                    }}
                    className={cn(
                      "h-8 w-full rounded-md border bg-card px-2 text-[12px] outline-none",
                      field.required && mapping[field.key] == null ? "border-danger" : "border-border",
                    )}
                  >
                    <option value="">Don&apos;t import</option>
                    {headers.map((header, index) => (
                      <option key={index} value={index}>
                        {header || `Column ${index + 1}`}
                      </option>
                    ))}
                  </select>
                  {mapping[field.key] != null ? (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Clear mapping"
                      onClick={() => setMapping((prev) => ({ ...prev, [field.key]: undefined }))}
                    >
                      <X className="size-3.5" />
                    </Button>
                  ) : (
                    <span className="size-8" />
                  )}
                </div>
              ))}
            </CardContent>
          </Card>

          <div className="flex items-center gap-2 lg:col-span-2">
            <Button variant="ghost" onClick={() => setStep(0)}>
              <ArrowLeft /> Back
            </Button>
            <Button className="ml-auto" onClick={validate} disabled={mapping.phone == null}>
              Validate {dataRows.length} rows <ArrowRight />
            </Button>
          </div>
        </div>
      ) : null}

      {step === 2 ? (
        <Card>
          <CardContent className="pt-4">
            {validating || !report ? (
              <div className="py-10 text-center">
                <p className="text-[13px] font-medium">Validating {dataRows.length} rows…</p>
                <p className="mt-1 text-[11.5px] text-muted-foreground">
                  Checking phone formats, duplicates inside the file and existing leads.
                </p>
                <Progress value={progress} className="mx-auto mt-4 max-w-sm" />
                <p className="tabular mt-2 text-[11px] text-muted-foreground">{progress}%</p>
              </div>
            ) : (
              <>
                <div className="grid gap-3 sm:grid-cols-4">
                  {[
                    { label: "Total rows", value: report.total, tone: "neutral" as const },
                    { label: "Valid", value: report.valid, tone: "success" as const },
                    { label: "Duplicates", value: report.duplicates, tone: "warning" as const },
                    { label: "Invalid", value: report.invalid, tone: "danger" as const },
                  ].map((tile) => (
                    <div key={tile.label} className="rounded-lg border border-border p-3">
                      <p className="text-[11px] text-muted-foreground">{tile.label}</p>
                      <p className="tabular mt-1 text-[20px] font-semibold">{tile.value}</p>
                      <Badge tone={tile.tone} size="sm" className="mt-1">
                        {tile.tone === "success" ? "ready" : tile.tone === "danger" ? "needs fixing" : tile.tone === "warning" ? "review" : "rows"}
                      </Badge>
                    </div>
                  ))}
                </div>

                {report.duplicates > 0 ? (
                  <div className="mt-4 rounded-lg border border-border p-3">
                    <p className="text-[12px] font-medium">What should happen to duplicates?</p>
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      {[
                        { value: "skip", title: "Skip duplicates", body: "Keep the existing lead untouched." },
                        { value: "update", title: "Update existing leads", body: "Fill empty fields from this file." },
                      ].map((option) => (
                        <button
                          key={option.value}
                          onClick={() => setDuplicateStrategy(option.value as "skip" | "update")}
                          className={cn(
                            "rounded-md border p-2.5 text-left",
                            duplicateStrategy === option.value
                              ? "border-primary bg-primary-soft/60"
                              : "border-border bg-card",
                          )}
                        >
                          <span className="block text-[12px] font-medium">{option.title}</span>
                          <span className="block text-[10.5px] text-muted-foreground">{option.body}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}

                {report.errors.length > 0 ? (
                  <div className="mt-4">
                    <div className="mb-2 flex items-center gap-1.5 text-[12px] font-medium">
                      <AlertTriangle className="size-3.5 text-warning" />
                      {report.errors.length} rows need attention
                    </div>
                    <div className="max-h-[220px] overflow-auto rounded-lg border border-border">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Row</TableHead>
                            <TableHead>Value</TableHead>
                            <TableHead>Reason</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {report.errors.slice(0, 20).map((error) => (
                            <TableRow key={`${error.row}-${error.reason}`}>
                              <TableCell className="tabular text-[11.5px]">{error.row}</TableCell>
                              <TableCell className="tabular max-w-[160px] truncate text-[11.5px]">{error.value || "—"}</TableCell>
                              <TableCell className="text-[11.5px] text-muted-foreground">{error.reason}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                    <Button variant="outline" size="sm" className="mt-2">
                      <Download /> Download error file
                    </Button>
                  </div>
                ) : null}

                <div className="mt-4 flex items-center gap-2">
                  <Button variant="ghost" onClick={() => setStep(1)}>
                    <ArrowLeft /> Back to mapping
                  </Button>
                  <Button className="ml-auto" disabled={report.valid === 0} onClick={() => setStep(3)}>
                    Continue with {report.valid} valid rows <ArrowRight />
                  </Button>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      ) : null}

      {step === 3 && report ? (
        <Card>
          <CardContent className="pt-4">
            <div className="rounded-lg border border-border">
              {[
                ["File", fileName],
                ["Valid leads to import", report.valid],
                ["Duplicates", `${report.duplicates} (${duplicateStrategy === "skip" ? "skipped" : "updated"})`],
                ["Invalid rows", report.invalid],
                ["Source tag", "csv"],
              ].map(([label, value]) => (
                <div key={String(label)} className="flex items-center justify-between border-b border-border px-3 py-2.5 last:border-b-0">
                  <span className="text-[11.5px] text-muted-foreground">{label}</span>
                  <span className="text-[12px] font-medium">{value}</span>
                </div>
              ))}
            </div>

            {result?.ok ? (
              <div className="mt-4 space-y-3">
                <Alert tone="success" title={result.message}>
                  {result.imported} imported · {result.updated} updated · {result.duplicates} duplicates ·{" "}
                  {result.invalid} invalid.
                </Alert>
                {result.errors.length > 0 ? (
                  <div className="max-h-[180px] overflow-auto rounded-md border border-border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Row</TableHead>
                          <TableHead>Value</TableHead>
                          <TableHead>Reason</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {result.errors.map((error) => (
                          <TableRow key={`${error.row}-${error.reason}`}>
                            <TableCell className="tabular text-[11px]">{error.row}</TableCell>
                            <TableCell className="tabular max-w-[140px] truncate text-[11px]">{error.value || "—"}</TableCell>
                            <TableCell className="text-[11px] text-muted-foreground">{error.reason}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                ) : null}
                <div className="flex flex-wrap items-center gap-2">
                  <Button asChild>
                    <Link href="/leads">View leads</Link>
                  </Button>
                  <Button variant="outline" onClick={reset}>
                    Import another file
                  </Button>
                </div>
              </div>
            ) : (
              <>
                <Alert tone="info" title="Rows are written to your Supabase project" className="mt-3">
                  Phone numbers are normalised to E.164, duplicates are matched against your organization, and
                  unmapped columns are stored as custom fields on the lead.
                </Alert>

                <div className="mt-4 flex items-center gap-2">
                  <Button variant="ghost" onClick={() => setStep(2)} disabled={saving}>
                    <ArrowLeft /> Back
                  </Button>
                  <Button className="ml-auto" onClick={runImport} loading={saving}>
                    <CheckCircle2 /> Import {report.valid} leads
                  </Button>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      ) : null}

      <div className="mt-3 flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <FileSpreadsheet className="size-3.5" />
        CSV only for now. XLSX support arrives with the document worker.
        <Link href="/leads" className="ml-auto font-medium text-primary hover:underline">
          View all leads
        </Link>
      </div>
    </div>
  );
}
