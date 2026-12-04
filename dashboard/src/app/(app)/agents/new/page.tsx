import type { Metadata } from "next";

import { getSessionContext } from "@/lib/data";
import { PageHeader } from "@/components/app/page-header";
import { NewAgentForm } from "./new-agent-form";

export const metadata: Metadata = { title: "New agent" };

export default async function NewAgentPage() {
  const session = await getSessionContext();
  const canManage = ["owner", "admin"].includes(session.user.role);

  if (!canManage) {
    return (
      <div>
        <PageHeader title="New agent" description="You don't have permission to create agents." />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        breadcrumbs={[{ label: "Agents", href: "/agents" }, { label: "New agent" }]}
        title="Create a voice agent"
        description="Name the agent, choose the language and write its first message. Everything else can be tuned after it is created."
      />
      <NewAgentForm />
    </div>
  );
}
