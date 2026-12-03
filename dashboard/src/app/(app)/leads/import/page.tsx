import type { Metadata } from "next";

import { listImports, listLeads } from "@/lib/data";
import { PageHeader } from "@/components/app/page-header";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/format";
import { ImportWizard } from "./import-wizard";

export const metadata: Metadata = { title: "Import leads" };

const IMPORT_STATUS = {
  uploaded: { label: "Uploaded", tone: "muted" as const },
  validating: { label: "Validating", tone: "info" as const },
  ready: { label: "Ready", tone: "info" as const },
  importing: { label: "Importing", tone: "info" as const },
  done: { label: "Done", tone: "success" as const },
  failed: { label: "Failed", tone: "danger" as const },
  undone: { label: "Undone", tone: "neutral" as const },
};

export default async function ImportLeadsPage() {
  const [leads, imports] = await Promise.all([listLeads(), listImports()]);

  return (
    <div>
      <PageHeader
        breadcrumbs={[{ label: "Leads", href: "/leads" }, { label: "Import" }]}
        title="Import leads"
        description="Upload a CSV, map the columns, validate phone numbers, then confirm. Telugu names and column headers are supported."
      />

      <div className="grid gap-5 xl:grid-cols-[1fr_300px]">
        <ImportWizard existingPhones={leads.map((lead) => lead.phone)} />

        <aside className="space-y-4">
          <Card>
            <CardHeader>
              <p className="text-[13px] font-semibold">Import history</p>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {imports.length === 0 ? (
                <p className="text-[12px] text-muted-foreground">No imports yet.</p>
              ) : (
                imports.map((item) => (
                  <div key={item.id} className="rounded-md border border-border p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-[12px] font-medium">{item.file_name}</p>
                      <Badge tone={IMPORT_STATUS[item.status].tone} size="sm">
                        {IMPORT_STATUS[item.status].label}
                      </Badge>
                    </div>
                    <p className="tabular mt-1 text-[10.5px] text-muted-foreground">
                      {item.valid_rows} imported · {item.duplicate_rows} dup · {item.invalid_rows} invalid
                    </p>
                    <p className="text-[10.5px] text-subtle-foreground">{formatDateTime(item.created_at)}</p>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <p className="text-[13px] font-semibold">Before you import</p>
            </CardHeader>
            <CardContent className="space-y-2 text-[11.5px] text-muted-foreground">
              <p>• One row per lead. The phone column is required.</p>
              <p>• Numbers are normalised to E.164 (+91 for 10-digit Indian numbers).</p>
              <p>• Duplicates are matched against every lead in your organization.</p>
              <p>• Leads flagged do not call are never dialed.</p>
              <p>• Telugu names are stored as written — never transliterated.</p>
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  );
}
