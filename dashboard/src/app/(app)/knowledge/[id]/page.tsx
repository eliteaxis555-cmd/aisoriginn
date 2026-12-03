import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Download, RefreshCw, Trash2 } from "lucide-react";

import { getDocument, getSessionContext } from "@/lib/data";
import { DOC_STATUS } from "@/lib/constants";
import { PageHeader } from "@/components/app/page-header";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DocumentDetail } from "./document-detail";

export const metadata: Metadata = { title: "Document" };

export default async function KnowledgeDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [result, session] = await Promise.all([getDocument(id), getSessionContext()]);
  if (!result) notFound();

  const { document, chunks, queries, gaps } = result;
  const canWrite = ["owner", "admin"].includes(session.user.role);

  return (
    <div>
      <PageHeader
        breadcrumbs={[{ label: "Knowledge", href: "/knowledge" }, { label: document.title }]}
        title={document.title}
        description={`${document.chunk_count} chunks · ${document.language ?? "unknown language"} · version ${document.version}`}
        meta={
          <>
            <StatusBadge meta={DOC_STATUS[document.status]} size="lg" />
            <Badge tone="neutral" className="capitalize">
              {document.source_type}
            </Badge>
            {document.quality === "low" ? <Badge tone="warning">Low quality scan</Badge> : null}
          </>
        }
        actions={
          canWrite ? (
            <>
              <Button variant="outline" size="sm">
                <Download /> Download
              </Button>
              <Button variant="outline" size="sm">
                <RefreshCw /> Re-index
              </Button>
              <Button variant="destructive-outline" size="sm">
                <Trash2 /> Delete
              </Button>
            </>
          ) : null
        }
      />
      <DocumentDetail
        document={document}
        chunks={chunks}
        queries={queries}
        gaps={gaps}
        canWrite={canWrite}
      />
    </div>
  );
}
