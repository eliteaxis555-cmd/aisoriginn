import type { Metadata } from "next";

import {
  getSessionContext,
  listAppointments,
  listNotificationTemplates,
} from "@/lib/data";
import { PageHeader } from "@/components/app/page-header";
import { AvailabilitySettings } from "./availability-settings";

export const metadata: Metadata = { title: "Availability" };

export default async function AvailabilityPage() {
  const [{ appointments, locations, calendar, rules }, templates, session] = await Promise.all([
    listAppointments(),
    listNotificationTemplates(),
    getSessionContext(),
  ]);

  return (
    <div>
      <PageHeader
        breadcrumbs={[{ label: "Appointments", href: "/appointments" }, { label: "Availability" }]}
        title="Availability"
        description="Working hours, slot rules, holidays and reminders. The agent offers only slots generated here."
      />
      <AvailabilitySettings
        rules={rules}
        locations={locations}
        calendar={calendar}
        templates={templates}
        appointments={appointments}
        canWrite={["owner", "admin"].includes(session.user.role)}
      />
    </div>
  );
}
