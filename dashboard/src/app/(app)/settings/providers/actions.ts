"use server";

import { revalidatePath } from "next/cache";

import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { sealSecret } from "@/lib/secrets";

export interface ProviderKeyInput {
  groq?: string;
  soniox?: string;
  cartesia?: string;
  livekitUrl?: string;
  livekitApiKey?: string;
  livekitApiSecret?: string;
}

const SECRET_FIELDS = ["groq", "soniox", "cartesia", "livekit_api_key", "livekit_api_secret"] as const;

const INPUT_TO_FIELD: Record<string, (typeof SECRET_FIELDS)[number]> = {
  groq: "groq",
  soniox: "soniox",
  cartesia: "cartesia",
  livekitApiKey: "livekit_api_key",
  livekitApiSecret: "livekit_api_secret",
};

export async function saveProviderKeysAction(input: ProviderKeyInput) {
  if (!isSupabaseConfigured()) return { ok: false, message: "Supabase is not configured." };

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
    return { ok: false, message: "Only owners and admins can change provider keys." };
  }

  const { data: org, error: readError } = await supabase
    .from("organizations")
    .select("settings")
    .eq("id", membership.org_id)
    .single();
  if (readError || !org) return { ok: false, message: readError?.message ?? "Organization not found." };

  const settings = { ...((org.settings as Record<string, unknown>) ?? {}) };
  const providerKeys = { ...((settings.provider_keys as Record<string, unknown>) ?? {}) };

  let saved = 0;
  for (const [inputKey, field] of Object.entries(INPUT_TO_FIELD)) {
    const value = (input[inputKey as keyof ProviderKeyInput] ?? "").trim();
    if (!value) continue;
    providerKeys[field] = sealSecret(value);
    saved += 1;
  }

  if (input.livekitUrl !== undefined && input.livekitUrl.trim()) {
    settings.livekit_url = input.livekitUrl.trim();
  }

  settings.provider_keys = providerKeys;

  const { error } = await supabase
    .from("organizations")
    .update({ settings })
    .eq("id", membership.org_id);
  if (error) return { ok: false, message: error.message };

  revalidatePath("/settings/providers");
  return {
    ok: true,
    message: saved > 0 ? `${saved} key${saved > 1 ? "s" : ""} saved.` : "Settings saved.",
  };
}
