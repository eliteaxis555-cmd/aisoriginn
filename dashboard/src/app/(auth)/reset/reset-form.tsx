"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label, FieldHint } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Alert } from "@/components/ui/alert";

export function ResetForm() {
  const router = useRouter();
  const [step, setStep] = React.useState<"request" | "set">("request");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [sent, setSent] = React.useState(false);
  const [error, setError] = React.useState("");
  const [loading, setLoading] = React.useState(false);

  const requestReset = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setError("Supabase is not configured.");
      return;
    }
    setLoading(true);
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/login`,
    });
    setLoading(false);
    if (resetError) {
      setError(resetError.message);
      return;
    }
    setSent(true);
    toast.success("If that email exists, a reset link was sent.");
  };

  const setNewPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setError("Supabase is not configured.");
      return;
    }
    setLoading(true);
    const { error: updateError } = await supabase.auth.updateUser({ password });
    setLoading(false);
    if (updateError) {
      setError(updateError.message);
      return;
    }
    toast.success("Password updated. Sign in with your new password.");
    router.push("/login");
  };

  return (
    <div>
      <h1 className="text-[22px] font-semibold tracking-tight">Reset password</h1>
      <p className="mt-1 text-[13px] text-muted-foreground">
        {step === "request"
          ? "We will email you a single-use link that expires in 30 minutes."
          : "Choose a new password for your account."}
      </p>

      {error ? (
        <Alert tone="danger" className="mt-4">
          {error}
        </Alert>
      ) : null}

      {sent ? (
        <Alert tone="success" className="mt-4" title="Check your inbox">
          If an account exists for {email}, a reset link is on its way. Open it in this browser, then set a new
          password.
        </Alert>
      ) : null}

      {step === "request" ? (
        <form className="mt-5 space-y-4" onSubmit={requestReset}>
          <div className="space-y-1.5">
            <Label htmlFor="reset-email">Email</Label>
            <Input
              id="reset-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@company.in"
            />
          </div>
          <Button type="submit" className="w-full" loading={loading} disabled={!email.includes("@")}>
            Send reset link
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="w-full"
            onClick={() => setStep("set")}
          >
            I already have a recovery link
          </Button>
        </form>
      ) : (
        <form className="mt-5 space-y-4" onSubmit={setNewPassword}>
          <div className="space-y-1.5">
            <Label htmlFor="new-password">New password</Label>
            <Input
              id="new-password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <FieldHint>At least 10 characters. Use a passphrase, not a reused password.</FieldHint>
          </div>
          <Button type="submit" className="w-full" loading={loading} disabled={password.length < 10}>
            Set new password
          </Button>
        </form>
      )}

      <p className="mt-6 text-center text-[11.5px] text-muted-foreground">
        <Link href="/login" className="font-medium text-primary hover:underline">
          Back to sign in
        </Link>
      </p>

      <Card className="mt-6 bg-surface-muted/40">
        <CardContent className="pt-3 text-[11px] text-muted-foreground">
          Reset links are single-use. Requesting a new one invalidates the previous link.
        </CardContent>
      </Card>
    </div>
  );
}
