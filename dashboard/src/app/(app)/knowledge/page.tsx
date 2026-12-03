import type { Metadata } from "next";

import { getSessionContext, listAgents, listChunks, listDocuments, listKbGaps, listKbQueries } from "@/lib/data";
import { PageHeader } from "@/components/app/page-header";
import { KnowledgeView } from "./knowledge-view";

export const metadata: Metadata = { title: "Knowledge" };

export default async function KnowledgePage() {
  const [documents, agents, chunks, queries, gaps, session] = await Promise.all([
    listDocuments(),
    listAgents(),
    listChunks(24),
    listKbQueries(),
    listKbGaps(),
    getSessionContext(),
  ]);

  const ready = documents.filter((document) => document.status === "ready").length;
  const totalChunks = documents.reduce((sum, document) => sum + document.chunk_count, 0);

  return (
    <div>
      <PageHeader
        title="Knowledge"
        description={`${documents.length} documents · ${totalChunks} chunks · ${ready} ready. The agent answers only from enabled documents.`}
      />
      <KnowledgeView
        documents={documents}
        agents={agents}
        chunks={chunks}
        queries={queries}
        gaps={gaps}
        canWrite={["owner", "admin"].includes(session.user.role)}
      />
    </div>
  );
}
