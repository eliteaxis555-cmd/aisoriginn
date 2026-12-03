import type { Metadata } from "next";

import { getSessionContext } from "@/lib/data";
import { MembersView } from "./members-view";

export const metadata: Metadata = { title: "Members" };

export default async function MembersSettingsPage() {
  const session = await getSessionContext();
  const canManage = ["owner", "admin"].includes(session.user.role);

  return (
    <MembersView members={session.members} currentUserId={session.user.id} canManage={canManage} />
  );
}
