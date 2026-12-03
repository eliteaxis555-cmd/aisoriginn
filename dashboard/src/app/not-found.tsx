import Link from "next/link";
import { Compass } from "lucide-react";

import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="grid min-h-screen place-items-center px-6">
      <div className="text-center">
        <div className="mx-auto mb-4 grid size-12 place-items-center rounded-xl border border-border bg-surface-muted text-muted-foreground">
          <Compass className="size-5" />
        </div>
        <h1 className="text-[24px] font-semibold tracking-tight">Page not found</h1>
        <p className="mt-1 max-w-sm text-[13px] text-muted-foreground">
          The page you were looking for does not exist, or the record was deleted.
        </p>
        <Button className="mt-5" asChild>
          <Link href="/overview">Back to overview</Link>
        </Button>
      </div>
    </div>
  );
}
