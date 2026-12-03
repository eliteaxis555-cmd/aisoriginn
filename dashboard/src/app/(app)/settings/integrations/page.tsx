import type { Metadata } from "next";

import { listIntegrations, getSessionContext } from "@/lib/data";
import { IntegrationsView } from "./integrations-view";

export const metadata: Metadata = { title: "Integrations" };

export default async function IntegrationsSettingsPage() {
  const [integrations, session] = await Promise.all([listIntegrations(), getSessionContext()]);

  return (
    <IntegrationsView
      integrations={integrations}
      demoMode={session.demoMode}
      canManage={["owner", "admin"].includes(session.user.role)}
    />
  );
}
