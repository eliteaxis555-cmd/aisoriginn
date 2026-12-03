"use server";

import { revalidatePath } from "next/cache";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";

function normalizePhone(raw: string) {
  const digits = String(raw ?? "").replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) return digits;
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 11 && digits.startsWith("0")) return `+91${digits.slice(1)}`;
  if (digits.length === 12 && digits.startsWith("91")) return `+${digits}`;
  return digits;
}

export interface PhoneNumberInput {
  e164: string;
  label: string;
  provider: string;
  direction: "inbound" | "outbound" | "both";
  callerIdRegistered: boolean;
}

export async function createPhoneNumberAction(input: PhoneNumberInput) {
  if (!isSupabaseConfigured()) {
    return { ok: false, message: "Supabase is not configured." };
  }

  const e164 = normalizePhone(input.e164);
  if (!/^\+[1-9][0-9]{7,14}$/.test(e164)) {
    return { ok: false, message: "Enter a valid number, for example +918065432100." };
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, message: "Your session expired." };

  const { data: membership } = await supabase
    .from("members")
    .select("org_id, role")
    .eq("user_id", user.id)
    .eq("status", "active")
    .limit(1)
    .maybeSingle();
  if (!membership) return { ok: false, message: "No organization found." };
  if (!["owner", "admin"].includes(membership.role)) {
    return { ok: false, message: "Only owners and admins can add numbers." };
  }

  const { error } = await supabase.from("phone_numbers").insert({
    org_id: membership.org_id,
    e164,
    label: input.label || null,
    provider: input.provider || "vobiz",
    direction: input.direction,
    caller_id_registered: input.callerIdRegistered,
    status: "active",
  });

  if (error) {
    if (error.code === "23505") return { ok: false, message: "That number is already added." };
    return { ok: false, message: error.message };
  }

  revalidatePath("/settings/numbers");
  revalidatePath("/campaigns/new");
  return { ok: true, message: `${e164} added.` };
}
