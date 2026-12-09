"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2, Wand2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { finalizeStaleCallsAction } from "./actions";

export function FinalizeStaleCalls({ count }: { count: number }) {
  const router = useRouter();
  const [pending, setPending] = React.useState(false);

  async function finalize() {
    setPending(true);
    try {
      const result = await finalizeStaleCallsAction();
      if (result.ok) {
        toast.success(result.message);
        router.refresh();
      } else {
        toast.error(result.message);
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <Button size="sm" variant="outline" onClick={finalize} disabled={pending}>
      {pending ? <Loader2 className="animate-spin" /> : <Wand2 />}
      Finalize {count} stale call{count === 1 ? "" : "s"}
    </Button>
  );
}
