import type { Metadata } from "next";

import { getSessionContext } from "@/lib/data";
import { secretLast4 } from "@/lib/secrets";
import { ProviderKeysForm, type ProviderKeyStatus } from "./provider-keys-form";

export const metadata: Metadata = { title: "Provider keys" };

export default async function ProvidersSettingsPage() {
  const session = await getSessionContext();
  const settings = (session.org.settings as Record<string, unknown> | undefined) ?? {};
  const keys = (settings.provider_keys as Record<string, unknown> | undefined) ?? {};

  const status: ProviderKeyStatus = {
    groq: secretLast4(keys.groq),
    soniox: secretLast4(keys.soniox),
    cartesia: secretLast4(keys.cartesia),
    livekitApiKey: secretLast4(keys.livekit_api_key),
    livekitApiSecret: secretLast4(keys.livekit_api_secret),
    livekitUrl: (settings.livekit_url as string | undefined) ?? process.env.LIVEKIT_URL ?? "",
  };

  return <ProviderKeysForm status={status} />;
}
