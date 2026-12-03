import type { Metadata } from "next";
import Link from "next/link";
import { Download, Plus, Upload } from "lucide-react";

import { getSessionContext, listLeads, listMembers, listSegments } from "@/lib/data";
import { PageHeader } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import { LeadsView } from "./leads-view";

export const metadata: Metadata = { title: "Leads" };

export default async function LeadsPage() {
  const [leads, segments, members, session] = await Promise.all([
    listLeads(),
    listSegments(),
    listMembers(),
    getSessionContext(),
  ]);

  const canWrite = ["owner", "admin", "agent"].includes(session.user.role);
  const canSeePhone = session.user.role !== "viewer";
  const qualified = leads.filter((lead) => lead.status === "qualified").length;
  const dnc = leads.filter((lead) => lead.do_not_call).length;

  return (
    <div>
      <PageHeader
        title="Leads"
        description={`${leads.length} leads · ${qualified} qualified · ${dnc} do not call. Phone numbers are masked for viewers.`}
        actions={
          <>
            <Button variant="outline" size="sm">
              <Download /> Export
            </Button>
            <Button variant="outline" size="sm">
              <Plus /> Save as segment
            </Button>
            {canWrite ? (
              <Button size="sm" asChild>
                <Link href="/leads/import">
                  <Upload /> Import
                </Link>
              </Button>
            ) : null}
          </>
        }
      />
      <LeadsView
        leads={leads}
        members={members}
        segments={segments}
        canWrite={canWrite}
        canSeePhone={canSeePhone}
      />
    </div>
  );
}
