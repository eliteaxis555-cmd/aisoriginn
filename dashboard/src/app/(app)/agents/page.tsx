import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight, Bot, Mic, Plus, Sparkles, Wrench } from "lucide-react";

import { getSessionContext, listAgents } from "@/lib/data";
import { AGENT_STATUS } from "@/lib/constants";
import { PageHeader } from "@/components/app/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/app/status-badge";
import { initials } from "@/lib/utils";
import { relativeTime } from "@/lib/format";

export const metadata: Metadata = { title: "Agents" };

export default async function AgentsPage() {
  const [agents, session] = await Promise.all([listAgents(), getSessionContext()]);
  const canManage = ["owner", "admin"].includes(session.user.role);

  return (
    <div>
      <PageHeader
        title="Agents"
        description="Each agent carries a prompt, voice pipeline, tools and knowledge. Publish a version when you want a rollback point."
        actions={
          canManage ? (
            <Button asChild>
              <Link href="/agents/new">
                <Plus /> New agent
              </Link>
            </Button>
          ) : null
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {agents.map((agent) => (
          <Card key={agent.id} className="group transition-colors hover:border-input">
            <CardContent className="pt-4">
              <div className="flex items-start gap-3">
                <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary-soft text-[11px] font-semibold text-primary-soft-foreground">
                  {initials(agent.name.split("—")[0])}
                </div>
                <div className="min-w-0 flex-1">
                  <Link
                    href={`/agents/${agent.id}`}
                    className="flex items-center gap-1 text-[13px] font-semibold hover:text-primary"
                  >
                    <span className="truncate">{agent.name}</span>
                    <ArrowUpRight className="size-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-100" />
                  </Link>
                  <p className="mt-0.5 line-clamp-2 text-[11.5px] leading-relaxed text-muted-foreground">
                    {agent.description ?? "No description"}
                  </p>
                </div>
                <StatusBadge meta={AGENT_STATUS[agent.status]} size="sm" />
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <Badge tone="neutral" size="sm">
                  {agent.language}
                </Badge>
                <Badge tone="neutral" size="sm">
                  <Mic className="size-2.5" /> {agent.tts.voice.split("—")[1]?.trim() ?? agent.tts.voice}
                </Badge>
                <Badge tone="neutral" size="sm">
                  <Wrench className="size-2.5" /> {agent.tools_count ?? 0} tools
                </Badge>
                <Badge tone="neutral" size="sm">
                  <Sparkles className="size-2.5" /> {agent.knowledge_count ?? 0} docs
                </Badge>
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2 border-t border-border pt-2.5">
                <div>
                  <p className="text-[10px] text-muted-foreground">Version</p>
                  <p className="tabular text-[12px] font-semibold">v{agent.published_version ?? "—"}</p>
                </div>
                <div>
                  <p className="text-[10px] text-muted-foreground">Calls 7d</p>
                  <p className="tabular text-[12px] font-semibold">{agent.calls_last_7d ?? 0}</p>
                </div>
                <div>
                  <p className="text-[10px] text-muted-foreground">Edited</p>
                  <p className="text-[12px] font-semibold">{relativeTime(agent.updated_at)}</p>
                </div>
              </div>
            </CardContent>
          </Card>
        ))}

        {canManage ? (
          <Link
            href="/agents/new"
            className="flex min-h-[170px] flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-border text-muted-foreground transition-colors hover:border-primary/40 hover:bg-primary-soft/20 hover:text-primary"
          >
            <Bot className="size-5" />
            <span className="text-[12.5px] font-medium">Create another agent</span>
            <span className="text-[11px]">Inbound, outbound or a test variant</span>
          </Link>
        ) : null}
      </div>
    </div>
  );
}
