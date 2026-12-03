"use client";

import * as React from "react";
import { RotateCcw } from "lucide-react";

import { Button } from "@/components/ui/button";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  React.useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="grid min-h-[60vh] place-items-center px-6">
      <div className="max-w-md text-center">
        <p className="text-[10.5px] font-semibold tracking-wide text-danger uppercase">Something went wrong</p>
        <h1 className="mt-1 text-[22px] font-semibold tracking-tight">We could not load this page</h1>
        <p className="mt-1 text-[13px] text-muted-foreground">
          {error.message.includes("NOT_AUTHENTICATED")
            ? "Your session expired. Sign in again to continue."
            : error.message.includes("NO_ORGANIZATION")
              ? "Your account is not attached to an organization yet."
              : "The error has been logged. Try again, and if it keeps failing check the integration status."}
        </p>
        {error.digest ? (
          <p className="mt-2 font-mono text-[10.5px] text-subtle-foreground">error code: {error.digest}</p>
        ) : null}
        <div className="mt-5 flex justify-center gap-2">
          <Button onClick={reset}>
            <RotateCcw /> Try again
          </Button>
          <Button variant="outline" onClick={() => window.location.assign("/overview")}>
            Go to overview
          </Button>
        </div>
      </div>
    </div>
  );
}
