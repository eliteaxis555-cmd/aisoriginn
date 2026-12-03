import type { Metadata } from "next";

import { getSessionContext, listApiKeys } from "@/lib/data";
import { ApiView } from "./api-view";

export const metadata: Metadata = { title: "API & webhooks" };

export default async function ApiSettingsPage() {
  const [keys, session] = await Promise.all([listApiKeys(), getSessionContext()]);

  return <ApiView keys={keys} canManage={["owner", "admin"].includes(session.user.role)} />;
}
