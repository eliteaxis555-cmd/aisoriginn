import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { Activity, ArrowLeft } from "lucide-react";

import { getAgent, getSessionContext, listPhoneNumbers } from "@/lib/data";
import { AGENT_STATUS } from "@/lib/constants";
import { secretLast4 } from "@/lib/secrets";
import { PageHeader } from "@/components/app/page-header";
import { StatusBadge } from "@/components/app/status-badge";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AgentEditor } from "./agent-editor";

export const metadata: Metadata = { title: "Agent editor" };

export default async function AgentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [result, session, numbers] = await Promise.all([
    getAgent(id),
    getSessionContext(),
    listPhoneNumbers(),
  ]);
  if (!result) notFound();

  const { agent, versions, tools, documents } = result;
  const canWrite = ["owner", "admin"].includes(session.user.role);
  const settings = (session.org.settings as Record<string, unknown> | undefined) ?? {};
  const keys = (settings.provider_keys as Record<string, unknown> | undefined) ?? {};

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
              <Link href="/settings/health">
                <Activity /> Config health
              </Link>
            </Button>
            <Button variant="ghost" size="sm" asChild>
              <Link href="/agents">
                <ArrowLeft /> All agents
              </Link>
            </Button>
          </>
        }
      />
      <AgentEditor
        agent={agent}
        versions={versions}
        tools={tools}
        documents={documents}
        canWrite={canWrite}
        providerStatus={{
          groq: secretLast4(keys.groq),
          soniox: secretLast4(keys.soniox),
          cartesia: secretLast4(keys.cartesia),
        }}
        livekitUrl={(settings.livekit_url as string | undefined) ?? process.env.LIVEKIT_URL ?? ""}
        phoneNumbers={numbers.map((number) => ({
          id: number.id,
          e164: number.e164,
          label: number.label,
          agentId: number.inbound_agent_id,
        }))}
      />
    </div>
  );
}
