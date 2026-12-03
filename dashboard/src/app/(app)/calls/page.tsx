import type { Metadata } from "next";

import { listAgents, listCalls, listCampaigns } from "@/lib/data";
import { PageHeader } from "@/components/app/page-header";
import { CallsView } from "./calls-view";

export const metadata: Metadata = { title: "Calls" };

export default async function CallsPage() {
  const [calls, campaigns, agents] = await Promise.all([listCalls(), listCampaigns(), listAgents()]);

  return (
    <div>
      <PageHeader
        title="Calls"
        description="Every outbound and inbound conversation, with recordings, transcripts, outcomes and cost."
      />
      <CallsView calls={calls} campaigns={campaigns} agents={agents} />
    </div>
  );
}
