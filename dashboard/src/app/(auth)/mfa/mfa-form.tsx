"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label, FieldHint } from "@/components/ui/label";

export function MfaForm() {
  const router = useRouter();
  const [digits, setDigits] = React.useState(["", "", "", "", "", ""]);
  const [recovery, setRecovery] = React.useState(false);
  const [code, setCode] = React.useState("");
  const inputs = React.useRef<Array<HTMLInputElement | null>>([]);

  const filled = recovery ? code.trim().length > 7 : digits.every((digit) => digit !== "");

  return (
    <div>
      <div className="mb-4 grid size-10 place-items-center rounded-xl bg-primary-soft text-primary-soft-foreground">
        <ShieldCheck className="size-5" />
      </div>
      <h1 className="text-[22px] font-semibold tracking-tight">Two-step verification</h1>
      <p className="mt-1 text-[13px] text-muted-foreground">
        {recovery
          ? "Enter one of your saved recovery codes."
          : "Enter the 6-digit code from your authenticator app."}
      </p>

      <form
        className="mt-5 space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!filled) return;
          toast.success("Verified.");
          router.push("/overview");
        }}
      >
        {recovery ? (
          <div className="space-y-1.5">
            <Label htmlFor="recovery-code">Recovery code</Label>
            <Input
              id="recovery-code"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              placeholder="xxxx-xxxx-xxxx"
              className="font-mono"
            />
          </div>
        ) : (
          <div className="flex justify-between gap-2">
            {digits.map((digit, index) => (
              <input
                key={index}
                ref={(element) => {
                  inputs.current[index] = element;
                }}
                value={digit}
                inputMode="numeric"
                maxLength={1}
                aria-label={`Digit ${index + 1}`}
                onChange={(event) => {
                  const value = event.target.value.replace(/\D/g, "");
                  setDigits((prev) => prev.map((item, itemIndex) => (itemIndex === index ? value : item)));
                  if (value && index < 5) inputs.current[index + 1]?.focus();
                }}
                onKeyDown={(event) => {
                  if (event.key === "Backspace" && !digits[index] && index > 0) {
                    inputs.current[index - 1]?.focus();
                  }
                }}
                className="h-12 w-full rounded-md border border-input bg-card text-center text-[18px] font-semibold tabular outline-none focus:border-ring focus:ring-2 focus:ring-ring/25"
              />
            ))}
          </div>
        )}

        <Button type="submit" className="w-full" disabled={!filled}>
          Verify and continue
        </Button>
      </form>

      <button
        onClick={() => setRecovery((value) => !value)}
        className="mt-4 w-full text-center text-[11.5px] text-primary hover:underline"
      >
        {recovery ? "Use authenticator code instead" : "Use a recovery code instead"}
      </button>

      <FieldHint className="mt-4 text-center">
        Required for owners and admins when enabled in Settings → Security.
      </FieldHint>
    </div>
  );
}
