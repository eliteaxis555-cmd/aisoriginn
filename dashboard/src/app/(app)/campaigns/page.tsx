import type { Metadata } from "next";
import Link from "next/link";
import { Plus, Upload } from "lucide-react";

import { listAgents, listCampaigns, getSessionContext } from "@/lib/data";
import { PageHeader } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import { CampaignsView } from "./campaigns-view";

export const metadata: Metadata = { title: "Campaigns" };

export default async function CampaignsPage() {
  const [campaigns, agents, session] = await Promise.all([
    listCampaigns(),
    listAgents(),
    getSessionContext(),
  ]);

  const canManage = ["owner", "admin"].includes(session.user.role);
  const running = campaigns.filter((campaign) => campaign.status === "running").length;

  return (
    <div>
      <PageHeader
        title="Campaigns"
        description={`${campaigns.length} campaigns · ${running} running. Each campaign picks an agent, a lead list and a calling window.`}
        actions={
          <>
            <Button variant="outline" asChild>
              <Link href="/leads/import">
                <Upload /> Import leads
              </Link>
            </Button>
            {canManage ? (
              <Button asChild>
                <Link href="/campaigns/new">
                  <Plus /> New campaign
                </Link>
              </Button>
            ) : null}
          </>
        }
      />
      <CampaignsView campaigns={campaigns} agents={agents} canManage={canManage} />
    </div>
  );
}
