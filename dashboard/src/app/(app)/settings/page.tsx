import type { Metadata } from "next";

import { getSessionContext } from "@/lib/data";
import { OrganizationForm } from "./organization-form";

export const metadata: Metadata = { title: "Organization" };

export default async function OrganizationSettingsPage() {
  const session = await getSessionContext();

  return <OrganizationForm org={session.org} canWrite={["owner", "admin"].includes(session.user.role)} />;
}
