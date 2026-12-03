import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, FlaskConical, Upload } from "lucide-react";

import { getAgent, getSessionContext } from "@/lib/data";
import { AGENT_STATUS } from "@/lib/constants";
import { PageHeader } from "@/components/app/page-header";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AgentEditor } from "./agent-editor";

export const metadata: Metadata = { title: "Agent editor" };

export default async function AgentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [result, session] = await Promise.all([getAgent(id), getSessionContext()]);
  if (!result) notFound();

  const { agent, versions, tools, documents } = result;
  const canWrite = ["owner", "admin"].includes(session.user.role);

  return (
    <div>
      <PageHeader
        breadcrumbs={[{ label: "Agents", href: "/agents" }, { label: agent.name }]}
        title={agent.name}
        description={agent.description ?? "No description yet."}
        meta={
          <>
            <StatusBadge meta={AGENT_STATUS[agent.status]} size="lg" />
            <Badge tone="neutral">{agent.language}</Badge>
            <Badge tone="neutral">v{agent.published_version ?? "draft"}</Badge>
          </>
        }
        actions={
          <>
            <Button variant="ghost" size="sm" asChild>
              <Link href="/agents">
                <ArrowLeft /> All agents
              </Link>
            </Button>
            {canWrite ? (
              <Button size="sm">
                <Upload /> Publish
              </Button>
            ) : null}
          </>
        }
      />
      <AgentEditor
        agent={agent}
        versions={versions}
        tools={tools}
        documents={documents}
        canWrite={canWrite}
      />
    </div>
  );
}
