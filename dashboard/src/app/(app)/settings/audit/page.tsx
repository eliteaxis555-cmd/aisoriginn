import type { Metadata } from "next";

import { listAudit } from "@/lib/data";
import { AuditView } from "./audit-view";

export const metadata: Metadata = { title: "Audit log" };

export default async function AuditSettingsPage() {
  const entries = await listAudit(50);
  return <AuditView entries={entries} />;
}
