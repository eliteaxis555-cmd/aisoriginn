import type { Metadata } from "next";

import { getSessionContext, listAgents, listDocuments, listLeads, listPhoneNumbers, listSegments } from "@/lib/data";
import { PageHeader } from "@/components/app/page-header";
import { CampaignWizard } from "./campaign-wizard";

export const metadata: Metadata = { title: "New campaign" };

export default async function NewCampaignPage() {
  const [agents, numbers, segments, documents, leads, session] = await Promise.all([
    listAgents(),
    listPhoneNumbers(),
    listSegments(),
    listDocuments(),
    listLeads(),
    getSessionContext(),
  ]);

  if (!["owner", "admin"].includes(session.user.role)) {
    return (
      <div>
        <PageHeader title="New campaign" description="You don't have permission to create campaigns." />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        breadcrumbs={[{ label: "Campaigns", href: "/campaigns" }, { label: "New campaign" }]}
        title="New campaign"
        description="Five steps: basics, agent, leads, schedule and review. You can save a draft at any point."
      />
      <CampaignWizard
        agents={agents}
        numbers={numbers}
        segments={segments}
        documents={documents.filter((document) => document.status === "ready")}
        leadCount={leads.length}
        dncCount={leads.filter((lead) => lead.do_not_call).length}
      />
    </div>
  );
}
