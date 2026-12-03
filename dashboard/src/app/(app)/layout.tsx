import { AppShell } from "@/components/app/app-shell";
import { getNotificationsCentre, getSearchIndex, getSessionContext } from "@/lib/data";
import { DEMO_CALLS } from "@/lib/demo/data";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const session = await getSessionContext();
  const [notifications, searchIndex] = await Promise.all([
    getNotificationsCentre(),
    getSearchIndex(),
  ]);

  const liveCalls = isSupabaseConfigured()
    ? 0
    : DEMO_CALLS.filter((call) => call.status === "in_progress").length;

  return (
    <AppShell
      org={{ name: session.org.name, plan: session.org.plan, slug: session.org.slug }}
      user={{ name: session.user.name, email: session.user.email, role: session.user.role }}
      liveCalls={liveCalls}
      notifications={notifications}
      searchIndex={searchIndex}
      demoMode={session.demoMode}
    >
      {children}
    </AppShell>
  );
}
