"use server";

import { revalidatePath } from "next/cache";

import { createSupabaseServerClient } from "@/lib/supabase/server";

const STALE_AFTER_MS = 15 * 60_000;

export async function finalizeStaleCallsAction() {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false as const, message: "Your session expired. Sign in again." };

  const { data: membership } = await supabase
    .from("members")
    .select("org_id, role")
    .eq("user_id", user.id)
    .eq("status", "active")
    .limit(1)
    .maybeSingle();
  if (!membership) return { ok: false as const, message: "No organization found." };
  if (!["owner", "admin"].includes(membership.role as string)) {
    return { ok: false as const, message: "Only owners and admins can finalize calls." };
  }

  const cutoff = new Date(Date.now() - STALE_AFTER_MS).toISOString();
  const { data: rows, error } = await supabase
    .from("calls")
    .select("id, created_at, answered_at, duration_seconds")
    .eq("org_id", membership.org_id)
    .eq("status", "in_progress")
    .lt("created_at", cutoff)
    .limit(200);
  if (error) return { ok: false as const, message: error.message };

  let updated = 0;
  for (const row of rows ?? []) {
    const started = new Date((row.answered_at as string | null) ?? (row.created_at as string));
    const seconds = Number.isFinite(started.getTime())
      ? Math.max(0, Math.round((Date.now() - started.getTime()) / 1000))
      : Number(row.duration_seconds ?? 0);
    const { error: updateError } = await supabase
      .from("calls")
      .update({
        status: "failed",
        end_reason: "stale_no_call_ended",
        ended_at: new Date().toISOString(),
        duration_seconds: seconds,
        transcript_status: "unavailable",
      })
      .eq("id", row.id)
      .eq("org_id", membership.org_id)
      .eq("status", "in_progress");
    if (!updateError) updated += 1;
  }

  revalidatePath("/settings/health");
  revalidatePath("/calls");
  return {
    ok: true as const,
    message: updated
      ? `Finalized ${updated} stale call${updated === 1 ? "" : "s"}.`
      : "Nothing to finalize.",
    updated,
  };
}
