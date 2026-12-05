"use server";

import { revalidatePath } from "next/cache";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import {
  ensureInboundRouting,
  livekitSipConfigured,
  removeInboundRouting,
} from "@/lib/livekit-sip";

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
  inboundAgentId?: string | null;
}

async function membership() {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { supabase, membership: null as null, error: "Your session expired." };
  const { data } = await supabase
    .from("members")
    .select("org_id, role")
    .eq("user_id", user.id)
    .eq("status", "active")
    .limit(1)
    .maybeSingle();
  if (!data) return { supabase, membership: null as null, error: "No organization found." };
  if (!["owner", "admin"].includes(data.role)) {
    return { supabase, membership: null as null, error: "Only owners and admins can manage numbers." };
  }
  return { supabase, membership: data as { org_id: string; role: string }, error: null as null };
}

function routingWarning(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  if (/sip|trunk|dispatch/i.test(message)) {
    return `Number saved, but LiveKit routing failed: ${message}`;
  }
  return `Number saved, but routing could not be created: ${message}`;
}

export async function createPhoneNumberAction(input: PhoneNumberInput) {
  if (!isSupabaseConfigured()) {
    return { ok: false, message: "Supabase is not configured." };
  }

  const e164 = normalizePhone(input.e164);
  if (!/^\+[1-9][0-9]{7,14}$/.test(e164)) {
    return { ok: false, message: "Enter a valid number, for example +918065432100." };
  }

  const { supabase, membership: org, error } = await membership();
  if (!org) return { ok: false, message: error ?? "Not allowed." };

  const inbound = input.direction !== "outbound";
  const agentId = inbound ? input.inboundAgentId || null : null;

  const { data: inserted, error: insertError } = await supabase
    .from("phone_numbers")
    .insert({
      org_id: org.org_id,
      e164,
      label: input.label || null,
      provider: input.provider || "vobiz",
      direction: input.direction,
      caller_id_registered: input.callerIdRegistered,
      inbound_agent_id: agentId,
      status: "active",
    })
    .select("id")
    .single();

  if (insertError) {
    if (insertError.code === "23505") return { ok: false, message: "That number is already added." };
    return { ok: false, message: insertError.message };
  }

  let message = `${e164} added.`;
  if (agentId) {
    if (!livekitSipConfigured()) {
      message = `${e164} added. LiveKit is not configured, so routing was not created.`;
    } else {
      try {
        const routing = await ensureInboundRouting({ e164, agentId });
        await supabase
          .from("phone_numbers")
          .update({ sip_trunk_ref: routing.trunkId, provider_ref: routing.ruleId })
          .eq("id", inserted.id);
        message = `${e164} added and connected to the selected agent.`;
      } catch (routingError) {
        message = routingWarning(routingError);
      }
    }
  }

  revalidatePath("/settings/numbers");
  revalidatePath("/campaigns/new");
  return { ok: true, message };
}

/** Assign (or clear) the agent that answers this number, and sync LiveKit. */
export async function updateInboundAgentAction(numberId: string, agentId: string | null) {
  if (!isSupabaseConfigured()) {
    return { ok: false, message: "Supabase is not configured." };
  }
  const { supabase, membership: org, error } = await membership();
  if (!org) return { ok: false, message: error ?? "Not allowed." };

  const { data: number, error: readError } = await supabase
    .from("phone_numbers")
    .select("id, e164, direction, inbound_agent_id, sip_trunk_ref, provider_ref, org_id")
    .eq("id", numberId)
    .eq("org_id", org.org_id)
    .maybeSingle();
  if (readError || !number) return { ok: false, message: "Number not found." };

  const inbound = number.direction !== "outbound";

  if (!agentId || !inbound) {
    const { error: clearError } = await supabase
      .from("phone_numbers")
      .update({ inbound_agent_id: null })
      .eq("id", numberId);
    if (clearError) return { ok: false, message: clearError.message };
    if (number.sip_trunk_ref || number.provider_ref) {
      await removeInboundRouting({
        trunkId: number.sip_trunk_ref,
        ruleId: number.provider_ref,
      });
      await supabase
        .from("phone_numbers")
        .update({ sip_trunk_ref: null, provider_ref: null })
        .eq("id", numberId);
    }
    revalidatePath("/settings/numbers");
    return { ok: true, message: "Inbound agent cleared." };
  }

  if (!livekitSipConfigured()) {
    const { error: saveError } = await supabase
      .from("phone_numbers")
      .update({ inbound_agent_id: agentId })
      .eq("id", numberId);
    if (saveError) return { ok: false, message: saveError.message };
    revalidatePath("/settings/numbers");
    return { ok: true, message: "Agent saved. LiveKit is not configured, so routing was not created." };
  }

  try {
    const routing = await ensureInboundRouting({
      e164: number.e164,
      agentId,
      trunkId: number.sip_trunk_ref,
      ruleId: number.provider_ref,
    });
    const { error: saveError } = await supabase
      .from("phone_numbers")
      .update({
        inbound_agent_id: agentId,
        sip_trunk_ref: routing.trunkId,
        provider_ref: routing.ruleId,
      })
      .eq("id", numberId);
    if (saveError) return { ok: false, message: saveError.message };
    revalidatePath("/settings/numbers");
    return { ok: true, message: `${number.e164} now routes to the selected agent.` };
  } catch (routingError) {
    const { error: saveError } = await supabase
      .from("phone_numbers")
      .update({ inbound_agent_id: agentId })
      .eq("id", numberId);
    if (saveError) return { ok: false, message: saveError.message };
    revalidatePath("/settings/numbers");
    return { ok: true, message: routingWarning(routingError) };
  }
}
