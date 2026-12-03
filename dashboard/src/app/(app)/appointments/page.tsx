import type { Metadata } from "next";
import Link from "next/link";
import { Settings2 } from "lucide-react";

import { listAppointments, listCampaigns, getSessionContext } from "@/lib/data";
import { PageHeader } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import { AppointmentsView } from "./appointments-view";

export const metadata: Metadata = { title: "Appointments" };

export default async function AppointmentsPage() {
  const [{ appointments, locations }, campaigns, session] = await Promise.all([
    listAppointments(),
    listCampaigns(),
    getSessionContext(),
  ]);

  const canWrite = ["owner", "admin", "agent"].includes(session.user.role);

  return (
    <div>
      <PageHeader
        title="Appointments"
        description="Site visits booked by the agent and by your team, synced with the connected calendar."
        actions={
          <Button variant="outline" size="sm" asChild>
            <Link href="/appointments/settings">
              <Settings2 /> Availability
            </Link>
          </Button>
        }
      />
      <AppointmentsView
        appointments={appointments}
        locations={locations}
        campaigns={campaigns}
        canWrite={canWrite}
      />
    </div>
  );
}
