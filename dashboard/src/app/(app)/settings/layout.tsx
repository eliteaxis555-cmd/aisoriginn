import { PageHeader } from "@/components/app/page-header";
import { SettingsNav } from "./settings-nav";

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div>
      <PageHeader
        title="Settings"
        description="Organization profile, people, numbers, integrations and everything that affects how calls are made."
      />
      <div className="flex flex-col gap-4 xl:flex-row xl:gap-6">
        <SettingsNav />
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
