import type { Metadata } from "next";

import { getSessionContext, listUsage } from "@/lib/data";
import { BillingView } from "./billing-view";

export const metadata: Metadata = { title: "Usage & billing" };

export default async function BillingSettingsPage() {
  const [usage, session] = await Promise.all([listUsage(30), getSessionContext()]);

  return <BillingView usage={usage} org={session.org} />;
}
