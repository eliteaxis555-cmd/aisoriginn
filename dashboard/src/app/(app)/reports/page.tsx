import type { Metadata } from "next";

import { listAppointments, listCalls, listCampaigns, listUsage } from "@/lib/data";
import { PageHeader } from "@/components/app/page-header";
import { ReportsView } from "./reports-view";

export const metadata: Metadata = { title: "Reports" };

export default async function ReportsPage() {
  const [usage, calls, campaigns, { appointments }] = await Promise.all([
    listUsage(90),
    listCalls(),
    listCampaigns(),
    listAppointments(),
  ]);

  return (
    <div>
      <PageHeader
        title="Reports"
        description="Performance, funnel, cost and quality across campaigns, agents and appointments."
      />
      <ReportsView usage={usage} calls={calls} campaigns={campaigns} appointments={appointments} />
    </div>
  );
}
